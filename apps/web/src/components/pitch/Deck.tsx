'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SLIDES, type PitchStats } from './slides';
import styles from './Deck.module.css';

const W = 1600;
const H = 900;

/**
 * The pitch as a web slide deck. Arrow keys, space or clicks move between slides; P toggles the
 * presenter view (notes, timer, who speaks, what is next); F goes fullscreen. Printing gives one slide
 * per page, so a PDF backup is one Ctrl+P away.
 */
export function Deck({ stats }: { stats: PitchStats }) {
  const [i, setI] = useState(0);
  const [presenter, setPresenter] = useState(false);
  const [scale, setScale] = useState(1);
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [touched, setTouched] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const go = useCallback((d: number) => setI((v) => Math.max(0, Math.min(SLIDES.length - 1, v + d))), []);

  useEffect(() => {
    const fit = () => {
      const el = stageRef.current;
      if (!el) return;
      setScale(Math.min(el.clientWidth / W, el.clientHeight / H));
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [presenter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      setTouched(true);
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) {
        e.preventDefault();
        go(1);
        setStart((s) => s ?? Date.now());
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) {
        e.preventDefault();
        go(-1);
      } else if (e.key === 'Home') setI(0);
      else if (e.key === 'End') setI(SLIDES.length - 1);
      else if (e.key.toLowerCase() === 'p') setPresenter((v) => !v);
      else if (e.key.toLowerCase() === 'f') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen?.();
      } else if (e.key.toLowerCase() === 't') setStart(Date.now());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  useEffect(() => {
    if (!presenter) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [presenter]);

  const slide = SLIDES[i]!;
  const next = SLIDES[i + 1];
  const elapsed = start && now ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <div className={`${styles.root} ${presenter ? styles.withNotes : ''}`}>
      <div className={styles.stage} ref={stageRef} onClick={(e) => go(e.clientX > window.innerWidth / 3 ? 1 : -1)}>
        <div className={styles.slide} style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
          {slide.body(stats)}
          <footer className={styles.foot}>
            <span>Namma Space · teamCookie()</span>
            <span>
              {i + 1} / {SLIDES.length}
            </span>
          </footer>
        </div>
      </div>

      {presenter ? (
        <aside className={styles.notes} aria-label="Presenter notes">
          <div className={styles.notesHead}>
            <span>
              <b>{slide.title}</b> · target {slide.at} · {slide.speaker}
            </span>
            <span className={styles.clock} title="Press T to restart the timer">
              {clock}
            </span>
          </div>
          <ul>
            {slide.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className={styles.nextUp}>Next: {next ? `${next.title} (${next.speaker})` : 'questions'}</p>
        </aside>
      ) : null}

      <nav className={`${styles.help} ${touched && !presenter ? styles.helpHidden : ''}`} aria-label="Deck controls">
        <span>← → move · P presenter notes · F fullscreen</span>
        <Link href="/pitch/guide">How to present</Link>
      </nav>

      {/* Print: every slide on its own page. */}
      <div className={styles.print} aria-hidden="true">
        {SLIDES.map((s) => (
          <div key={s.id} className={styles.printPage}>
            <div className={styles.printSlide}>{s.body(stats)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
