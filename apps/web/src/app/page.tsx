import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { formatBytes } from '@/lib/format';
import { getManifest, listSpaces, spaceBaseUrl } from '@/lib/spaces';
import styles from './page.module.css';

const STEPS = [
  {
    n: '01',
    title: 'Capture',
    body: 'Walk each room once with a LiDAR phone following the SOP: perimeter, then furniture, floor and ceiling, pausing at every sign. About 2 minutes a room.',
  },
  {
    n: '02',
    title: 'Stitch',
    body: 'Scans that share a doorway are fitted together automatically by matching their walls, so a whole floor becomes one space.',
  },
  {
    n: '03',
    title: 'Map',
    body: 'Floor and ceiling are found, walls squared, and every triangle rasterised into a 10 cm height map: floor, tiers, stairs, obstacles.',
  },
  {
    n: '04',
    title: 'Understand',
    body: 'The floor is split at doorways into rooms and corridors. Doors, stairs and open ends are found from the geometry alone.',
  },
  {
    n: '05',
    title: 'Claude looks around',
    body: 'Photos rendered inside the scan go to Claude, which reads door plates, describes each room and points at exits, extinguishers and boards. Each becomes a place.',
  },
  {
    n: '06',
    title: 'Walk and ask',
    body: 'A zero install viewer with WASD, collision and A* routes on the floor. Search by name, or ask a question and get a route to the answer.',
  },
];

