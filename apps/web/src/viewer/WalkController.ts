import { Euler, Line3, MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { Collider } from './Collider.ts';
import type { Input } from './Input.ts';

export interface WalkConfig {
  eyeHeight: number;
  radius: number;
  /** Lowest Y the player may reach before being returned to the last safe spot (holes in the scan). */
  killY: number;
}

const WALK_SPEED = 1.6; // m/s, a relaxed indoor pace
const RUN_SPEED = 3.2;
const FLY_SPEED = 2.5;
const ACCEL = 12; // 1/s, how quickly velocity reaches the target
const GRAVITY = -18;
const JUMP_SPEED = 4.2;
const SUBSTEPS = 5;
const LOOK_RADIANS_PER_PX = 0.0022;

/**
 * First person movement with a capsule body that collides against the scan's BVH.
 * The body slides along walls, settles onto uneven LiDAR floors and climbs small lips.
 */
export class WalkController {
  /** Feet position. */
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  flying = false;

  /** Autopilot target on the floor; when set the walker steers and walks toward it. */
  steer: [number, number] | null = null;
  /** Smoothly turn to face this floor point (used on arrival), cleared once facing it or on user input. */
  faceTarget: [number, number] | null = null;
  /** Called when the user takes over from the autopilot. */
  onTakeOver: () => void = () => {};

  sensitivity = 1;
  invertY = false;
  headBob = true;

  private segment: Line3;
  private tmpSegment = new Line3();
  private lastSafe = new Vector3();
  private safeTimer = 0;
  private bobPhase = 0;
  private bobAmount = 0;
  private euler = new Euler(0, 0, 0, 'YXZ');

  constructor(
    private camera: PerspectiveCamera,
    private collider: Collider,
    private input: Input,
    private cfg: WalkConfig,
  ) {
    // Capsule from ankle to just above the eyes.
    this.segment = new Line3(new Vector3(0, cfg.radius, 0), new Vector3(0, cfg.eyeHeight + 0.1 - cfg.radius, 0));
  }

  /** Places the body at (x, z), standing on whatever floor is below. */
  /** Expected standing height at a point (from the walkability grid), so teleports land on the right tier. */
  standHeight: (x: number, z: number) => number | null = () => null;

  teleport(x: number, z: number, yaw?: number, y?: number): void {
    const level = this.standHeight(x, z);
    const floor = y ?? this.collider.floorAt(x, z, level === null ? this.cfg.eyeHeight : level + 1.0) ?? level ?? 0;
    this.position.set(x, floor + 0.02, z);
    this.velocity.set(0, 0, 0);
    this.lastSafe.copy(this.position);
    if (yaw !== undefined) this.yaw = yaw;
    this.pitch = 0;
  }

  /** Camera pose this controller would produce right now, without moving the camera. */
  eyePosition(out: Vector3): Vector3 {
    return out.copy(this.position).setY(this.position.y + this.cfg.eyeHeight);
  }

  update(dt: number): void {
    const [lx, ly] = this.input.consumeLook();
    const userMoving = this.input.forward !== 0 || this.input.strafe !== 0 || Math.abs(lx) + Math.abs(ly) > 4;
    if (this.steer && userMoving) {
      this.steer = null;
      this.onTakeOver();
    }
    if (userMoving) this.faceTarget = null;
    if (this.faceTarget && !this.steer) {
      let d = Math.atan2(-(this.faceTarget[0] - this.position.x), -(this.faceTarget[1] - this.position.z)) - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const step = Math.sign(d) * Math.min(Math.abs(d), 2.0 * dt);
      this.yaw += step;
      this.pitch += (0 - this.pitch) * Math.min(1, dt * 3);
      if (Math.abs(d) < 0.02) this.faceTarget = null;
    }
    const k = LOOK_RADIANS_PER_PX * this.sensitivity;
    this.yaw -= lx * k;
    this.pitch -= ly * k * (this.invertY ? -1 : 1);
    this.pitch = MathUtils.clamp(this.pitch, -Math.PI / 2 + 0.05, Math.PI / 2 - 0.05);

    // Target horizontal velocity from input, relative to where the camera faces.
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let f = this.input.forward;
    let s = this.input.strafe;
    if (this.steer) {
      // Turn smoothly toward the target, walk once roughly facing it, and level the gaze.
      const dx = this.steer[0] - this.position.x;
      const dz = this.steer[1] - this.position.z;
      let d = Math.atan2(-dx, -dz) - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const maxTurn = 2.4 * dt;
      this.yaw += Math.max(-maxTurn, Math.min(maxTurn, d * Math.min(1, dt * 5)));
      this.pitch += (-0.12 - this.pitch) * Math.min(1, dt * 3);
      f = Math.abs(d) < 1.0 ? 1 - Math.abs(d) / 1.4 : 0;
      s = 0;
    }
    let tx = -sin * f + cos * s;
    let tz = -cos * f - sin * s;
    const len = Math.hypot(tx, tz);
    if (len > 1) {
      tx /= len;
      tz /= len;
    }
    const speed = this.flying ? FLY_SPEED * (this.input.run ? 2 : 1) : this.input.run ? RUN_SPEED : WALK_SPEED;
    const a = 1 - Math.exp(-ACCEL * dt);
    this.velocity.x += (tx * speed - this.velocity.x) * a;
    this.velocity.z += (tz * speed - this.velocity.z) * a;

    if (this.flying) {
      this.velocity.y += (this.input.vertical * speed - this.velocity.y) * a;
      this.input.consumeJump();
      this.position.addScaledVector(this.velocity, dt);
      this.grounded = false;
    } else {
      this.stepUp();
      if (this.input.consumeJump() && this.grounded) {
        this.velocity.y = JUMP_SPEED;
        this.grounded = false;
      }
      const h = dt / SUBSTEPS;
      for (let i = 0; i < SUBSTEPS; i++) this.step(h);
    }

    // Holes in a scan can drop the body out of the world; put it back where it last stood.
    if (this.position.y < this.cfg.killY) {
      this.position.copy(this.lastSafe);
      this.velocity.set(0, 0, 0);
    }
    if (this.grounded) {
      this.safeTimer += dt;
      if (this.safeTimer > 0.25) {
        this.lastSafe.copy(this.position);
        this.safeTimer = 0;
      }
    }

    // Gentle head bob proportional to ground speed.
    const groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const bobTarget = this.headBob && this.grounded && !this.flying ? Math.min(1, groundSpeed / WALK_SPEED) : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * Math.min(1, dt * 8);
    this.bobPhase += dt * (4 + groundSpeed * 3);

    this.camera.position.copy(this.position);
    this.camera.position.y += this.cfg.eyeHeight + Math.sin(this.bobPhase * 2) * 0.018 * this.bobAmount;
    this.euler.set(this.pitch, this.yaw, Math.sin(this.bobPhase) * 0.0035 * this.bobAmount);
    this.camera.quaternion.setFromEuler(this.euler);
  }

  /**
   * Stairs and tier edges: if the floor just ahead is up to one step higher, lift onto it. The capsule
   * alone would stall against a 15 to 18 cm riser.
   */
  private stepUp(): void {
    if (!this.grounded) return;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed < 0.2) return;
    const reach = this.cfg.radius + 0.12;
    const x = this.position.x + (this.velocity.x / speed) * reach;
    const z = this.position.z + (this.velocity.z / speed) * reach;
    const ahead = this.collider.floorAt(x, z, this.position.y + 0.45);
    if (ahead === null) return;
    const rise = ahead - this.position.y;
    if (rise > 0.04 && rise < 0.32) this.position.y = ahead + 0.01;
  }

  private step(dt: number): void {
    // While grounded keep a small downward pull so the body stays glued to slopes and steps down.
    if (this.grounded) this.velocity.y = GRAVITY * dt;
    else this.velocity.y += GRAVITY * dt;
    this.position.addScaledVector(this.velocity, dt);

    const seg = this.tmpSegment.copy(this.segment);
    seg.start.add(this.position);
    seg.end.add(this.position);
    this.collider.resolveCapsule(seg, this.cfg.radius);

    // How far the collision pushed us, applied back to the body.
    const resolved = seg.start.sub(this.segment.start);
    const delta = resolved.sub(this.position);
    this.grounded = delta.y > Math.abs(dt * this.velocity.y * 0.25);
    const offset = Math.max(0, delta.length() - 1e-5);
    delta.normalize().multiplyScalar(offset);
    this.position.add(delta);

    if (!this.grounded && offset > 0) {
      // Remove the velocity component pointing into the surface so we slide instead of sticking.
      delta.normalize();
      this.velocity.addScaledVector(delta, -delta.dot(this.velocity));
    }
  }
}
