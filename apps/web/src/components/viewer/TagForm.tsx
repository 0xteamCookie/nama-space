'use client';

import { useEffect, useRef, useState } from 'react';
import { TAG_CATEGORIES } from '@/lib/customPlaces';
import styles from './Guide.module.css';

/** Names a new place, placed where the visitor stands or where they clicked. */
export function TagForm({ onCancel, onSave }: { onCancel: () => void; onSave: (name: string, category: string) => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState(TAG_CATEGORIES[0]!);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <form
      className={styles.tagForm}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name, category);
      }}
    >
      <p className={styles.kicker}>Tag a place</p>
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
