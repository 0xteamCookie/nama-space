import { Quaternion, Vector3, type Camera } from 'three';

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Smoothly moves a camera between two poses. Call `update` every frame until it returns false. */
export class CameraTween {
  private fromPos = new Vector3();
  private fromQuat = new Quaternion();
  private toPos = new Vector3();
  private toQuat = new Quaternion();
  private t = 1;

  constructor(
    private camera: Camera,
    private duration = 0.9,
  ) {}

  get active(): boolean {
    return this.t < 1;
  }

  start(toPos: Vector3, toQuat: Quaternion, onDone?: () => void): void {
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
    this.camera.quaternion.slerpQuaternions(this.fromQuat, this.toQuat, k);
    if (this.t >= 1) {
      const cb = this.onDone;
      this.onDone = undefined;
      cb?.();
    }
    return true;
  }
}
