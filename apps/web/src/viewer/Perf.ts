import type { WebGLRenderer } from 'three';

export interface FrameStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  pixelRatio: number;
}

/**
 * Measures frame rate and adapts render resolution: drops pixel ratio when the GPU cannot keep up,
 * raises it again when there is headroom. Keeps low end laptops and phones smooth.
 */
export class Perf {
  private frames = 0;
  private elapsed = 0;
  private slow = 0;
  private fast = 0;
  readonly maxRatio: number;
  ratio: number;
  adaptive = true;

  constructor(private renderer: WebGLRenderer) {
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.ratio = this.maxRatio;
    renderer.setPixelRatio(this.ratio);
  }

  /** Returns stats twice a second, otherwise null. */
  tick(dt: number): FrameStats | null {
    this.frames++;
    this.elapsed += dt;
    if (this.elapsed < 0.5) return null;
    const fps = this.frames / this.elapsed;
    const frameMs = (this.elapsed / this.frames) * 1000;
    this.frames = 0;
    this.elapsed = 0;

    if (this.adaptive) {
      if (fps < 40) {
        this.fast = 0;
        if (++this.slow >= 2 && this.ratio > 0.6) {
          this.setRatio(Math.max(0.6, this.ratio - 0.25));
          this.slow = 0;
        }
      } else if (fps > 57) {
        this.slow = 0;
        if (++this.fast >= 6 && this.ratio < this.maxRatio) {
          this.setRatio(Math.min(this.maxRatio, this.ratio + 0.25));
          this.fast = 0;
        }
      } else {
        this.slow = this.fast = 0;
      }
    }

    const info = this.renderer.info.render;
    return { fps, frameMs, drawCalls: info.calls, triangles: info.triangles, pixelRatio: this.ratio };
  }

  private setRatio(r: number) {
    this.ratio = r;
    this.renderer.setPixelRatio(r);
  }
}
