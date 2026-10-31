type V3 = [number, number, number];

/** Builds triangle soups for synthetic rooms, with every face's normal pointing where asked. */
export class SoupBuilder {
  private v: number[] = [];

  tri(a: V3, b: V3, c: V3, want: V3): this {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const flip = n[0]! * want[0] + n[1]! * want[1] + n[2]! * want[2] < 0;
    this.v.push(...a, ...(flip ? c : b), ...(flip ? b : c));
    return this;
  }

  quad(a: V3, b: V3, c: V3, d: V3, want: V3): this {
    return this.tri(a, b, c, want).tri(a, c, d, want);
  }

  /** Axis aligned box; normals point outward, like furniture seen from inside a room. */
  box(min: V3, max: V3): this {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]);
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0]);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    return this;
  }

  /** A closed room from the inside: floor up, ceiling down, walls facing in. */
  room(w: number, d: number, h: number): this {
    const x = w / 2;
    const z = d / 2;
    this.quad([-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [0, 1, 0]);
    this.quad([-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z], [0, -1, 0]);
    this.quad([-x, 0, -z], [-x, h, -z], [-x, h, z], [-x, 0, z], [1, 0, 0]);
    this.quad([x, 0, -z], [x, h, -z], [x, h, z], [x, 0, z], [-1, 0, 0]);
    this.quad([-x, 0, -z], [x, 0, -z], [x, h, -z], [-x, h, -z], [0, 0, 1]);
    this.quad([-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z], [0, 0, -1]);
    return this;
  }

  build(): Float32Array {
    return new Float32Array(this.v);
  }
}
