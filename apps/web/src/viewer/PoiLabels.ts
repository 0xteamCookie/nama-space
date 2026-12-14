import { Ray, Vector3, type PerspectiveCamera } from 'three';
import { LANDMARK_CATEGORIES, type Poi } from '@namma/core';
import type { Collider } from './Collider.ts';

const MAX_DISTANCE = 40;

export interface LabelOptions {
  /** Metres above the floor. */
  height: number;
  /** Zone name tags only make sense from above. */
  overviewOnly: boolean;
  variant: 'poi' | 'zone';
}

/**
 * Floating name tags for points of interest, as plain DOM elements positioned every frame.
 * Tags hide when behind the camera, too far away, or blocked by a wall (checked against the BVH
 * a few labels per frame so the cost stays flat however many POIs a space has).
 */
export class PoiLabels {
  private root: HTMLDivElement;
  private items: { poi: Poi; el: HTMLButtonElement; anchor: Vector3; visible: boolean; occluded: boolean; x: number; y: number }[] = [];
  private cursor = 0;
  private v = new Vector3();
  private ray = new Ray();
  selectedId: string | null = null;

  onSelect: (poi: Poi) => void = () => {};

  private opts: LabelOptions;

  constructor(container: HTMLElement, pois: Poi[], private collider: Collider, opts: Partial<LabelOptions> = {}) {
    this.opts = { height: 1.9, overviewOnly: false, variant: 'poi', ...opts };
    this.root = document.createElement('div');
    this.root.dataset.role = 'poi-layer';
    container.appendChild(this.root);
    for (const poi of pois) this.add(poi);
  }

  add(poi: Poi, custom = false): void {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.role = this.opts.variant === 'zone' ? 'zone-label' : 'poi-label';
    if (custom) el.dataset.custom = 'true';
    el.innerHTML = this.opts.variant === 'zone' ? `<span></span><small></small>` : `<span data-role="poi-dot"></span><span></span>`;
    const spans = el.querySelectorAll('span');
    spans[spans.length - 1]!.textContent = poi.name;
    if (this.opts.variant === 'zone') el.querySelector('small')!.textContent = poi.category;
    el.title = `${poi.name}. Click for directions.`;
    const stop = (e: Event) => e.stopPropagation();
    el.addEventListener('touchstart', stop, { passive: true });
    el.addEventListener('mousedown', stop);
    el.addEventListener('pointerdown', stop);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onSelect(poi);
    });
    el.style.display = 'none';
    this.root.appendChild(el);
    const floor = this.collider.floorAt(poi.position[0], poi.position[1], 1.2) ?? 0;
    this.items.push({
      poi,
      el,
      anchor: new Vector3(poi.position[0], floor + this.opts.height, poi.position[1]),
      visible: false,
      occluded: false,
      x: 0,
      y: 0,
    });
  }

  remove(id: string): void {
    const i = this.items.findIndex((it) => it.poi.id === id);
    if (i < 0) return;
    this.items[i]!.el.remove();
    this.items.splice(i, 1);
  }

  update(camera: PerspectiveCamera, width: number, height: number, overview: boolean): void {
    // Occlusion: test a couple of labels per frame against the scan.
    for (let k = 0; k < Math.min(2, this.items.length); k++) {
      const it = this.items[this.cursor++ % this.items.length]!;
      if (overview) {
        it.occluded = false;
        continue;
      }
      this.ray.origin.copy(camera.position);
      const dist = this.ray.direction.copy(it.anchor).sub(camera.position).length();
      this.ray.direction.normalize();
      const hit = this.collider.bvh.raycastFirst(this.ray);
      it.occluded = !!hit && hit.distance < dist - 0.3;
    }

    for (const it of this.items) {
      const d = it.anchor.distanceTo(camera.position);
      this.v.copy(it.anchor).project(camera);
      const onScreen = this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1;
      // Doors, open ends and stairs only label up close, so they do not crowd the view.
      const reach = LANDMARK_CATEGORIES.includes(it.poi.category) ? 9 : MAX_DISTANCE;
      const show = onScreen && (overview || (!this.opts.overviewOnly && d < reach && !it.occluded));
      if (show !== it.visible) {
        it.el.style.display = show ? 'flex' : 'none';
        it.visible = show;
      }
      if (!show) continue;
      it.x = (this.v.x * 0.5 + 0.5) * width;
      it.y = (-this.v.y * 0.5 + 0.5) * height;
      it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) translate(-50%, -100%)`;
      it.el.style.opacity = overview ? '1' : String(Math.max(0.55, 1 - d / MAX_DISTANCE));
      it.el.dataset.selected = String(this.selectedId === it.poi.id);
    }
  }

  /** The label under the screen centre, for selecting with the crosshair while the mouse is captured. */
  atCentre(width: number, height: number): Poi | null {
    let best: Poi | null = null;
    let bestD = 60;
    for (const it of this.items) {
      if (!it.visible) continue;
      const d = Math.hypot(it.x - width / 2, it.y - height / 2);
      if (d < bestD) {
        bestD = d;
        best = it.poi;
      }
    }
    return best;
  }

  dispose(): void {
    this.root.remove();
  }
}
