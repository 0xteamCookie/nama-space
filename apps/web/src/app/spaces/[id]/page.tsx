import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SpaceViewer } from '@/components/viewer/SpaceViewer';
import { getManifest, listSpaces, spaceBaseUrl } from '@/lib/spaces';

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await listSpaces()).map((s) => ({ id: s.id }));
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const m = await getManifest(id);
  if (!m) return {};
  return {
    title: m.name,
    description: m.description || `Walk through ${m.name} in 3D.`,
    openGraph: { images: [spaceBaseUrl(id) + m.assets.floorplan] },
  };
}

export default async function SpacePage({ params }: Props) {
  const { id } = await params;
  const manifest = await getManifest(id);
  if (!manifest) notFound();
  return <SpaceViewer manifest={manifest} baseUrl={spaceBaseUrl(id)} />;
}
