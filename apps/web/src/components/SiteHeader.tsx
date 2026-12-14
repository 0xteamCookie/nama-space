import Link from 'next/link';
import styles from './SiteHeader.module.css';

export function SiteHeader() {
  const repo = process.env.NEXT_PUBLIC_REPO_URL;
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.brand}>
        <Logo />
        <span>Namma Space</span>
      </Link>
      <nav className={styles.nav}>
        <Link href="/#spaces">Spaces</Link>
        <Link href="/#pipeline">Pipeline</Link>
        <Link href="/sop">Capture SOP</Link>
        <Link href="/pitch">Pitch</Link>
        {repo ? (
          <a href={repo} target="_blank" rel="noreferrer">
            Source
          </a>
        ) : null}
      </nav>
    </header>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="6" fill="#0e1422" />
      <path d="M6 17V7l6 5 6-5v10" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="12" cy="17" r="1.8" fill="#ff6a1a" />
    </svg>
  );
}
