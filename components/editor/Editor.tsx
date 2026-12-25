'use client';

/**
 * Kine Editor (0183): střihač do telefonu na /editor - stejný v prohlížeči (iPhone, Android) i uvnitř appky
 * Kine Clipper pro Android. Všechno běží v zařízení; na server jde jen to, co si člověk sám zvolí
 * (Kine AI, zveřejnění na Kine). Logika je v lib/editor/*, tady jen obrazovky.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/lib/i18n';
import { editorText, type EditorKey } from '@/lib/editor/text';
import { newClip, newProject, totalSeconds, uid, type Media, type Project, type SoundKind } from '@/lib/editor/project';
import { listProjects, loadMedia, removeProject, saveMedia, saveProject } from '@/lib/editor/store';
import { filmstrip, probe, supported } from '@/lib/editor/media';
import { native, nativeClipFile, nativeClips, nativeThumb, type NativeClip } from '@/lib/editor/native';
import Workbench from './Workbench';
import './editor.css';

export type T = (key: EditorKey, vars?: Record<string, string | number>) => string;
export type Strip = { url: string; count: number; w: number; h: number };

/** Soubory otevřeného střihu: adresy pro přehrávač, náhledy a dekódované zvuky knihovny. */
export class Files {
  blobs = new Map<string, Blob>();
  urls = new Map<string, string>();
  strips = new Map<string, Strip>();
  private sounds = new Map<string, Promise<ArrayBuffer | null>>();
  private decoded = new Map<string, AudioBuffer>();

