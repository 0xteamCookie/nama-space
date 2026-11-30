'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Poi } from '@namma/core';
import { searchPlaces } from '@/lib/search';
import { TAG_CATEGORIES } from '@/lib/customPlaces';
import { IconClose, IconPin, IconPlay, IconRoom, IconSearch, IconStar, IconTag, IconTrash } from './icons';
import styles from './SpaceViewer.module.css';

export interface PlaceEntry {
  /** What a route or jump targets. Rooms are represented by their most open point. */
  poi: Poi;
  kind: 'room' | 'place' | 'yours';
  /** Room the place is in, shown under its name and searchable. */
  zone?: string;
}

interface Props {
  entries: PlaceEntry[];
  distances: Map<string, number | null>;
  open: boolean;
  highlight: boolean;
  canTour: boolean;
  touring: boolean;
  selectedId: string | null;
  /** When set, the tag form is open, placing the new place at this point or at the walker. */
  tagging: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSelect: (id: string | null) => void;
  onRoute: (poi: Poi, autopilot: boolean) => void;
  onFly: (poi: Poi) => void;
  onStartTour: () => void;
  onStartTag: () => void;
  onCancelTag: () => void;
  onSaveTag: (name: string, category: string) => void;
  onDelete: (id: string) => void;
  onExport: () => void;
}

/**
 * "Where to?": one search over rooms, named places and places the visitor tagged. Results forgive typos,
 * show how far each is to walk, and work from the keyboard (arrows to choose, Enter for a route).
 */
export function PlaceSearch(p: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (p.open && !p.tagging) inputRef.current?.focus();
  }, [p.open, p.tagging]);

  const results = useMemo(() => {
    const dist = (e: PlaceEntry) => p.distances.get(e.poi.id) ?? Infinity;
    if (!query.trim()) {
      // No query: rooms first (the big picture), then places nearest first, then your own tags.
      const rank = { room: 0, place: 1, yours: 2 } as const;
      return [...p.entries].sort((a, b) => rank[a.kind] - rank[b.kind] || dist(a) - dist(b));
    }
    const hits = searchPlaces(
      p.entries.map((e) => ({ id: e.poi.id, name: e.poi.name, category: e.poi.category, zone: e.zone, entry: e })),
      query,
    );
    return hits.map((h) => h.item.entry);
  }, [p.entries, p.distances, query]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const counts = useMemo(() => {
    const rooms = p.entries.filter((e) => e.kind === 'room').length;
    return { rooms, places: p.entries.length - rooms };
  }, [p.entries]);
  const yours = p.entries.filter((e) => e.kind === 'yours');

  if (!p.open) {
    return (
      <>
        <button className={`${styles.searchButton} ${p.highlight ? styles.searchPulse : ''}`} onClick={p.onOpen}>
          <span className={styles.searchIcon}>
            <IconSearch />
          </span>
          <span className={styles.searchLabel}>
            <strong>Where to?</strong>
            <small>
              Search {counts.rooms ? `${counts.rooms} rooms and ` : ''}
              {counts.places} places, get directions
            </small>
          </span>
          <kbd>/</kbd>
        </button>
        {p.canTour && !p.touring ? (
          <button className={styles.tourChip} onClick={p.onStartTour}>
            <IconPlay />
            Guided tour
          </button>
        ) : null}
      </>
    );
  }

  if (p.tagging) return <TagForm onCancel={p.onCancelTag} onSave={p.onSaveTag} />;

  return (
    <div className={styles.searchCard}>
      <div className={styles.searchRow}>
        <IconSearch />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            p.onSelect(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') p.onClose();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(results.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && results[active]) p.onRoute(results[active].poi, false);
          }}
          placeholder="Search rooms and places"
          aria-label="Search rooms and places"
          role="combobox"
          aria-expanded="true"
          aria-controls="place-results"
          aria-activedescendant={results[active] ? `place-${results[active].poi.id}` : undefined}
        />
        <button className={styles.iconBtn} onClick={p.onClose} aria-label="Close search">
          <IconClose />
        </button>
      </div>
      <ul className={styles.results} id="place-results" role="listbox" ref={listRef}>
        {results.map((e, i) => {
          const d = p.distances.get(e.poi.id);
          const isOpen = p.selectedId === e.poi.id;
          return (
            <li key={e.poi.id} id={`place-${e.poi.id}`} role="option" aria-selected={i === active} data-index={i}>
              <button
                className={`${isOpen || i === active ? styles.resultOn : ''}`}
                onClick={() => p.onSelect(isOpen ? null : e.poi.id)}
                onMouseEnter={() => setActive(i)}
              >
                <span className={e.kind === 'room' ? styles.kindRoom : e.kind === 'yours' ? styles.kindYours : styles.kindPlace}>
                  {e.kind === 'room' ? <IconRoom /> : e.kind === 'yours' ? <IconStar /> : <IconPin />}
                </span>
                <span className={styles.resultText}>
                  <strong>{e.poi.name}</strong>
                  <small>
                    {e.kind === 'yours' ? 'Your place' : e.poi.category}
                    {e.zone && e.kind !== 'room' ? ` · in ${e.zone}` : ''}
                    {e.kind === 'room' && e.poi.description ? ` · ${e.poi.description}` : ''}
                  </small>
                </span>
                <span className={styles.resultDist}>{d === undefined ? '' : d === null ? 'no route' : d < 1 ? 'here' : `${Math.round(d)} m`}</span>
              </button>
              {isOpen ? (
                <div className={styles.resultActions}>
                  <button className="btn btn-primary" onClick={() => p.onRoute(e.poi, false)}>
                    Show route
                  </button>
                  <button className="btn btn-ghost" onClick={() => p.onRoute(e.poi, true)}>
                    Walk me there
                  </button>
                  <button className={styles.linkBtn} onClick={() => p.onFly(e.poi)}>
                    Fly there
                  </button>
                  {e.kind === 'yours' ? (
                    <button className={styles.linkBtn} onClick={() => p.onDelete(e.poi.id)} aria-label={`Delete ${e.poi.name}`}>
                      <IconTrash /> Delete
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
        {results.length === 0 ? <li className={styles.noResults}>Nothing matches “{query}”. Try a room name.</li> : null}
      </ul>
      <div className={styles.searchFoot}>
        <button className={styles.linkBtn} onClick={p.onStartTag}>
          <IconTag /> Tag a place here
        </button>
        {yours.length ? (
          <button className={styles.linkBtn} onClick={p.onExport}>
            Export {yours.length} tag{yours.length > 1 ? 's' : ''}
          </button>
        ) : (
          <span className={styles.footHint}>↑ ↓ to choose · Enter for route</span>
        )}
      </div>
    </div>
  );
}

function TagForm({ onCancel, onSave }: { onCancel: () => void; onSave: (name: string, category: string) => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState(TAG_CATEGORIES[0]!);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <form
      className={`${styles.searchCard} ${styles.tagForm}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name, category);
      }}
    >
      <p className={styles.eyebrow}>Tag a place</p>
      <p className={styles.tagHint}>It is placed where you are standing, or where you clicked. Anyone using this browser can then search for it and get a route.</p>
      <label className={styles.tagField}>
        <span>Name</span>
        <input ref={ref} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Printer, Lab 3 door" maxLength={60} required />
      </label>
      <label className={styles.tagField}>
        <span>Type</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {TAG_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <div className={styles.tagActions}>
        <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
          Save place
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
