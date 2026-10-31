import fs from 'node:fs/promises';
import path from 'node:path';
import type { Metadata } from 'next';
import { marked } from 'marked';
import { SiteHeader } from '@/components/SiteHeader';
import styles from './sop.module.css';

export const metadata: Metadata = {
  title: 'Capture SOP',
  description: 'Standard operating procedure for capturing an indoor space for Namma Space.',
};

/** The SOP lives in docs/SOP.md so the repository and the site never drift apart. */
export default async function SopPage() {
  const md = await fs.readFile(path.join(process.cwd(), '..', '..', 'docs', 'SOP.md'), 'utf8');
  const html = await marked.parse(md, { gfm: true });
  return (
    <>
      <SiteHeader />
      <main className={styles.main}>
        <article className={styles.article} dangerouslySetInnerHTML={{ __html: html }} />
      </main>
    </>
  );
}