  add(id: string, blob: Blob) {
    this.blobs.set(id, blob);
    this.urls.set(id, URL.createObjectURL(blob));
  }
  url = (id: string) => this.urls.get(id) ?? null;
  blob = async (id: string) => this.blobs.get(id) ?? null;
  sound = async (kind: SoundKind, ctx?: BaseAudioContext): Promise<AudioBuffer | null> => {
    const have = this.decoded.get(kind);
    if (have) return have;
    if (!this.sounds.has(kind)) this.sounds.set(kind, fetch(`/editor/${kind}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
    const raw = await this.sounds.get(kind)!;
    if (!raw) {
      this.sounds.delete(kind);
      return null;
    }
    const b = await (ctx ?? new OfflineAudioContext(2, 1, 48000)).decodeAudioData(raw.slice(0)).catch(() => null);
    if (b) this.decoded.set(kind, b);
    return b;
  };
  clear() {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    for (const s of this.strips.values()) URL.revokeObjectURL(s.url);
    this.blobs.clear();
    this.urls.clear();
    this.strips.clear();
  }
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function Editor() {
  const { lang } = useLanguage();
  const t: T = useMemo(() => editorText(lang), [lang]);
  const router = useRouter();
  const [ready, setReady] = useState<'?' | 'yes' | 'no'>('?');
  const [drafts, setDrafts] = useState<Project[]>([]);
  const [clips, setClips] = useState<NativeClip[]>([]);
  const [open, setOpen] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const files = useRef(new Files());

  const reload = useCallback(() => listProjects().then(setDrafts, () => setDrafts([])), []);

  /** Přidá soubory do projektu; vrací projekt s novými střihy (co nejde přečíst, se vypíše). */
  const importFiles = useCallback(async (p: Project, list: readonly File[]): Promise<Project> => {
    let next = p;
    const bad: string[] = [];
    let full = false;
    for (const file of list) {
      const id = uid();
      try {
        const info = await probe(file, file.name);
        if (info.kind !== 'video') throw new Error('no-video');
        const { kind: _kind, ...media }: Media & { kind: string } = info;
        files.current.add(id, file);
        await saveMedia(id, file).catch(() => { full = true; });
        const strip = await filmstrip(file, media).catch(() => null);
        if (strip) files.current.strips.set(id, strip);
        next = { ...next, title: next.title || file.name.replace(/\.[^.]+$/, '').slice(0, 80), medias: { ...next.medias, [id]: media }, clips: [...next.clips, newClip(id, 0, media.duration)] };
      } catch {
        bad.push(file.name);
      }
    }
    setNote(bad.length > 0 ? t('badFile', { name: bad.join(', ') }) : full ? t('noSpace') : '');
    return next;
  }, [t]);

  const start = useCallback(async (list: readonly File[]) => {
    if (list.length === 0) return;
    setBusy(true);
    files.current.clear();
    void navigator.storage?.persist?.().catch(() => false);
    const p = await importFiles(newProject(), list);
    setBusy(false);
    if (p.clips.length > 0) {
      await saveProject(p).catch(() => undefined);
      setOpen(p);
    }
  }, [importFiles]);

  const resume = useCallback(async (p: Project) => {
    setBusy(true);
    files.current.clear();
    let lost = false;
    for (const [id, m] of Object.entries(p.medias)) {
      const blob = await loadMedia(id).catch(() => null);
      if (!blob) {
        lost = true;
        continue;
      }
      files.current.add(id, blob);
      if (m.width > 0) {
        const strip = await filmstrip(blob, m).catch(() => null);
        if (strip) files.current.strips.set(id, strip);
      }
    }
    const have = files.current.blobs;
    setNote(lost ? t('missing') : '');
    setBusy(false);
    setOpen({ ...p, clips: p.clips.filter((c) => have.has(c.media)), music: p.music && have.has(p.music.media) ? p.music : null });
  }, [t]);

  const startNative = useCallback(async (c: NativeClip) => {
    setBusy(true);
    try {
      await start([await nativeClipFile(c)]);
    } catch {
      setNote(t('badFile', { name: c.title }));
      setBusy(false);
    }
  }, [start, t]);

  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    const ok = supported();
    setReady(ok ? 'yes' : 'no');
    if (!ok) return;
    void reload();
    const mine = nativeClips();
    setClips(mine);
    // Appka otevřela editor rovnou s klipem ("Upravit" u klipu).
    const wanted = new URLSearchParams(window.location.search).get('clip');
    const clip = wanted ? mine.find((c) => c.id === wanted) : null;
    if (clip) void startNative(clip);
  }, [reload, startNative]);

  const leave = useCallback(() => {
    setOpen(null);
    files.current.clear();
    setNote('');
    void reload();
    setClips(nativeClips());
  }, [reload]);

  if (open) return <Workbench key={open.id} t={t} first={open} files={files.current} importFiles={importFiles} note={note} onNote={setNote} onLeave={leave} onPublish={() => router.push('/upload')} />;

  return (
    <main className="ked ked-home" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (ready === 'yes' && !busy) void start(Array.from(e.dataTransfer.files)); }}>
      <header className="ked-top">
        {native() ? (
          <button type="button" className="ked-icon" aria-label={t('close')} onClick={() => native()?.close()}><Icon name="back" /></button>
        ) : (
          <Link href="/clipper" className="ked-icon" aria-label={t('close')}><Icon name="back" /></Link>
        )}
        <h1>{t('title')}</h1>
      </header>
      {ready === 'no' && <p className="ked-note">{t('unsupported')}</p>}
      {ready === 'yes' && (
        <div className="ked-scroll">
          <p className="ked-lead">{t('lead')}</p>
          <label className={`ked-main ${busy ? 'busy' : ''}`}>
            <Icon name="plus" />
            {busy ? t('loading') : t('newEdit')}
            <input type="file" accept="video/*" multiple disabled={busy} onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ''; void start(list); }} />
          </label>
          {note && <p className="ked-note">{note}</p>}
          {clips.length > 0 && (
            <section>
              <h2>{t('yourClips')}</h2>
              <div className="ked-cards">
                {clips.slice(0, 60).map((c) => (
                  <button key={c.id} type="button" className="ked-card" disabled={busy} onClick={() => void startNative(c)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={nativeThumb(c)} alt="" loading="lazy" />
                    <b>{c.title}</b>
                    <span>{clock(c.durationMs / 1000)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {drafts.length > 0 && (
            <section>
              <h2>{t('drafts')}</h2>
              <p className="ked-lead">{t('draftsHint')}</p>
              <ul className="ked-drafts">
                {drafts.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="ked-draft" disabled={busy} onClick={() => void resume(p)}>
                      <b>{p.title || t('untitled')}</b>
                      <span>{p.format} · {clock(totalSeconds(p))} · {new Date(p.at).toLocaleDateString(lang)}</span>
                    </button>
                    <SureButton label={t('delete')} sure={t('sure')} onYes={() => void removeProject(p.id).then(reload)} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </main>
  );
}

/** Smazat až na druhé klepnutí. */
export function SureButton({ label, sure, onYes }: { label: string; sure: string; onYes: () => void }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const id = window.setTimeout(() => setAsked(false), 3000);
    return () => window.clearTimeout(id);
  }, [asked]);
  return (
    <button type="button" className={`ked-icon ${asked ? 'ked-sure' : ''}`} aria-label={label} onClick={() => (asked ? onYes() : setAsked(true))}>
      {asked ? sure : <Icon name="trash" />}
    </button>
  );
}

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  prev: 'M6 5v14M19 6l-9 6 9 6z',
  next: 'M18 5v14M5 6l9 6-9 6z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  split: 'M12 3v18M7 8L3 12l4 4M17 8l4 4-4 4',
  speed: 'M4 17a8 8 0 1116 0M12 17l4-6',
  volume: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6',
  look: 'M12 3a9 9 0 100 18V3zM12 3a9 9 0 010 18',
  zoom: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5M11 8v6M8 11h6',
  star: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7z',
  start: 'M5 5v14M9 12h11M15 7l5 5-5 5',
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M5 12h14M13 6l6 6-6 6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  group: 'M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  sound: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 11-3-3 3 3 0 013 3zM20 16a3 3 0 11-3-3 3 3 0 013 3z',
  format: 'M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4',
  magic: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16v4M17 18h4',
  minus: 'M5 12h14',
  check: 'M5 13l4 4L19 7',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
