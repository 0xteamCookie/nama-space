import fs from 'node:fs/promises';
import path from 'node:path';
import type { Metadata } from 'next';
import Link from 'next/link';
import { marked } from 'marked';
import { SiteHeader } from '@/components/SiteHeader';
import styles from '../../sop/sop.module.css';

export const metadata: Metadata = {
  title: 'How to present',
  description: 'The plan for the Namma Space final: Day 1 run sheet, the 10 minute pitch, demo script, backups and likely questions.',
};

/** Rendered from docs/PRESENTING.md so the repository and the site say the same thing. */
export default async function GuidePage() {
  const md = await fs.readFile(path.join(process.cwd(), '..', '..', 'docs', 'PRESENTING.md'), 'utf8');
  const html = await marked.parse(md, { gfm: true });
  return (
    <>
      <SiteHeader />
      <main className={styles.main}>
        <p style={{ maxWidth: 820, margin: '0 auto 14px' }}>
          <Link href="/pitch">Open the slides</Link> · press P in the deck for presenter notes
        </p>
        <article className={styles.article} dangerouslySetInnerHTML={{ __html: html }} />
      </main>
    </>
  );
}
