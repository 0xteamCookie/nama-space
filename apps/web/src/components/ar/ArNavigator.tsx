'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { findPath, NavGrid, type Poi, type Point2, type SpaceManifest } from '@namma/core';
import { searchPlaces } from '@/lib/search';
import { describeTurn, type RouteState } from '@/viewer/Navigator';
import { TurnArrow, IconBack } from '@/components/viewer/icons';
import { yawBetween } from '@/ar/align';
import type { ArScene } from '@/ar/ArScene';
import styles from './ArNavigator.module.css';

type Step = 'destination' | 'locate' | 'running';

/**
 * Phone navigation on site. Pick a destination, tap where you stand on the plan and then something
 * you are facing, and follow arrows on the real floor (WebXR on Android). Phones without web AR get a
 * compass mode: the camera view with an arrow toward the next turn.
 */
export function ArNavigator({ manifest, baseUrl }: { manifest: SpaceManifest; baseUrl: string }) {
  const [grid, setGrid] = useState<NavGrid | null>(null);
  const [step, setStep] = useState<Step>('destination');
  const [query, setQuery] = useState('');
  const [dest, setDest] = useState<Poi | null>(null);
  const [start, setStart] = useState<Point2 | null>(null);
  const [facing, setFacing] = useState<Point2 | null>(null);
  const [arOk, setArOk] = useState<boolean | null>(null);
  const [route, setRoute] = useState<RouteState | null>(null);
  const [message, setMessage] = useState('');
  const [compass, setCompass] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ArScene | null>(null);

  const places = useMemo<Poi[]>(
    () => [
      ...manifest.zones.map((z) => ({ id: z.id, name: z.name, category: z.category, description: '', position: z.position })),
      ...manifest.pois,
    ],
    [manifest],
  );

  useEffect(() => {
    let live = true;
    fetch(baseUrl + manifest.assets.navGrid)
      .then((r) => r.json())
      .then((f) => live && setGrid(NavGrid.fromFile(f)))
      .catch(() => live && setMessage('Could not load the map for this space.'));
    import('@/ar/ArScene').then(({ ArScene }) => ArScene.supported()).then((ok) => live && setArOk(ok));
    return () => {
      live = false;
      sceneRef.current?.dispose();
    };
  }, [baseUrl, manifest]);

  const results = useMemo(() => searchPlaces(places, query).map((h) => h.item), [places, query]);
  const preview = useMemo(() => (grid && start && dest ? findPath(grid, start, dest.position) : null), [grid, start, dest]);

  // Plan image coordinates <-> floor coordinates.
  const b = manifest.planBounds;
  const toPlan = (p: Point2) => [((p[0] - b.minX) / (b.maxX - b.minX)) * 100, ((p[1] - b.minZ) / (b.maxZ - b.minZ)) * 100] as const;
  const onPlanTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!grid) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = b.minX + ((e.clientX - r.left) / r.width) * (b.maxX - b.minX);
    const z = b.minZ + ((e.clientY - r.top) / r.height) * (b.maxZ - b.minZ);
    if (!start || facing) {
      const cell = grid.nearestWalkable(x, z, 20);
      setStart(cell ? grid.cellToWorld(cell[0], cell[1]) : [x, z]);
      setFacing(null);
    } else {
      setFacing([x, z]);
    }
  };

  const begin = async () => {
    if (!grid || !dest || !start || !facing) return;
    const heading = yawBetween(start, facing);
    setStep('running');
    if (arOk && overlayRef.current) {
      const { ArScene } = await import('@/ar/ArScene');
      const scene = new ArScene(grid);
      sceneRef.current = scene;
      scene.events.on('route', setRoute);
      scene.events.on('arrived', (p) => setMessage(`You have arrived at ${p.name}.`));
      scene.events.on('ended', () => setStep('locate'));
      try {
        await scene.start(dest, start, heading, overlayRef.current);
      } catch (err) {
        setMessage(`AR could not start (${(err as Error).message}). Using compass mode.`);
        setCompass(true);
      }
    } else {
      setCompass(true);
    }
  };

  return (
    <div className={styles.root}>
      <header className={styles.head}>
        <Link href={`/spaces/${manifest.id}`} className={styles.back} aria-label="Back to the 3D view">
          <IconBack />
        </Link>
        <div>
          <p className={styles.eyebrow}>On site navigation</p>
          <h1 className={styles.title}>{manifest.name}</h1>
        </div>
      </header>

      {step === 'destination' ? (
        <section className={styles.card}>
          <h2>Where do you want to go?</h2>
          <input className={styles.input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rooms and places" aria-label="Search rooms and places" />
          <ul className={styles.list}>
            {results.slice(0, 12).map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => {
                    setDest(p);
                    setStep('locate');
                  }}
                >
                  <strong>{p.name}</strong>
                  <small>{p.category}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {step === 'locate' && dest ? (
        <section className={styles.card}>
          <h2>{!start ? 'Tap where you are standing' : !facing ? 'Now tap something you are facing' : 'Ready'}</h2>
          <p className={styles.note}>
            Going to <b>{dest.name}</b>. {!start ? 'Find your spot on the plan.' : !facing ? 'A door or wall straight ahead of you works best.' : 'Hold the phone up, facing that way, and start.'}
          </p>
          <div className={styles.plan} onClick={onPlanTap} role="button" aria-label="Plan of the space: tap your position, then a point you are facing">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={baseUrl + manifest.assets.plan} alt="" draggable={false} />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              {preview ? <polyline points={preview.map((p) => toPlan(p).join(',')).join(' ')} className={styles.routeLine} /> : null}
              {start && facing ? <line x1={toPlan(start)[0]} y1={toPlan(start)[1]} x2={toPlan(facing)[0]} y2={toPlan(facing)[1]} className={styles.facingLine} /> : null}
            </svg>
            {start ? <span className={styles.youDot} style={{ left: `${toPlan(start)[0]}%`, top: `${toPlan(start)[1]}%` }} /> : null}
            <span className={styles.destDot} style={{ left: `${toPlan(dest.position)[0]}%`, top: `${toPlan(dest.position)[1]}%` }} />
          </div>
          <div className={styles.actions}>
            <button className="btn btn-primary" disabled={!start || !facing || !preview} onClick={begin}>
              {arOk ? 'Start AR navigation' : 'Start compass navigation'}
            </button>
            <button className="btn btn-ghost" onClick={() => { setStep('destination'); setStart(null); setFacing(null); }}>
              Change destination
            </button>
          </div>
          {arOk === false ? <p className={styles.note}>This browser has no web AR (iPhone Safari, for example), so you will get compass mode: an arrow over the camera view.</p> : null}
          {start && !preview ? <p className={styles.warn}>No walkable route from that spot. Tap a different spot.</p> : null}
        </section>
      ) : null}

      <div ref={overlayRef} className={step === 'running' && !compass ? styles.overlay : styles.hidden}>
        {route ? (
          <div className={styles.hud}>
            <span className={styles.turn}>
              <TurnArrow turn={route.turn} />
            </span>
            <span>
              <strong>{describeTurn(route)}</strong>
              <small>{Math.max(1, Math.round(route.distance))} m to {route.poi.name}</small>
            </span>
          </div>
        ) : (
          <div className={styles.hud}>
            <span>
              <strong>{message || 'Look at the floor ahead to start'}</strong>
            </span>
          </div>
        )}
        <div className={styles.bottom}>
          <button className="btn btn-ghost" onClick={() => { sceneRef.current?.end(); setStart(null); setFacing(null); }}>
            Recenter
          </button>
          <button className="btn btn-primary" onClick={() => sceneRef.current?.end()}>
            End
          </button>
        </div>
      </div>

      {compass && grid && dest && start && facing ? (
        <CompassMode grid={grid} dest={dest} start={start} heading={yawBetween(start, facing)} onEnd={() => { setCompass(false); setStep('locate'); }} note={message} />
      ) : null}
      {message && step !== 'running' ? <p className={styles.warn}>{message}</p> : null}
    </div>
  );
}

/**
 * Fallback for phones without web AR: the rear camera full screen with a large arrow toward the next
 * turn. The compass reading when the visitor started (facing the point they tapped) ties the compass to
 * the map; "Next turn" advances along the route when they reach each corner.
 */
function CompassMode({ grid, dest, start, heading, onEnd, note }: { grid: NavGrid; dest: Poi; start: Point2; heading: number; onEnd: () => void; note: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [here, setHere] = useState<Point2>(start);
  const [deviceYaw, setDeviceYaw] = useState(heading);
  // iOS asks for compass permission explicitly; other browsers just send orientation events.
  const [needsPermission, setNeedsPermission] = useState(
    () => typeof window !== 'undefined' && typeof (window.DeviceOrientationEvent as unknown as { requestPermission?: unknown })?.requestPermission === 'function',
  );
  const zeroRef = useRef<number | null>(null);
  const path = useMemo(() => findPath(grid, here, dest.position), [grid, here, dest]);
  const next = path?.[1] ?? dest.position;
  const remaining = path ? path.slice(1).reduce((d, p, i) => d + Math.hypot(p[0] - (i ? path[i]![0] : here[0]), p[1] - (i ? path[i]![1] : here[1])), 0) : 0;

  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => {});
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  useEffect(() => {
    const onOrient = (e: DeviceOrientationEvent) => {
      const webkit = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      const compassDeg = webkit ?? (e.alpha !== null ? 360 - e.alpha : null);
      if (compassDeg === null || compassDeg === undefined) return;
      if (zeroRef.current === null) zeroRef.current = compassDeg;
      // Compass degrees grow clockwise; map yaw grows anticlockwise.
      setDeviceYaw(heading - ((compassDeg - zeroRef.current) * Math.PI) / 180);
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [heading]);

  const bearing = yawBetween(here, next);
  const turnDeg = (-(bearing - deviceYaw) * 180) / Math.PI;

  return (
    <div className={styles.compass}>
      <video ref={videoRef} autoPlay playsInline muted />
      <div className={styles.compassArrow} style={{ transform: `translate(-50%, -50%) rotate(${turnDeg}deg)` }}>
        <svg viewBox="0 0 100 100" width="160" height="160" aria-hidden="true">
          <path d="M50 8 L82 70 L50 56 L18 70 Z" fill="#2952ff" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
        </svg>
      </div>
      <div className={styles.hud}>
        <span>
          <strong>{path && path.length <= 2 ? `${dest.name} is ahead` : 'Walk where the arrow points, then tap Next turn'}</strong>
          <small>{Math.max(1, Math.round(remaining))} m to {dest.name}{note ? ` · ${note}` : ''}</small>
        </span>
      </div>
      <div className={styles.bottom}>
        {needsPermission ? (
          <button
            className="btn btn-ghost"
            onClick={async () => {
              const D = DeviceOrientationEvent as unknown as { requestPermission: () => Promise<string> };
              if ((await D.requestPermission()) === 'granted') setNeedsPermission(false);
            }}
          >
            Allow compass
          </button>
        ) : null}
        <button className="btn btn-ghost" onClick={() => setHere(next)} disabled={!path || path.length <= 2}>
          Next turn
        </button>
        <button className="btn btn-primary" onClick={onEnd}>
          End
        </button>
      </div>
    </div>
  );
}
