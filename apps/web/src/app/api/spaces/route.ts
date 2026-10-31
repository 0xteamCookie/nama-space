import { NextResponse } from 'next/server';
import { listSpaces } from '@/lib/spaces';

export const dynamic = 'force-static';

/** Index of processed spaces. Static at build time; the CDN serves it. */
export async function GET() {
  return NextResponse.json({ spaces: await listSpaces() });
}
