import path from 'node:path';
import { Document, Logger, NodeIO, Primitive, type Node, type mat4 } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, meshopt, prune, simplify, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import type { PipelineOptions, ScanPart } from '@namma/core';
import type { TriangleSoup } from '../analysis/triangles.ts';

let ioPromise: Promise<NodeIO> | null = null;

export function getIO(): Promise<NodeIO> {
  ioPromise ??= (async () => {
    await MeshoptEncoder.ready;
    return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
    });
  })();
  return ioPromise;
}

const quiet = new Logger(Logger.Verbosity.WARN);

const SUPPORTED = new Set(['.glb', '.gltf']);

/**
 * Loads every scan part and stitches them into one document. Each part is wrapped in its own node
 * carrying the placement from the space config, so rooms captured separately line up.
 */
export async function loadParts(inputDir: string, parts: ScanPart[]): Promise<Document> {
  const io = await getIO();
  const doc = new Document().setLogger(quiet);
  doc.createBuffer();
  const scene = doc.createScene('space');
  doc.getRoot().setDefaultScene(scene);

  for (const [i, part] of parts.entries()) {
    const file = path.resolve(inputDir, part.file);
    if (!SUPPORTED.has(path.extname(file).toLowerCase())) {
      throw new Error(`Unsupported scan format "${part.file}". Export the scan as glTF (.glb or .gltf).`);
    }
    const partDoc = (await io.read(file)).setLogger(quiet);
    const wrapper = partDoc.createNode(`part-${i}:${path.basename(part.file)}`);
    wrapper.setTranslation(part.position ?? [0, 0, 0]);
    const half = (part.rotationY * Math.PI) / 360;
    wrapper.setRotation([0, Math.sin(half), 0, Math.cos(half)]);
    wrapper.setScale([part.scale, part.scale, part.scale]);
    const partScene = partDoc.getRoot().getDefaultScene() ?? partDoc.getRoot().listScenes()[0];
    if (!partScene) throw new Error(`Scan "${part.file}" has no scene`);
    for (const child of partScene.listChildren()) wrapper.addChild(child);
    for (const s of partDoc.getRoot().listScenes()) s.dispose();
    const keep = partDoc.createScene('part');
    keep.addChild(wrapper);

    mergeDocuments(doc, partDoc);
    for (const s of doc.getRoot().listScenes()) {
      if (s === scene) continue;
      for (const child of s.listChildren()) scene.addChild(child);
      s.dispose();
    }
  }
  await doc.transform(unpartition());
  return doc;
}

/** Collects all triangles in world space. Handles indexed and non indexed, quantised or float data. */
export function extractTriangles(doc: Document): TriangleSoup {
  const chunks: Float32Array[] = [];
  let total = 0;
  const scene = doc.getRoot().getDefaultScene();
  if (!scene) return new Float32Array();
  const a = [0, 0, 0];
  scene.traverse((node: Node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) continue;
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      const tris = Math.floor(count / 3);
      const out = new Float32Array(tris * 9);
      for (let i = 0; i < tris * 3; i++) {
        const vi = idx ? idx.getScalar(i) : i;
        pos.getElement(vi, a);
        applyMat4(m, a, out, i * 3);
      }
      chunks.push(out);
      total += out.length;
    }
  });
  const soup = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    soup.set(c, off);
    off += c.length;
  }
  return soup;
}

function applyMat4(m: mat4, v: number[], out: Float32Array, o: number) {
  const x = v[0]!, y = v[1]!, z = v[2]!;
  out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
}

/** Re-roots the scene under one node that rotates about Y then translates (floor to y = 0, centred). */
export function applyNormalisation(doc: Document, angle: number, translation: [number, number, number]): void {
  const scene = doc.getRoot().getDefaultScene();
  if (!scene) throw new Error('applyNormalisation: no scene');
  const root = doc.createNode('namma-space-root');
  root.setRotation([0, Math.sin(angle / 2), 0, Math.cos(angle / 2)]);
  root.setTranslation(translation);
  for (const child of scene.listChildren()) root.addChild(child);
  scene.addChild(root);
}

/**
 * LiDAR apps bake real world lighting into the texture. Marking materials unlit stops viewers from
 * lighting them a second time, which is what makes scans look flat and grey in generic viewers.
 */
export function markUnlit(doc: Document): void {
  const ext = doc.createExtension(KHRMaterialsUnlit);
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setExtension('KHR_materials_unlit', ext.createUnlit());
    mat.setMetallicFactor(0).setRoughnessFactor(1);
  }
}

/** Web delivery: dedupe, weld, optional decimation, WebP textures, meshopt geometry compression. */
export async function optimise(doc: Document, opts: PipelineOptions): Promise<void> {
  await MeshoptSimplifier.ready;
  const transforms = [dedup(), weld()];
  if (opts.simplifyRatio < 1) {
    transforms.push(simplify({ simplifier: MeshoptSimplifier, ratio: opts.simplifyRatio, error: 0.001 }));
  }
  transforms.push(
    prune(),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [opts.maxTextureSize, opts.maxTextureSize],
      quality: opts.textureQuality,
    }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await doc.transform(...transforms);
}

export function documentStats(doc: Document) {
  let triangles = 0;
  let vertices = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      vertices += pos?.getCount() ?? 0;
      triangles += Math.floor((idx ? idx.getCount() : (pos?.getCount() ?? 0)) / 3);
    }
  }
  return { triangles, vertices, textures: doc.getRoot().listTextures().length };
}
