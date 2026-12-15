'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Poi } from '@namma/core';
import { searchPlaces } from '@/lib/search';
import { looksLikeQuestion, suggestQuestions } from '@/lib/ask';
import { CUSTOM_PREFIX } from '@/lib/customPlaces';
import { IconAsk, IconClose, IconEye, IconPin, IconRoom, IconSearch, IconStar } from './icons';
import styles from './Guide.module.css';

export interface PlaceEntry {
  /** What a route or jump targets. Rooms are represented by their most open point. */
  poi: Poi;
  kind: 'room' | 'place' | 'yours';
  /** Room the place is in, shown under its name and searchable. */
  zone?: string;
}

export interface AskAnswer {
  question: string;
  answer: string;
  destination: PlaceEntry | null;
  related: PlaceEntry[];
}

interface Props {
  entries: PlaceEntry[];
  distances: Map<string, number | null>;
  spaceId: string;
  hereId: string | null;
  open: boolean;
  pulse: boolean;
  onOpen: () => void;
  onClose: () => void;
  onPick: (entry: PlaceEntry) => void;
  onRoute: (poi: Poi, autopilot: boolean) => void;
}

type AskState = { status: 'idle' } | { status: 'asking'; question: string } | { status: 'done'; result: AskAnswer } | { status: 'failed'; question: string; message: string };

/**
 * One bar for both ways of finding something. Type a name and matching rooms and places appear as you
 * type (typos forgiven, nearest first). Type a question in your own words and Claude answers it from
 * this space's rooms and the things it spotted in the scan, then offers a route to the best match.
 */