export default async function Home() {
  const spaces = await listSpaces();
  const manifests = (await Promise.all(spaces.map((s) => getManifest(s.id)))).filter((m) => m !== null);
  // Lead with a real capture that Claude has looked around, if there is one.
  const featured =
    manifests.find((m) => !m.credit && m.zones.some((z) => z.description) && m.pois.some((p) => p.source === 'claude')) ?? manifests[0] ?? null;
  const room = featured?.zones.find((z) => z.description && z.photo) ?? featured?.zones[0] ?? null;
  const spotted = featured?.pois.filter((p) => p.source === 'claude') ?? [];
  const base = featured ? spaceBaseUrl(featured.id) : '';
  // The example answer names the room the spotted extinguisher is actually in (its nearest room centre).
  const fire = spotted.find((p) => p.category === 'Fire safety') ?? null;
  const fireRoom = fire
    ? featured?.zones.reduce<{ name: string; d: number } | null>((best, z) => {
        const d = Math.hypot(z.position[0] - fire.position[0], z.position[1] - fire.position[1]);
        return !best || d < best.d ? { name: z.name, d } : best;
      }, null)?.name
    : null;

  return (
    <>
      <SiteHeader />
      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <p className="eyebrow">Indoor digital twins · Techfest 2026-27</p>
            <h1 className={`display ${styles.title}`}>
              Scan a building with a phone. Walk it in a browser. <span className={styles.accent}>Ask the way.</span>
            </h1>
            <p className={styles.lede}>
              One command turns a LiDAR capture into a walkable 3D twin. The geometry gives rooms, doors and routes; Claude
              looks around the scan to name rooms, describe them and find exits, extinguishers and boards. Visitors walk
              through it, or just ask where something is.
            </p>
            <div className={styles.ctas}>
              {featured ? (
                <Link className="btn btn-primary" href={`/spaces/${featured.id}`}>
                  Walk through {featured.name}
                  <Arrow />
                </Link>
              ) : null}
              <Link className="btn btn-ghost" href="#how">
                How it works
              </Link>
            </div>
          </div>

          {featured ? (
            <Link href={`/spaces/${featured.id}`} className={styles.heroShot}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={base + (featured.assets.cover || featured.assets.plan)} alt={`First person view inside ${featured.name}, rendered from the scan`} />
              {room?.description ? (
                <div className={styles.heroNote}>
                  <p className={styles.noteKicker}>{room.category}</p>
                  <p className={styles.noteName}>{room.name}</p>
                  <p className={styles.noteText}>{room.description}</p>
                  <p className={styles.noteBy}>Described by Claude from the scan</p>
                </div>
              ) : null}
              <div className={styles.heroAsk} aria-hidden="true">
                <span>Ask or search</span> “where is the fire extinguisher?”
              </div>
            </Link>
          ) : null}
        </section>

        {featured ? (
          <section id="how" className={styles.section}>
            <div className={styles.sectionHead}>
              <p className="eyebrow">What happens to one scan</p>
              <h2 className={`display ${styles.h2}`}>
                {featured.name}: {(featured.stats.inputBytes / 1e6).toFixed(1)} MB of phone scan, {(featured.timings.reduce((a, t) => a + t.ms, 0) / 1000).toFixed(0)} seconds later
              </h2>
            </div>
            <div className={styles.how}>
              <figure className={styles.howCard}>
                <div className={styles.howImg}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={styles.contain} src={base + featured.assets.plan} alt={`Top down view of ${featured.name}`} loading="lazy" />
                </div>
                <figcaption>
                  <p className={styles.howKicker}>Geometry</p>
                  <h3>
                    {featured.zones.length} room{featured.zones.length === 1 ? '' : 's'}, {featured.pois.filter((p) => p.category === 'Doorway').length} door
                    {featured.pois.filter((p) => p.category === 'Doorway').length === 1 ? '' : 's'}, {featured.floor.walkableArea} m² walkable
                  </h3>
                  <p>The floor is split at doorways into {featured.zones.map((z) => z.name).join(' and ')}. A* routes run on a 10 cm grid of the floor.</p>
                </figcaption>
              </figure>
              <figure className={styles.howCard}>
                <div className={styles.howImg}>
                  {room?.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={base + room.photo} alt={`View inside ${room.name}, rendered from the scan`} loading="lazy" />
                  ) : null}
                </div>
                <figcaption>
                  <p className={`${styles.howKicker} ${styles.seen}`}>Claude looked around</p>
                  <h3>{spotted.length ? `Spotted ${spotted.length} things and placed them in 3D` : 'Named and described every room'}</h3>
                  {spotted.length ? (
                    <ul className={styles.tags}>
                      {spotted.slice(0, 6).map((p) => (
                        <li key={p.id}>{p.name}</li>
                      ))}
                    </ul>
                  ) : null}
                  {featured.signReading?.rooms[0]?.evidence ? <p className={styles.quote}>“{featured.signReading.rooms[0].evidence}”</p> : null}
                </figcaption>
              </figure>
              <figure className={styles.howCard}>
                <div className={`${styles.howImg} ${styles.askDemo}`}>
                  <p className={styles.askQ}>Is there a fire extinguisher near me?</p>
                  <p className={styles.askA}>
                    {fire
                      ? `Yes, there is one in ${fireRoom ?? 'this space'}. Follow the route on the floor.`
                      : 'Ask anything about the space and get a route to the answer.'}
                  </p>
                  <span className={styles.askBtn}>Route there</span>
                </div>
                <figcaption>
                  <p className={styles.howKicker}>Visitors</p>
                  <h3>Walk, search, or ask in plain words</h3>
                  <p>Questions go to Claude with this space’s rooms, what it spotted and your walking distances. The answer comes with a route.</p>
                </figcaption>
              </figure>
            </div>
          </section>
        ) : null}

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
              {manifests.map((m) => {
                const seen = m.pois.filter((p) => p.source === 'claude').length;
                return (
                  <Link key={m.id} href={`/spaces/${m.id}`} className={styles.card}>
                    <div className={styles.cardShot}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={spaceBaseUrl(m.id) + (m.assets.cover || m.assets.plan)} alt="" loading="lazy" />
                      <span className={styles.cardBadge}>{m.credit ? 'Open model' : 'Our phone scan'}</span>
                    </div>
                    <div className={styles.cardBody}>
                      <h3 className={styles.cardTitle}>{m.name}</h3>
                      <p className={styles.cardMeta}>
                        {m.zones.length || 1} room{m.zones.length > 1 ? 's' : ''} · {m.pois.length} places · {m.floor.walkableArea} m² walkable
                      </p>
                      {seen ? <p className={styles.cardSeen}>{seen} spotted by Claude</p> : null}
                      {m.credit ? <p className={styles.cardCredit}>{m.credit}</p> : null}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section id="pipeline" className={styles.section}>
          <div className={styles.sectionHead}>
            <p className="eyebrow">Pipeline</p>
            <h2 className={`display ${styles.h2}`}>From a phone scan to a twin you can ask, in one command</h2>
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

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
