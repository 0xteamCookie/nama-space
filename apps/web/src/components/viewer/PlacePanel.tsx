'use client';

import type { Poi, Zone } from '@namma/core';
import { EntryIcon, subtitle, type PlaceEntry } from './AskBar';
import { IconClose, IconEye, IconRoute, IconTag, IconTrash } from './icons';
import styles from './Guide.module.css';

interface Props {
  entry: PlaceEntry;
  /** The room itself when the entry is a room, or the room the place is in. */
  zone: Zone | null;
  photoUrl: string | null;
  distance: number | null | undefined;
  inside: PlaceEntry[];
  overview: boolean;
  onRoute: (poi: Poi, autopilot: boolean) => void;
  onFly: (poi: Poi) => void;
  onTag: () => void;
  onDelete: (id: string) => void;
  onPick: (entry: PlaceEntry) => void;
  onClose: () => void;
}

/**
 * Everything about one room or place in a side panel: a photo rendered from the scan, what Claude made
 * of it, how far it is to walk, what is inside, and ways to get there.
 */
export function PlacePanel({ entry, zone, photoUrl, distance, inside, overview, onRoute, onFly, onTag, onDelete, onPick, onClose }: Props) {
  const isRoom = entry.kind === 'room';
  const spotted = entry.poi.source === 'claude';
  const description = isRoom ? zone?.description : spotted ? '' : entry.poi.description;
  const walk = distance === undefined ? null : distance === null ? 'No walkable route from here' : distance < 1 ? 'You are here' : `${Math.round(distance)} m walk · about ${Math.max(1, Math.round(distance / 1.4))} s`;

  return (
    <aside className={styles.panel} aria-label={`${entry.poi.name} details`}>
      {photoUrl ? (
        <div className={styles.photo}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt={`View inside ${zone?.name ?? entry.poi.name}, rendered from the scan`} />
          <span className={styles.photoTag}>Rendered from the scan</span>
        </div>
      ) : null}
      <button className={styles.panelClose} onClick={onClose} aria-label="Close">
        <IconClose />
      </button>

      <div className={styles.panelBody}>
        <div className={styles.panelHead}>
          <EntryIcon entry={entry} />
          <div>
            <p className={styles.kicker}>{isRoom ? entry.poi.category : subtitle(entry)}</p>
            <h2 className={styles.panelName}>{entry.poi.name}</h2>
          </div>
        </div>

        {walk ? <p className={styles.walk}>{walk}</p> : null}

        {description ? (
          <div className={styles.said}>
            <p>{description}</p>
            {isRoom && zone?.description ? (
              <span>
                <IconEye /> Described by Claude from photos of the scan
              </span>
            ) : null}
          </div>
        ) : null}

        {spotted ? (
          <div className={styles.said}>
            <p>
              Claude spotted this {zone ? `in ${zone.name}` : 'in the scan'} and placed it from the photo’s depth, so you can search for it and
              get a route.
            </p>
            <span>
              <IconEye /> Spotted by Claude
            </span>
          </div>
        ) : null}

        <div className={styles.actions}>
          {overview && isRoom ? (
            <button className="btn btn-primary" onClick={() => onFly(entry.poi)}>
              Walk in here
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => onRoute(entry.poi, false)} disabled={distance === null}>
              <IconRoute /> Show route
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => onRoute(entry.poi, true)} disabled={distance === null}>
            Walk me there
          </button>
        </div>
        <div className={styles.minorActions}>
          {overview && isRoom ? null : <button onClick={() => onFly(entry.poi)}>Jump there</button>}
          <button onClick={onTag}>
            <IconTag /> Tag a place here
          </button>
          {entry.kind === 'yours' ? (
            <button onClick={() => onDelete(entry.poi.id)}>
              <IconTrash /> Delete
            </button>
          ) : null}
        </div>

        {isRoom && inside.length ? (
          <>
            <p className={styles.dropLabel}>Inside {entry.poi.name}</p>
            <ul className={styles.rows}>
              {inside.map((e) => (
                <li key={e.poi.id}>
                  <button className={styles.row} onClick={() => onPick(e)}>
                    <EntryIcon entry={e} />
                    <span className={styles.rowText}>
                      <strong>{e.poi.name}</strong>
                      <small>{e.poi.source === 'claude' ? `${e.poi.category} · spotted by Claude` : e.poi.category}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </aside>
  );
}
