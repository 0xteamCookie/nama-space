import { DataTexture, DoubleSide, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry, RGBAFormat } from 'three';
import type { NavGrid } from '@namma/core';

/** Muted tints, one per zone, cycled. */
const PALETTE: [number, number, number][] = [
  [47, 184, 115],
  [255, 106, 26],
  [0, 150, 110],
  [150, 70, 180],
  [200, 150, 0],
  [0, 140, 190],
];

/**
 * A flat tint over the floor showing rooms and corridors, used in the overview. Built straight from the
 * nav grid's zone layer, one texel per 10 cm cell, so it lines up exactly with what search and routing use.
 * Every zone is faintly tinted; the hovered one is brighter and the selected one brightest.
 */
export class ZoneOverlay {
  readonly mesh: Mesh;
  private texture: DataTexture;
  private data: Uint8Array;
  private hovered = -1;
  private selected = -1;

  constructor(private grid: NavGrid) {
    const { width: w, depth: d, cellSize: cs } = grid;
    this.data = new Uint8Array(w * d * 4);
    this.texture = new DataTexture(this.data, w, d, RGBAFormat);
    this.texture.magFilter = NearestFilter;
    this.texture.minFilter = NearestFilter;
    const geo = new PlaneGeometry(w * cs, d * cs);
    const mat = new MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide });
    this.mesh = new Mesh(geo, mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(grid.originX + (w * cs) / 2, 0.04, grid.originZ + (d * cs) / 2);
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.paint();
  }

  set(hovered: number, selected: number): void {
    if (hovered === this.hovered && selected === this.selected) return;
    this.hovered = hovered;
    this.selected = selected;
    this.paint();
  }

  private paint(): void {
    const { width: w, depth: d } = this.grid;
    const zones = this.grid.zones;
    if (!zones) return;
    for (let z = 0; z < d; z++) {
      // Texture row 0 is the far (+z) edge once the plane is laid flat.
      const row = (d - 1 - z) * w;
      for (let x = 0; x < w; x++) {
        const k = zones[z * w + x]! - 1;
        const o = (row + x) * 4;
        if (k < 0) {
          this.data[o + 3] = 0;
          continue;
        }
        const [r, g, b] = PALETTE[k % PALETTE.length]!;
        this.data[o] = r;
        this.data[o + 1] = g;
        this.data[o + 2] = b;
        this.data[o + 3] = k === this.selected ? 120 : k === this.hovered ? 90 : 38;
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
    this.texture.dispose();
  }
}
