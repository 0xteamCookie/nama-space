import { NextResponse } from 'next/server';
import { getManifest, listSpaces, spaceBaseUrl } from '@/lib/spaces';

export const dynamic = 'force-static';
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await listSpaces()).map((s) => ({ id: s.id }));
}

/** Full manifest for one space, with absolute asset URLs resolved for API consumers. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const manifest = await getManifest(id);
  if (!manifest) return NextResponse.json({ error: 'Space not found' }, { status: 404 });
  const base = spaceBaseUrl(id);
  return NextResponse.json({
    ...manifest,
    urls: {
      scene: base + manifest.assets.scene,
      floorplan: base + manifest.assets.floorplan,
      navGrid: base + manifest.assets.navGrid,
      viewer: `/spaces/${id}`,
    },
  });
}
