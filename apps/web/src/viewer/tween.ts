import { Quaternion, Vector3, type Camera } from 'three';

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Smoothly moves a camera between two poses. Call `update` every frame until it returns false. */
export class CameraTween {
  private fromPos = new Vector3();
  private fromQuat = new Quaternion();
  private toPos = new Vector3();
  private toQuat = new Quaternion();
  private t = 1;

  private readonly baseDuration: number;

  constructor(
    private camera: Camera,
    private duration = 0.9,
  ) {
    this.baseDuration = duration;
  }

  get active(): boolean {
    return this.t < 1;
  }

  private arc = 0;

  /** `arc` lifts the camera by up to that many metres mid flight; `duration` overrides the default for this move. */
  start(toPos: Vector3, toQuat: Quaternion, onDone?: () => void, arc = 0, duration?: number): void {
    this.arc = arc;
    if (duration) this.duration = duration;
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.toPos.copy(toPos);
    this.toQuat.copy(toQuat);
    this.t = 0;
    this.onDone = onDone;
  }

  private onDone?: () => void;

  update(dt: number): boolean {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + dt / this.duration);
    const k = easeInOutCubic(this.t);
    this.camera.position.lerpVectors(this.fromPos, this.toPos, k);
    if (this.arc) this.camera.position.y += Math.sin(Math.PI * k) * this.arc;
    this.camera.quaternion.slerpQuaternions(this.fromQuat, this.toQuat, k);
    if (this.t >= 1) {
      this.duration = this.baseDuration;
      const cb = this.onDone;
      this.onDone = undefined;
      cb?.();
    }
    return true;
  }
}
