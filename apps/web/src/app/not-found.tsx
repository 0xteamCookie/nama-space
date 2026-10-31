import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main style={{ maxWidth: 640, margin: '80px auto', padding: '0 24px' }}>
        <p className="eyebrow">404</p>
        <h1 className="display" style={{ fontSize: 44, margin: '12px 0 16px' }}>
          This space does not exist yet.
        </h1>
        <p style={{ color: 'var(--ink-2)', marginBottom: 28 }}>It may not have been processed, or the link has a typo.</p>
        <Link className="btn btn-primary" href="/">
          See all spaces
        </Link>
      </main>
    </>
  );
}
