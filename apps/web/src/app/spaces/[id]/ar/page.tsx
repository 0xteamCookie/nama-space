import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArNavigator } from '@/components/ar/ArNavigator';
import { getManifest, listSpaces, spaceBaseUrl } from '@/lib/spaces';

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await listSpaces()).map((s) => ({ id: s.id }));
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const m = await getManifest((await params).id);
  return m ? { title: `${m.name}, on site navigation` } : {};
}

export default async function ArPage({ params }: Props) {
  const { id } = await params;
  const manifest = await getManifest(id);
  if (!manifest) notFound();
  return <ArNavigator manifest={manifest} baseUrl={spaceBaseUrl(id)} />;
}
