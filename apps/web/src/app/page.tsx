import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { formatBytes, formatCount, formatDate } from '@/lib/format';
import { getManifest, listSpaces, spaceBaseUrl } from '@/lib/spaces';
import styles from './page.module.css';

const STEPS = [
  {
    n: '01',
    title: 'Capture',
    body: 'Walk the space once with a LiDAR phone following the SOP: perimeter first, then furniture, floor and ceiling. About 2 minutes per room.',
  },
  {
    n: '02',
    title: 'Stitch',
    body: 'Each room is exported as glTF and placed in a single space.json. Multi room floors are stitched by position and heading.',
  },
  {
    n: '03',
    title: 'Understand',
    body: 'The pipeline finds the floor and ceiling from surface height histograms and squares the walls to the axes automatically.',
  },
  {
    n: '04',
    title: 'Map',
    body: 'Every triangle is rasterised into a 10 cm walkability grid: floor, obstacles, body clearance. A* on this grid gives routes that stay on the floor.',
  },
  {
    n: '05',
    title: 'Optimise',
    body: 'Geometry is welded and meshopt compressed, textures move to WebP, and assets get content hashed names for permanent caching.',
  },
  {
    n: '06',
    title: 'Explore and navigate',
    body: 'A zero install viewer with WASD and mouse and real collision. Rooms are found automatically; click one to see its name, search with typos, and follow a live route on the floor.',
  },
];

export default async function Home() {
  const spaces = await listSpaces();
  const featured = spaces[0] ? await getManifest(spaces[0].id) : null;
  const manifests = await Promise.all(spaces.map((s) => getManifest(s.id)));

  return (
    <>
      <SiteHeader />
      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <p className="eyebrow">Indoor digital twins</p>
            <h1 className={`display ${styles.title}`}>
              Scan a room on your phone. <span className={styles.accent}>Walk through it</span> in any browser.
            </h1>
            <p className={styles.lede}>
              Namma Space turns a smartphone capture of a real interior into a walkable 3D twin. The floor is
              found, the walls are squared, the model is compressed for the web, and anyone with the link can
              explore it in first person, search for a place and be guided there around real obstacles.
            </p>
            <div className={styles.ctas}>
              {featured ? (
                <Link className="btn btn-primary" href={`/spaces/${featured.id}`}>
                  Walk through {featured.name}
                  <Arrow />
                </Link>
              ) : null}
              <Link className="btn btn-ghost" href="/sop">
                Read the capture SOP
              </Link>
            </div>
          </div>

          {featured ? (
            <Link href={`/spaces/${featured.id}`} className={styles.heroCard}>
              <div className={styles.heroPlan}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={spaceBaseUrl(featured.id) + featured.assets.plan} alt={`Top down view of ${featured.name}`} />
              </div>
              <dl className={styles.heroStats}>
                <Stat label="Triangles" value={formatCount(featured.stats.triangles)} />
                <Stat label="Scan to web" value={`${formatBytes(featured.stats.inputBytes)} to ${formatBytes(featured.stats.outputBytes)}`} />
                <Stat label="Walkable" value={`${featured.floor.walkableArea} m²`} />
                <Stat
                  label="Processed in"
                  value={`${(featured.timings.reduce((a, t) => a + t.ms, 0) / 1000).toFixed(1)} s`}
                />
              </dl>
            </Link>
          ) : null}
        </section>

        <section id="spaces" className={styles.section}>
          <div className={styles.sectionHead}>
            <p className="eyebrow">Spaces</p>
            <h2 className={`display ${styles.h2}`}>Reconstructed and ready to walk</h2>
          </div>
          {spaces.length === 0 ? (
            <div className={styles.empty}>
              <p>No spaces processed yet. Run the pipeline on a capture folder:</p>
              <code>npm run pipeline -- process test/sample-data/room-01</code>
            </div>
          ) : (
            <div className={styles.grid}>
              {manifests.map((m) =>
                m ? (
                  <Link key={m.id} href={`/spaces/${m.id}`} className={styles.card}>
                    <div className={styles.cardPlan}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={spaceBaseUrl(m.id) + m.assets.plan} alt="" loading="lazy" />
                    </div>
                    <div className={styles.cardBody}>
                      <p className="eyebrow">{m.credit ? 'Open model, not our capture' : m.location || m.capture.device || 'Indoor space'}</p>
                      <h3 className={styles.cardTitle}>{m.name}</h3>
                      <p className={styles.cardMeta}>
                        {formatCount(m.stats.triangles)} triangles · {m.floor.footprintArea} m² footprint
                        {m.floor.ceilingHeight ? ` · ${m.floor.ceilingHeight} m ceiling` : ''}
                      </p>
                      <p className={styles.cardMeta}>{m.credit ? m.credit : `Processed ${formatDate(m.processedAt)}`}</p>
                    </div>
                  </Link>
                ) : null,
              )}
            </div>
          )}
        </section>

        <section id="pipeline" className={styles.section}>
          <div className={styles.sectionHead}>
            <p className="eyebrow">Pipeline</p>
            <h2 className={`display ${styles.h2}`}>From a phone scan to a walkable twin in one command</h2>
          </div>
          <ol className={styles.steps}>
            {STEPS.map((s) => (
              <li key={s.n} className={styles.step}>
                <span className={styles.stepNum}>{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
          {featured ? (
            <pre className={styles.terminal} aria-label="Pipeline log for the featured space">
              <code>
                <span className={styles.dim}>$</span> npm run pipeline -- process test/sample-data/{featured.id}
                {'\n'}
                {featured.timings.map((t) => (
                  <span key={t.stage} className={styles.dim}>
                    {'  > '}
                    {t.stage.padEnd(30)}
                    {`${t.ms.toFixed(0)} ms`.padStart(9)}
                    {'\n'}
                  </span>
                ))}
                {`  Done. ${formatBytes(featured.stats.inputBytes)} scan to ${formatBytes(featured.stats.outputBytes)} web asset.`}
              </code>
            </pre>
          ) : null}
        </section>
      </main>
      <footer className={styles.footer}>
        <span>Namma Space</span>
        <span className={styles.dim}>Built for Techfest 2026-27, IIT Bombay</span>
      </footer>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
