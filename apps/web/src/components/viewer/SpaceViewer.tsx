'use client';

import Link from 'next/link';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { tourOrder, type Poi, type SpaceManifest, type Zone } from '@namma/core';
import type { RouteState } from '@/viewer/Navigator';
import { formatPoseHash, parsePoseHash } from '@/viewer/deeplink';
import type { FrameStats } from '@/viewer/Perf';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type ViewerSettings } from '@/viewer/settings';
import type { Viewer, ViewerMode } from '@/viewer/Viewer';
import { formatBytes, formatCount } from '@/lib/format';
import { CUSTOM_PREFIX, exportForSpaceJson, loadCustomPlaces, makeCustomPlace, saveCustomPlaces } from '@/lib/customPlaces';
import { PlaceSearch, type PlaceEntry } from './PlaceSearch';
import { ZoneCard } from './ZoneCard';
import {
  IconBack,
  IconClose,
  IconCube,
  IconExpand,
  IconHelp,
  IconHome,
  IconInfo,
  IconLink,
  IconMap,
  IconSettings,
  IconWalk,
  TurnArrow,
} from './icons';
import styles from './SpaceViewer.module.css';

type Phase = 'loading' | 'ready' | 'error';
type Panel = 'help' | 'settings' | 'info' | null;

const CONTROLS: [string, string][] = [
  ['W A S D', 'Move'],
  ['Mouse', 'Look around'],
  ['Shift', 'Run'],
  ['Space', 'Jump, or rise while flying'],
  ['C', 'Descend while flying'],
  ['F', 'Toggle fly mode'],
  ['Tab', 'Switch walk and overview'],
  ['/', 'Search rooms and places'],
  ['Click a room', 'Reveal its name'],
  ['M', 'Show or hide minimap'],
  ['R', 'Back to start'],
  ['P', 'Performance stats'],
  ['H', 'This help'],
  ['Esc', 'Release the mouse'],
];

