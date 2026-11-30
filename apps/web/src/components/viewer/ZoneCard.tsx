'use client';

import type { Zone } from '@namma/core';
import { IconClose, IconRoom, IconTag } from './icons';
import styles from './SpaceViewer.module.css';

interface Props {
  zone: Zone;
  /** Where on screen the room was clicked; the card opens next to it. */
  screen: [number, number];
  placesInside: string[];
  overview: boolean;
  onRoute: (autopilot: boolean) => void;
  onWalkIn: () => void;
  onTag: () => void;
  onClose: () => void;
}

/** Shown when a visitor clicks a room: its name, size and what is in it, with ways to get there. */
export function ZoneCard({ zone, screen, placesInside, overview, onRoute, onWalkIn, onTag, onClose }: Props) {
  const width = 280;
  const left = Math.min(Math.max(12, screen[0] + 14), (typeof window === 'undefined' ? 1200 : window.innerWidth) - width - 12);
  const top = Math.min(Math.max(80, screen[1] - 20), (typeof window === 'undefined' ? 800 : window.innerHeight) - 260);
  return (
    <div className={styles.zoneCard} style={{ left, top, width }} role="dialog" aria-label={`${zone.name} details`}>
      <button className={styles.panelClose} onClick={onClose} aria-label="Close">
        <IconClose />
      </button>
      <div className={styles.zoneHead}>
        <span className={styles.kindRoom}>
          <IconRoom />
        </span>
        <div>
          <p className={styles.eyebrow}>{zone.category}</p>
          <p className={styles.zoneName}>{zone.name}</p>
        </div>
      </div>
      <p className={styles.zoneMeta}>
        {Math.round(zone.area)} m² of floor
        {placesInside.length ? ` · ${placesInside.length} place${placesInside.length > 1 ? 's' : ''}: ${placesInside.slice(0, 3).join(', ')}${placesInside.length > 3 ? '…' : ''}` : ''}
      </p>
      <div className={styles.zoneActions}>
        {overview ? (
          <button className="btn btn-primary" onClick={onWalkIn}>
            Walk in here
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => onRoute(false)}>
            Show route
          </button>
        )}
        <button className="btn btn-ghost" onClick={() => onRoute(true)}>
          Walk me there
        </button>
        <button className={styles.linkBtn} onClick={onTag}>
          <IconTag /> Tag a place here
        </button>
      </div>
    </div>
  );
}
