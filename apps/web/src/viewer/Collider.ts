import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Line3, Mesh, Ray, Vector3, type Object3D } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/**
 * A single static BVH over every triangle of the scan, in world space. Used for capsule collision
 * while walking and for picking in overview mode. Positions are de-quantised here, because the
 * pipeline ships meshopt compressed, quantised geometry.
 */
export class Collider {
  readonly bvh: MeshBVH;
  readonly geometry: BufferGeometry;

  constructor(root: Object3D) {
    root.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    root.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });

    let vertexCount = 0;
    let indexCount = 0;
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      vertexCount += pos.count;
      indexCount += m.geometry.index ? m.geometry.index.count : pos.count;
    }

    const positions = new Float32Array(vertexCount * 3);
    const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    const v = new Vector3();
    let vo = 0;
    let io = 0;
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      const base = vo;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        positions[vo * 3] = v.x;
        positions[vo * 3 + 1] = v.y;
        positions[vo * 3 + 2] = v.z;
        vo++;
      }
      const idx = m.geometry.index;
      if (idx) for (let i = 0; i < idx.count; i++) indices[io++] = base + idx.getX(i);
      else for (let i = 0; i < pos.count; i++) indices[io++] = base + i;
    }

    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(positions, 3));
    this.geometry.setIndex(new BufferAttribute(indices, 1));
    this.bvh = new MeshBVH(this.geometry);
  }

  /**
   * Resolves a capsule (segment plus radius) out of the geometry. Returns the corrected segment
   * start; the caller derives how far it was pushed. Based on the three-mesh-bvh character example.
   */
  resolveCapsule(segment: Line3, radius: number): Line3 {
    const box = tmpBox.makeEmpty().expandByPoint(segment.start).expandByPoint(segment.end);
    box.min.addScalar(-radius);
    box.max.addScalar(radius);
    this.bvh.shapecast({
      intersectsBounds: (b) => b.intersectsBox(box),
      intersectsTriangle: (tri) => {
        const distance = tri.closestPointToSegment(segment, tmpTriPoint, tmpCapsulePoint);
        if (distance < radius) {
          const depth = radius - distance;
          const dir = tmpCapsulePoint.sub(tmpTriPoint).normalize();
          segment.start.addScaledVector(dir, depth);
          segment.end.addScaledVector(dir, depth);
        }
      },
    });
    return segment;
  }

  /** First hit along a ray, optionally ignoring anything above a height (the cut away ceiling). */
  raycast(ray: Ray, maxY = Infinity): { point: Vector3; normal: Vector3; distance: number } | null {
    const hits = this.bvh.raycast(ray, DoubleSide);
    hits.sort((a, b) => a.distance - b.distance);
    for (const h of hits) {
      if (h.point.y > maxY) continue;
      const normal = h.face?.normal.clone() ?? new Vector3(0, 1, 0);
      if (normal.dot(ray.direction) > 0) normal.negate();
      return { point: h.point.clone(), normal, distance: h.distance };
    }
    return null;
  }

  /** Height of the floor directly under (x, z), searched downward from `fromY`. */
  floorAt(x: number, z: number, fromY: number): number | null {
    tmpRay.origin.set(x, fromY, z);
    tmpRay.direction.set(0, -1, 0);
    const hit = this.bvh.raycastFirst(tmpRay, DoubleSide);
    return hit ? hit.point.y : null;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

const tmpBox = new Box3();
const tmpTriPoint = new Vector3();
const tmpCapsulePoint = new Vector3();
const tmpRay = new Ray();
