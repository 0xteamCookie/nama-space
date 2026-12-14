import type { Metadata } from 'next';
import { Deck } from '@/components/pitch/Deck';
import { getManifest, listSpaces } from '@/lib/spaces';
import { LANDMARK_CATEGORIES } from '@namma/core';
import { VENUE_CAPTURE, VENUE_SPACE_ID } from './venue';

export const metadata: Metadata = { title: 'Pitch' };

/** The final round pitch. Venue numbers come straight from the venue's manifest. */
export default async function PitchPage() {
  const [m, spaces] = await Promise.all([getManifest(VENUE_SPACE_ID), listSpaces()]);
  const total = m ? m.timings.reduce((a, t) => a + t.ms, 0) / 1000 : 0;
  const stats = {
    venueName: m?.name ?? 'Venue',
    venueId: VENUE_SPACE_ID,
    scans: VENUE_CAPTURE.scans,
    captureMinutes: VENUE_CAPTURE.minutes,
    rooms: m?.zones.length ?? 0,
    roomNames: m?.zones.map((z) => z.name) ?? [],
    places: m?.pois.length ?? 0,
    landmarks: m?.pois.filter((p) => LANDMARK_CATEGORIES.includes(p.category)).length ?? 0,
    walkable: m?.floor.walkableArea ?? 0,
    seconds: total,
    rawMb: (m?.stats.inputBytes ?? 0) / 1048576,
    webMb: (m?.stats.outputBytes ?? 0) / 1048576,
    spaces: spaces.length,
    siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://nama-space.vercel.app').replace(/\/$/, ''),
  };
  return <Deck stats={stats} />;
}