export function SpaceViewer({ manifest, baseUrl }: { manifest: SpaceManifest; baseUrl: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<Viewer | null>(null);

  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [mode, setMode] = useState<ViewerMode>('walk');
  const [locked, setLocked] = useState(false);
  const [flying, setFlying] = useState(false);
  const [started, setStarted] = useState(false);
  const [touch, setTouch] = useState(false);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [loadMs, setLoadMs] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [settings, setSettings] = useState<ViewerSettings>(DEFAULT_SETTINGS);
  const [toast, setToast] = useState('');
  const [route, setRoute] = useState<RouteState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pose, setPose] = useState<{ x: number; z: number } | null>(null);
  const pois = manifest.pois;

  // Rooms, named places and the visitor's own tags, as one searchable list.
  const [entries, setEntries] = useState<PlaceEntry[]>([]);
  const [distances, setDistances] = useState<Map<string, number | null>>(new Map());
  const [custom, setCustom] = useState<Poi[]>([]);
  const [tagAt, setTagAt] = useState<[number, number] | null | undefined>(undefined);
  const [here, setHere] = useState<Zone | null>(null);
  const [zoneCard, setZoneCard] = useState<{ zone: Zone; point: [number, number]; screen: [number, number] } | null>(null);
  const [zoneHover, setZoneHover] = useState<{ zone: Zone; screen: [number, number] } | null>(null);
  const [zoneFlash, setZoneFlash] = useState<Zone | null>(null);
  // The pipeline plans the tour over named places, or over the rooms when there are too few places.
  const canTour = manifest.tour.length >= 2;

  // Guided tour: the viewer walks visitors from place to place until they take over.
  const [tour, setTour] = useState<TourView | null>(null);
  const [highlightSearch, setHighlightSearch] = useState(false);
  const tourRef = useRef<{ order: string[]; i: number; timer: number } | null>(null);

  const flash = useCallback((msg: string, ms = 2200) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), ms);
  }, []);

  const updateSettings = useCallback((patch: Partial<ViewerSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      viewerRef.current?.applySettings(next);
      return next;
    });
  }, []);

  const goTourStop = () => {
    const t = tourRef.current;
    const v = viewerRef.current;
    if (!t || !v) return;
    for (let tries = 0; tries < t.order.length; tries++) {
      const id = t.order[t.i]!;
      const poi = v.findPlace(id);
      if (!poi) {
        t.i = (t.i + 1) % t.order.length;
        continue;
      }
      if (v.navigateTo(id, true)) {
        setTour({ status: 'moving', poi: poi.name, stop: t.i + 1, total: t.order.length });
        return;
      }
      t.i = (t.i + 1) % t.order.length;
    }
    stopTour('silent');
  };

  const startTour = () => {
    const v = viewerRef.current;
    if (!v || !canTour) return;
    v.requestUnlock();
    setSearchOpen(false);
    setSelectedId(null);
    setPanel(null);
    setStarted(true);
    setHighlightSearch(false);
    if (v.mode !== 'walk') v.setMode('walk');
    const pose = v.getPose() ?? { x: 0, z: 0 };
    // From the start point use the tour planned by the pipeline (the view already faces its first leg).
    const [sx, , sz] = manifest.spawn.position;
    const atStart = Math.hypot(pose.x - sx, pose.z - sz) < 1.5;
    // From elsewhere, replan the same stops nearest first from where the visitor stands.
    const stops = manifest.tour.map((id) => v.findPlace(id)).filter((p): p is Poi => !!p);
    tourRef.current = { order: atStart ? manifest.tour : tourOrder(stops, pose.x, pose.z), i: 0, timer: 0 };
    goTourStop();
  };

  const stopTour = (reason: 'takeover' | 'button' | 'silent') => {
    const t = tourRef.current;
    if (!t) return;
    window.clearTimeout(t.timer);
    tourRef.current = null;
    setTour(null);
    viewerRef.current?.stopRoute();
    if (reason !== 'silent') {
      flash('You are in control. Walk with W A S D, or search a place to get directions.', 5000);
      setHighlightSearch(true);
      window.setTimeout(() => setHighlightSearch(false), 7000);
    }
  };

  const nextStop = () => {
    const t = tourRef.current;
    if (!t) return;
    window.clearTimeout(t.timer);
    t.i = (t.i + 1) % t.order.length;
    goTourStop();
  };

  const rebuildEntries = () => {
    const v = viewerRef.current;
    if (!v) return;
    const zoneName = (p: Poi) => v.zoneAt(p.position[0], p.position[1])?.name;
    setEntries([
      ...v.zones.map((z): PlaceEntry => ({ kind: 'room', poi: { id: z.id, name: z.name, category: z.category, description: `${Math.round(z.area)} m²`, position: z.position } })),
      ...v.pois.map((p): PlaceEntry => ({ kind: p.id.startsWith(CUSTOM_PREFIX) ? 'yours' : 'place', poi: p, zone: zoneName(p) })),
    ]);
  };

  const openSearch = () => {
    stopTour('silent');
    viewerRef.current?.requestUnlock();
    setDistances(viewerRef.current?.walkingDistances() ?? new Map());
    setSearchOpen(true);
    setStarted(true);
    setHighlightSearch(false);
    setZoneCard(null);
  };

  // Engine listeners are registered once; effect events always see the latest state.
  const onOpenSearch = useEffectEvent(() => openSearch());
  const onReady = useEffectEvent(() => {
    const v = viewerRef.current;
    if (!v) return;
    const saved = loadCustomPlaces(manifest.id);
    for (const p of saved) v.addPlace(p);
    setCustom(saved);
    rebuildEntries();
  });
  const onStartTour = useEffectEvent(() => startTour());
  const onStopTour = useEffectEvent((reason: 'takeover' | 'silent') => stopTour(reason));
  const onNextTourStop = useEffectEvent(() => goTourStop());

  // Create the engine once per space. It is imported lazily so three.js stays out of the landing page bundle.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let viewer: Viewer | null = null;
    let cancelled = false;
    const initialSettings = loadSettings();
    setSettings(initialSettings);
    setTouch(window.matchMedia('(pointer: coarse)').matches);

    import('@/viewer/Viewer').then(({ Viewer }) => {
      if (cancelled) return;
      const params = new URLSearchParams(window.location.search);
      viewer = new Viewer(stage, manifest, {
        baseUrl,
        initialPose: parsePoseHash(window.location.hash),
        initialMode: params.get('view') === 'overview' ? 'overview' : 'walk',
        settings: initialSettings,
      });
      viewerRef.current = viewer;
      if (params.has('debug')) Object.assign(window, { __viewer: viewer });
      const ev = viewer.events;
      ev.on('progress', setProgress);
      ev.on('ready', ({ loadMs }) => {
        setLoadMs(loadMs);
        setPhase('ready');
        onReady();
        // A shared link to a specific spot should open there, not start touring.
        const wantsTour = !parsePoseHash(window.location.hash) && params.get('view') !== 'overview' && params.get('tour') !== '0';
        if (wantsTour && manifest.tour.length >= 2) window.setTimeout(() => onStartTour(), 900);
      });
      ev.on('error', (e) => {
        setError(e.message);
        setPhase('error');
      });
      ev.on('mode', (m) => {
        setMode(m);
        setZoneCard(null);
        setZoneHover(null);
        if (m === 'overview') onStopTour('silent');
      });
      ev.on('zone', setHere);
      ev.on('zoneHover', setZoneHover);
      ev.on('zoneClick', ({ zone, point, screen, interactive }) => {
        if (!interactive) {
          // Mouse captured: just flash the room name at the crosshair.
          setZoneFlash(zone);
          window.setTimeout(() => setZoneFlash((z) => (z === zone ? null : z)), 1800);
          return;
        }
        setZoneHover(null);
        setSearchOpen(false);
        setZoneCard({ zone, point, screen });
      });
      ev.on('lock', (l) => {
        setLocked(l);
        if (l) setPanel(null);
      });
      ev.on('flying', setFlying);
      ev.on('stats', setStats);
      ev.on('route', (r) => {
        setRoute(r);
        // Any key or mouse movement switches the autopilot off: that is the visitor taking over.
        if (tourRef.current && r && !r.autopilot) onStopTour('takeover');
      });
      ev.on('arrived', (poi) => {
        const t = tourRef.current;
        if (!t) return flash(`You have arrived at ${poi.name}`);
        setTour({ status: 'arrived', poi: poi.name, stop: t.i + 1, total: t.order.length });
        // Use the pause to turn toward the next stop, so no leg starts with a spin.
        viewer?.faceToward(t.order[(t.i + 1) % t.order.length]!);
        t.timer = window.setTimeout(() => {
          if (tourRef.current !== t) return;
          t.i = (t.i + 1) % t.order.length;
          onNextTourStop();
        }, 2600);
      });
      ev.on('poiSelect', (poi) => {
        onOpenSearch();
        setSelectedId(poi.id);
      });
      ev.on('action', (code) => {
        if (tourRef.current && !['Slash', 'KeyH', 'KeyM', 'KeyP'].includes(code)) onStopTour('takeover');
        if (code === 'Slash') onOpenSearch();
        else if (code === 'KeyH') setPanel((p) => (p === 'help' ? null : 'help'));
        else if (code === 'KeyM') setSettings((s) => toggle(s, 'showMinimap', viewer));
        else if (code === 'KeyP') setSettings((s) => toggle(s, 'showStats', viewer));
      });
      void viewer.load();
    });

    return () => {
      cancelled = true;
      viewer?.dispose();
      viewerRef.current = null;
    };
  }, [manifest, baseUrl, flash]);

  // Live position readout in the info panel, handy for placing POIs in space.json.
  useEffect(() => {
    if (panel !== 'info') return;
    const id = window.setInterval(() => {
      const p = viewerRef.current?.getPose();
      if (p) setPose({ x: p.x, z: p.z });
    }, 300);
    return () => window.clearInterval(id);
  }, [panel]);

  const guide = (poi: Poi, autopilot: boolean) => {
    stopTour('silent');
    viewerRef.current?.selectZone(poi.id.startsWith('zone-') ? poi.id : null);
    const ok = viewerRef.current?.navigateTo(poi.id, autopilot);
    if (!ok) flash(`No walkable route to ${poi.name} from here`);
    else {
      setSearchOpen(false);
      setSelectedId(null);
      setZoneCard(null);
      setStarted(true);
    }
  };

  const fly = (poi: Poi) => {
    stopTour('silent');
    viewerRef.current?.jumpTo(poi.id);
    setSearchOpen(false);
    setSelectedId(null);
    setStarted(true);
  };

  const saveTag = (name: string, category: string) => {
    const v = viewerRef.current;
    const at = tagAt ?? (v?.getPose() ? ([v.getPose()!.x, v.getPose()!.z] as [number, number]) : null);
    if (!v || !at) return;
    const place = makeCustomPlace(name, category, at);
    v.addPlace(place);
    const next = [place, ...custom];
    setCustom(next);
    saveCustomPlaces(manifest.id, next);
    rebuildEntries();
    setDistances(v.walkingDistances());
    setTagAt(undefined);
    setSelectedId(place.id);
    flash(`Tagged "${place.name}". It now shows in search and in 3D.`);
  };

  const deleteTag = (id: string) => {
    viewerRef.current?.removePlace(id);
    const next = custom.filter((p) => p.id !== id);
    setCustom(next);
    saveCustomPlaces(manifest.id, next);
    rebuildEntries();
    setSelectedId(null);
  };

  const exportTags = async () => {
    try {
      await navigator.clipboard.writeText(exportForSpaceJson(custom));
      flash('Copied. Paste into "pois" in space.json and rerun the pipeline to publish.', 4500);
    } catch {
      flash('Could not copy to the clipboard');
    }
  };


  useEffect(() => () => window.clearTimeout(tourRef.current?.timer), []);


  // The minimap canvas mounts and unmounts with its toggle; keep the engine pointed at the live one.
  useEffect(() => {
    if (phase === 'ready') viewerRef.current?.attachMinimap(settings.showMinimap ? minimapRef.current : null);
  }, [phase, settings.showMinimap, mode]);

  useEffect(() => {
    viewerRef.current?.setKeyboardEnabled(panel !== 'settings');
  }, [panel]);

  const start = () => {
    setStarted(true);
    viewerRef.current?.requestLock();
  };

  const copyLink = async () => {
    const pose = viewerRef.current?.getPose();
    if (!pose) return;
    const url = `${window.location.origin}${window.location.pathname}${formatPoseHash(pose)}`;
    window.history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url);
      flash('Link to this spot copied');
    } catch {
      flash('Copy the address bar to share this spot');
    }
  };

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  };

  // Spaces with places start a guided tour instead of the click to start card.
  const showStart = phase === 'ready' && !started && mode === 'walk' && !searchOpen && !canTour;
  const showHint = phase === 'ready' && started && !locked && mode === 'walk' && !touch && !panel && !route && !searchOpen && !tour;
  const totalMs = manifest.timings.reduce((a, t) => a + t.ms, 0);

  return (
    <div ref={rootRef} className={styles.root}>
      <div ref={stageRef} className={styles.stage} />

      {locked ? <div className={styles.crosshair} aria-hidden="true" /> : null}

      <header className={styles.topbar}>
        <div className={styles.titleCard}>
          <Link href="/" className={styles.iconBtn} aria-label="Back to all spaces">
            <IconBack />
          </Link>
          <div>
            <p className={styles.eyebrow}>
              {here ? (
                <>
                  You are in <b className={styles.here}>{here.name}</b>
                </>
              ) : (
                manifest.location || 'Namma Space'
              )}
            </p>
            <h1 className={styles.title}>{manifest.name}</h1>
          </div>
        </div>

        {phase === 'ready' ? (
          <div className={styles.toolbar} role="toolbar" aria-label="Viewer controls">
            <div className={styles.segment} role="group" aria-label="View mode">
              <button
                className={mode === 'walk' ? styles.segOn : ''}
                onClick={() => viewerRef.current?.setMode('walk')}
                aria-pressed={mode === 'walk'}
              >
                <IconWalk />
                <span>Walk</span>
              </button>
              <button
                className={mode === 'overview' ? styles.segOn : ''}
                onClick={() => {
                  setStarted(true);
                  viewerRef.current?.setMode('overview');
                }}
                aria-pressed={mode === 'overview'}
              >
                <IconCube />
                <span>Overview</span>
              </button>
            </div>
            <button className={styles.iconBtn} onClick={() => viewerRef.current?.resetToSpawn()} title="Back to start (R)" aria-label="Back to start">
              <IconHome />
            </button>
            <button className={styles.iconBtn} onClick={copyLink} title="Copy link to this spot" aria-label="Copy link to this spot">
              <IconLink />
            </button>
            <button
              className={`${styles.iconBtn} ${settings.showMinimap ? styles.iconOn : ''}`}
              onClick={() => updateSettings({ showMinimap: !settings.showMinimap })}
              title="Minimap (M)"
              aria-label="Toggle minimap"
              aria-pressed={settings.showMinimap}
            >
              <IconMap />
            </button>
            <button className={styles.iconBtn} onClick={() => setPanel(panel === 'info' ? null : 'info')} title="About this scan" aria-label="About this scan">
              <IconInfo />
            </button>
            <button className={styles.iconBtn} onClick={() => setPanel(panel === 'settings' ? null : 'settings')} title="Settings" aria-label="Settings">
              <IconSettings />
            </button>
            <button className={styles.iconBtn} onClick={() => setPanel(panel === 'help' ? null : 'help')} title="Controls (H)" aria-label="Controls">
              <IconHelp />
            </button>
            <button className={styles.iconBtn} onClick={fullscreen} title="Fullscreen" aria-label="Fullscreen">
              <IconExpand />
            </button>
          </div>
        ) : null}
      </header>

      {phase === 'ready' && entries.length > 0 ? (
        <div className={styles.search}>
          <PlaceSearch
            entries={entries}
            distances={distances}
            open={searchOpen}
            highlight={highlightSearch}
            canTour={canTour}
            touring={!!tour}
            selectedId={selectedId}
            tagging={tagAt !== undefined}
            onOpen={openSearch}
            onClose={() => {
              setSearchOpen(false);
              setTagAt(undefined);
            }}
            onSelect={setSelectedId}
            onRoute={guide}
            onFly={fly}
            onStartTour={startTour}
            onStartTag={() => setTagAt(null)}
            onCancelTag={() => setTagAt(undefined)}
            onSaveTag={saveTag}
            onDelete={deleteTag}
            onExport={exportTags}
          />
        </div>
      ) : null}

      {zoneCard ? (
        <ZoneCard
          zone={zoneCard.zone}
          screen={zoneCard.screen}
          overview={mode === 'overview'}
          placesInside={entries
            .filter((e) => e.kind !== 'room' && e.zone === zoneCard.zone.name)
            .map((e) => e.poi.name)}
          onRoute={(autopilot) => {
            const z = zoneCard.zone;
            guide({ id: z.id, name: z.name, category: z.category, description: '', position: z.position }, autopilot);
          }}
          onWalkIn={() => {
            viewerRef.current?.goTo(zoneCard.point[0], zoneCard.point[1]);
            setZoneCard(null);
          }}
          onTag={() => {
            setTagAt(zoneCard.point);
            setZoneCard(null);
            openSearch();
          }}
          onClose={() => {
            setZoneCard(null);
            viewerRef.current?.selectZone(null);
          }}
        />
      ) : null}

      {zoneHover && !zoneCard ? (
        <div className={styles.zoneTip} style={{ left: zoneHover.screen[0] + 14, top: zoneHover.screen[1] + 14 }}>
          {zoneHover.zone.name}
          <small>Click for details</small>
        </div>
      ) : null}

      {zoneFlash ? (
        <div className={styles.zoneFlash} role="status">
          <small>{zoneFlash.category}</small>
          {zoneFlash.name}
        </div>
      ) : null}

      {route ? (
        <div className={styles.route} role="status" aria-live="polite">
          <div className={styles.turn}>
            <TurnArrow turn={route.turn} />
          </div>
          <div className={styles.routeText}>
            <strong>{instruction(route)}</strong>
            <span>
              To {route.poi.name} · {Math.max(1, Math.round(route.distance))} m · about {Math.max(1, Math.round(route.distance / 1.4))} s
            </span>
          </div>
          {tour ? null : (
            <>
              <button
                className={`btn ${route.autopilot ? 'btn-primary' : 'btn-ghost'} ${styles.autoBtn}`}
                onClick={() => viewerRef.current?.setAutopilot(!route.autopilot)}
                aria-pressed={route.autopilot}
              >
                {route.autopilot ? 'Walking you there' : 'Walk me there'}
              </button>
              <button className={styles.iconBtn} onClick={() => viewerRef.current?.stopRoute()} aria-label="End route">
                <IconClose />
              </button>
            </>
          )}
        </div>
      ) : null}

      {phase === 'loading' ? (
        <div className={styles.center}>
          <div className={styles.loadCard}>
            <p className={styles.eyebrow}>Loading scan</p>
            <p className={styles.loadTitle}>{manifest.name}</p>
            <div className={styles.bar}>
              <div style={{ transform: `scaleX(${progress})` }} />
            </div>
            <p className={styles.loadMeta}>
              {formatBytes(manifest.stats.outputBytes * progress)} of {formatBytes(manifest.stats.outputBytes)} ·{' '}
              {formatCount(manifest.stats.triangles)} triangles
            </p>
          </div>
        </div>
      ) : null}

      {phase === 'error' ? (
        <div className={styles.center}>
          <div className={styles.loadCard} role="alert">
            <p className={styles.eyebrow}>Could not open this space</p>
            <p className={styles.loadTitle}>Something went wrong</p>
            <p className={styles.loadMeta}>{error}</p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        </div>
      ) : null}

      {showStart ? (
        <button className={styles.center} onClick={start} aria-label="Start exploring">
          <div className={styles.startCard}>
            <p className={styles.eyebrow}>Ready · loaded in {(loadMs / 1000).toFixed(1)} s</p>
            <p className={styles.startTitle}>{touch ? 'Tap to start exploring' : 'Click to start exploring'}</p>
            {touch ? (
              <p className={styles.loadMeta}>Drag on the left to move, drag on the right to look around.</p>
            ) : (
              <div className={styles.keys}>
                <KeyRow keys="W A S D" label="Move" />
                <KeyRow keys="Mouse" label="Look" />
                <KeyRow keys="Shift" label="Run" />
                <KeyRow keys="Tab" label="Overview" />
              </div>
            )}
          </div>
        </button>
      ) : null}

      {showHint ? <div className={styles.hint}>Click to look around and see room names · Tab for overview · / to search</div> : null}
      {mode === 'overview' && phase === 'ready' ? (
        <div className={styles.hint}>Click a room to see its name · Drag to orbit · Scroll to zoom</div>
      ) : null}
      {flying && mode === 'walk' ? <div className={styles.badge}>Fly mode · Space up · C down · F to land</div> : null}
      {tour ? (
        <div className={styles.tourBar} role="status" aria-live="polite">
          <span className={styles.liveDot} aria-hidden="true" />
          <div className={styles.tourText}>
            <span className={styles.eyebrow}>
              Guided tour · stop {tour.stop} of {tour.total}
            </span>
            <strong>{tour.status === 'moving' ? `Walking to ${tour.poi}` : `Arrived at ${tour.poi}`}</strong>
            <small>{touch ? 'Drag on the screen to take over' : 'Press any key or drag the view to take over'}</small>
          </div>
          <button className="btn btn-ghost" onClick={nextStop}>
            Next stop
          </button>
          <button className="btn btn-primary" onClick={() => stopTour('button')}>
            Stop tour
          </button>
        </div>
      ) : null}

      {toast ? <div className={styles.toast} role="status">{toast}</div> : null}

      {phase === 'ready' && settings.showMinimap && mode === 'walk' ? (
        <div className={styles.minimap}>
          <canvas ref={minimapRef} aria-label="Minimap. Click to move there." />
          <span className={styles.minimapLabel}>N ↑</span>
          {here ? <span className={styles.minimapHere}>{here.name}</span> : null}
        </div>
      ) : null}

      {phase === 'ready' && settings.showStats && stats ? (
        <div className={styles.stats} aria-live="off">
          <span>{stats.fps.toFixed(0)} fps</span>
          <span>{stats.frameMs.toFixed(1)} ms</span>
          <span>{stats.drawCalls} calls</span>
          <span>{formatCount(stats.triangles)} tris</span>
          <span>{stats.pixelRatio.toFixed(2)}x res</span>
        </div>
      ) : null}

      {panel ? (
        <aside className={styles.panel} aria-label={panel}>
          <button className={styles.panelClose} onClick={() => setPanel(null)} aria-label="Close panel">
            <IconClose />
          </button>
          {panel === 'help' ? (
            <>
              <p className={styles.eyebrow}>Controls</p>
              <h2 className={styles.panelTitle}>Getting around</h2>
              <dl className={styles.controls}>
                {CONTROLS.map(([k, v]) => (
                  <div key={k}>
                    <dt>
                      <kbd>{k}</kbd>
                    </dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className={styles.panelNote}>
                On a phone, drag the left side of the screen to walk and the right side to look. In overview, click
                any spot on the floor to drop in there. Click the minimap to jump around.
              </p>
            </>
          ) : null}

          {panel === 'settings' ? (
            <>
              <p className={styles.eyebrow}>Settings</p>
              <h2 className={styles.panelTitle}>Viewer</h2>
              <label className={styles.field}>
                <span>Mouse sensitivity</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.1}
                  value={settings.sensitivity}
                  onChange={(e) => updateSettings({ sensitivity: Number(e.target.value) })}
                />
                <output>{settings.sensitivity.toFixed(1)}x</output>
              </label>
              <label className={styles.field}>
                <span>Field of view</span>
                <input
                  type="range"
                  min={55}
                  max={95}
                  step={1}
                  value={settings.fov}
                  onChange={(e) => updateSettings({ fov: Number(e.target.value) })}
                />
                <output>{settings.fov}°</output>
              </label>
              <Toggle label="Invert vertical look" checked={settings.invertY} onChange={(v) => updateSettings({ invertY: v })} />
              <Toggle label="Head bob while walking" checked={settings.headBob} onChange={(v) => updateSettings({ headBob: v })} />
              <Toggle label="Performance stats" checked={settings.showStats} onChange={(v) => updateSettings({ showStats: v })} />
              <Toggle label="Minimap" checked={settings.showMinimap} onChange={(v) => updateSettings({ showMinimap: v })} />
            </>
          ) : null}

          {panel === 'info' ? (
            <>
              <p className={styles.eyebrow}>About this scan</p>
              <h2 className={styles.panelTitle}>{manifest.name}</h2>
              {manifest.description ? <p className={styles.panelNote}>{manifest.description}</p> : null}
              <dl className={styles.facts}>
                {manifest.credit ? <Fact k="Model" v={manifest.credit} /> : null}
                <Fact k="Captured with" v={[manifest.capture.device, manifest.capture.app].filter(Boolean).join(', ') || 'Not recorded'} />
                {manifest.capture.capturedAt ? <Fact k="Captured on" v={manifest.capture.capturedAt} /> : null}
                <Fact k="Scan parts" v={String(manifest.stats.parts)} />
                <Fact k="Triangles" v={manifest.stats.triangles.toLocaleString('en-IN')} />
                <Fact k="Textures" v={String(manifest.stats.textures)} />
                <Fact k="Size" v={`${formatBytes(manifest.stats.inputBytes)} raw, ${formatBytes(manifest.stats.outputBytes)} delivered`} />
                <Fact k="Footprint" v={`${manifest.floor.footprintArea} m²`} />
                <Fact k="Free walkable floor" v={`${manifest.floor.walkableArea} m²`} />
                <Fact k="Ceiling height" v={manifest.floor.ceilingHeight ? `${manifest.floor.ceilingHeight} m` : 'Not captured'} />
                <Fact k="Auto alignment" v={`${manifest.alignment.rotationDeg}° about vertical`} />
                <Fact k="Places" v={String(pois.length)} />
                {pose ? <Fact k="Your position (x, z)" v={`${pose.x.toFixed(2)}, ${pose.z.toFixed(2)}`} /> : null}
                <Fact k="Pipeline" v={`v${manifest.pipelineVersion}, ${(totalMs / 1000).toFixed(1)} s`} />
              </dl>
              {manifest.signReading ? (
                <>
                  <p className={styles.eyebrow}>What Claude read</p>
                  <p className={styles.panelNote} style={{ marginTop: 6 }}>
                    The pipeline photographed each room from inside the scan and asked {manifest.signReading.model} to read signs
                    and name the rooms. Only medium or high confidence readings rename a room.
                  </p>
                  <ul className={styles.readings}>
                    {manifest.signReading.rooms.map((r) => (
                      <li key={r.zoneId}>
                        <strong>{r.name || r.kind || 'Unnamed'}</strong>
                        <span className={styles[`conf_${r.confidence}`]}>{r.confidence}{r.applied ? ', applied' : ''}</span>
                        <p>{r.evidence}</p>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.views}>
                    {manifest.signReading.views.map((v) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={v.file} src={baseUrl + v.file} alt={v.caption} title={v.caption} loading="lazy" />
                    ))}
                  </div>
                </>
              ) : null}
              <p className={styles.eyebrow}>Top down view</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.photoPlan} src={baseUrl + manifest.assets.plan} alt="Top down view of the scan with the ceiling removed" />
              <p className={styles.eyebrow}>Walkability map</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.plan} src={baseUrl + manifest.assets.floorplan} alt="Walkability grid: white is walkable, darker is taller obstacles" />
            </>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}

type TourView = { status: 'moving' | 'arrived'; poi: string; stop: number; total: number };

function instruction(r: RouteState): string {
  const m = Math.max(1, Math.round(r.turnDistance));
  switch (r.turn) {
    case 'arrive':
      return m <= 1 ? `${r.poi.name} is right here` : `${r.poi.name} is ${m} m ahead`;
    case 'straight':
      return `Go straight for ${m} m`;
    case 'around':
      return 'Turn around';
    default: {
      const dir = r.turn === 'left' ? 'left' : 'right';
      return r.turnDistance > 1 ? `In ${m} m, turn ${dir}` : `Turn ${dir}`;
    }
  }
}

function toggle(s: ViewerSettings, key: 'showMinimap' | 'showStats', viewer: Viewer | null): ViewerSettings {
  const next = { ...s, [key]: !s[key] };
  saveSettings(next);
  viewer?.applySettings(next);
  return next;
}

function KeyRow({ keys, label }: { keys: string; label: string }) {
  return (
    <div>
      <kbd>{keys}</kbd>
      <span>{label}</span>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.toggle}>
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