export function AskBar(p: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [ask, setAsk] = useState<AskState>({ status: 'idle' });
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(p.entries.map((e) => [e.poi.id, e])), [p.entries]);

  useEffect(() => {
    if (p.open) inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [p.open]);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    return searchPlaces(
      p.entries.map((e) => ({ id: e.poi.id, name: e.poi.name, category: e.poi.category, zone: e.zone, entry: e })),
      query,
    )
      .slice(0, 8)
      .map((h) => h.item.entry);
  }, [p.entries, query]);

  const question = looksLikeQuestion(query) || (query.trim().length > 2 && results.length === 0);
  // Rows the arrow keys move through: an "ask" row (first when it reads like a question), then results.
  const rows: ({ type: 'ask' } | { type: 'entry'; entry: PlaceEntry })[] = useMemo(() => {
    const entryRows = results.map((entry) => ({ type: 'entry' as const, entry }));
    if (!query.trim()) return [];
    return question ? [{ type: 'ask' as const }, ...entryRows] : [...entryRows, { type: 'ask' as const }];
  }, [results, query, question]);

  const suggestions = useMemo(() => suggestQuestions(p.entries), [p.entries]);
  const rooms = p.entries.filter((e) => e.kind === 'room');
  const spotted = p.entries.filter((e) => e.poi.source === 'claude');

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const runAsk = async (q: string) => {
    const text = q.trim();
    if (!text) return;
    setAsk({ status: 'asking', question: text });
    try {
      const distances: Record<string, number | null> = {};
      p.distances.forEach((d, id) => {
        if (!id.startsWith(CUSTOM_PREFIX)) distances[id] = d === null ? null : Math.round(d * 10) / 10;
      });
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ spaceId: p.spaceId, question: text, here: p.hereId, distances }),
      });
      const body = (await res.json().catch(() => ({}))) as { answer?: string; destination?: string | null; related?: string[]; error?: string };
      if (!res.ok || !body.answer) {
        setAsk({ status: 'failed', question: text, message: body.error ?? 'Ask is unavailable right now' });
        return;
      }
      setAsk({
        status: 'done',
        result: {
          question: text,
          answer: body.answer,
          destination: (body.destination && byId.get(body.destination)) || null,
          related: (body.related ?? []).map((id) => byId.get(id)).filter((e): e is PlaceEntry => !!e),
        },
      });
    } catch {
      setAsk({ status: 'failed', question: text, message: 'You seem to be offline. Search still works.' });
    }
  };

  const choose = (i: number) => {
    const row = rows[i];
    if (!row) return;
    if (row.type === 'ask') void runAsk(query);
    else p.onPick(row.entry);
  };

  const dist = (e: PlaceEntry) => {
    const d = p.distances.get(e.poi.id);
    return d === undefined ? '' : d === null ? 'no route' : d < 1 ? 'here' : `${Math.round(d)} m`;
  };

  const showDrop = p.open;

  return (
    <div className={`${styles.ask} ${showDrop ? styles.askOpen : ''}`}>
      <label className={`${styles.askField} ${p.pulse ? styles.askPulse : ''}`}>
        <IconSearch />
        <input
          ref={inputRef}
          value={query}
          onFocus={() => {
            if (!p.open) p.onOpen();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            if (ask.status !== 'asking') setAsk({ status: 'idle' });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (query) setQuery('');
              else p.onClose();
              setAsk({ status: 'idle' });
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(rows.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(active);
            }
          }}
          placeholder="Ask or search: “where can I fill water?”"
          aria-label="Ask a question or search rooms and places"
          role="combobox"
          aria-expanded={showDrop}
          aria-controls="ask-drop"
        />
        {p.open ? (
          <button
            type="button"
            className={styles.askClose}
            onClick={() => {
              setQuery('');
              setAsk({ status: 'idle' });
              p.onClose();
            }}
            aria-label="Close"
          >
            <IconClose />
          </button>
        ) : (
          <kbd className={styles.askKey}>/</kbd>
        )}
      </label>

      {showDrop ? (
        <div className={styles.drop} id="ask-drop" ref={listRef}>
          {ask.status === 'asking' ? (
            <div className={styles.answer} aria-live="polite">
              <p className={styles.answerQ}>{ask.question}</p>
              <p className={styles.thinking}>
                <span className={styles.thinkDot} />
                Claude is checking {rooms.length} room{rooms.length === 1 ? '' : 's'} and {p.entries.length - rooms.length} places
              </p>
            </div>
          ) : null}

          {ask.status === 'done' ? (
            <div className={styles.answer} aria-live="polite">
              <p className={styles.answerQ}>{ask.result.question}</p>
              <p className={styles.answerText}>{ask.result.answer}</p>
              {ask.result.destination ? (
                <div className={styles.answerActions}>
                  <button className="btn btn-primary" onClick={() => p.onRoute(ask.result.destination!.poi, false)}>
                    Route to {ask.result.destination.poi.name}
                  </button>
                  <button className="btn btn-ghost" onClick={() => p.onRoute(ask.result.destination!.poi, true)}>
                    Walk me there
                  </button>
                </div>
              ) : null}
              {ask.result.related.length ? (
                <div className={styles.chips}>
                  <span>Also:</span>
                  {ask.result.related.map((e) => (
                    <button key={e.poi.id} onClick={() => p.onPick(e)}>
                      {e.poi.name}
                    </button>
                  ))}
                </div>
              ) : null}
              <p className={styles.byline}>
                <IconAsk /> Answered by Claude from this scan’s rooms and places
              </p>
            </div>
          ) : null}

          {ask.status === 'failed' ? (
            <div className={styles.answer}>
              <p className={styles.answerQ}>{ask.question}</p>
              <p className={styles.answerText}>{ask.message}</p>
            </div>
          ) : null}

          {query.trim() && !(ask.status !== 'idle' && askedText(ask) === query.trim()) ? (
            <ul className={styles.rows} role="listbox">
              {rows.map((row, i) =>
                row.type === 'ask' ? (
                  <li key="ask" data-index={i} role="option" aria-selected={i === active}>
                    <button className={`${styles.row} ${i === active ? styles.rowOn : ''}`} onClick={() => choose(i)} onMouseEnter={() => setActive(i)}>
                      <span className={styles.rowIconAsk}>
                        <IconAsk />
                      </span>
                      <span className={styles.rowText}>
                        <strong>Ask Claude</strong>
                        <small>“{query.trim()}”</small>
                      </span>
                      <span className={styles.rowMeta}>Enter</span>
                    </button>
                  </li>
                ) : (
                  <li key={row.entry.poi.id} data-index={i} role="option" aria-selected={i === active}>
                    <button className={`${styles.row} ${i === active ? styles.rowOn : ''}`} onClick={() => choose(i)} onMouseEnter={() => setActive(i)}>
                      <EntryIcon entry={row.entry} />
                      <span className={styles.rowText}>
                        <strong>{row.entry.poi.name}</strong>
                        <small>{subtitle(row.entry)}</small>
                      </span>
                      <span className={styles.rowMeta}>{dist(row.entry)}</span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          ) : ask.status === 'idle' ? (
            <div className={styles.idle}>
              <p className={styles.dropLabel}>Try asking</p>
              <div className={styles.suggest}>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      setQuery(s);
                      void runAsk(s);
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
              {rooms.length ? (
                <>
                  <p className={styles.dropLabel}>Rooms</p>
                  <ul className={styles.rows}>
                    {rooms.map((e) => (
                      <li key={e.poi.id}>
                        <button className={styles.row} onClick={() => p.onPick(e)}>
                          <EntryIcon entry={e} />
                          <span className={styles.rowText}>
                            <strong>{e.poi.name}</strong>
                            <small>{subtitle(e)}</small>
                          </span>
                          <span className={styles.rowMeta}>{dist(e)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {spotted.length ? (
                <>
                  <p className={styles.dropLabel}>
                    Spotted by Claude <span className={styles.count}>{spotted.length}</span>
                  </p>
                  <div className={styles.chips}>
                    {spotted.slice(0, 12).map((e) => (
                      <button key={e.poi.id} onClick={() => p.onPick(e)}>
                        {e.poi.name}
                        {e.zone ? <small> · {e.zone}</small> : null}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function askedText(a: AskState): string {
  return a.status === 'done' ? a.result.question : a.status === 'idle' ? '' : a.question;
}

export function subtitle(e: PlaceEntry): string {
  if (e.kind === 'room') return e.poi.description || e.poi.category;
  if (e.kind === 'yours') return `Your place${e.zone ? ` · in ${e.zone}` : ''}`;
  return `${e.poi.category}${e.zone ? ` · in ${e.zone}` : ''}`;
}

export function EntryIcon({ entry }: { entry: PlaceEntry }) {
  if (entry.kind === 'room')
    return (
      <span className={styles.rowIconRoom}>
        <IconRoom />
      </span>
    );
  if (entry.kind === 'yours')
    return (
      <span className={styles.rowIconYours}>
        <IconStar />
      </span>
    );
  return (
    <span className={entry.poi.source === 'claude' ? styles.rowIconSeen : styles.rowIconPlace}>
      {entry.poi.source === 'claude' ? <IconEye /> : <IconPin />}
    </span>
  );
}
