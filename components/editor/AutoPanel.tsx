'use client';

/** "Sestřihej to za mě": bez AI v telefonu, nebo s Kine AI (stejný server a limity jako Kine Clipper do PC). */
import { useRef, useState } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/lib/i18n';
import { authHeaders } from '@/lib/authHeaders';
import { AUTO_STYLES, autoCut, clipsFromPlan, onBeats, type AutoStyle, type Heard } from '@/lib/editor/auto';
import { framesFor, listen, listenMusic } from '@/lib/editor/media';
import { momentsLine, musicSummary, type MusicInfo } from '@/lib/editor/listen';
import { native } from '@/lib/editor/native';
import type { Clip, Project } from '@/lib/editor/project';
import type { Files, T } from './Editor';
import type { EditorKey } from '@/lib/editor/text';

const TARGETS = [15, 30, 45, 60, 90] as const;
/** Server vezme 72 snímků a 4,2 MB - s rezervou. */
const FRAME_BUDGET = 40;

/** V appce platí její přihlášení, v prohlížeči přihlášení na Kine. */
const signIn = async (): Promise<Record<string, string>> => {
  const app = native();
  if (!app) return authHeaders();
  const token = app.token();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export default function AutoPanel({ t, project, files, onDone }: { t: T; project: Project; files: Files; onDone: (clips: Clip[], title: string, fresh: boolean) => void }) {
  const { lang } = useLanguage();
  const [style, setStyle] = useState<AutoStyle>('auto');
  const [target, setTarget] = useState<number>(30);
  const [wish, setWish] = useState('');
  const [work, setWork] = useState<EditorKey | null>(null);
  const [error, setError] = useState<EditorKey | null>(null);
  const [consent, setConsent] = useState<{ adult: boolean; share: boolean } | null>(null);
  const heard = useRef(new Map<string, Heard>());

  /** Videa ve střihu v pořadí, v jakém jdou za sebou (každé jednou). */
  const medias = [...new Set(project.clips.map((c) => c.media))].map((id) => ({ id, m: project.medias[id] })).filter((x) => x.m && x.m.width > 0).slice(0, 30);

  const hear = async (): Promise<{ list: Heard[]; music: MusicInfo | null }> => {
    const list: Heard[] = [];
    for (const { id, m } of medias) {
      let h = heard.current.get(id);
      if (!h) {
        const file = await files.blob(id);
        if (!file) continue;
        h = await listen(id, file, m);
        heard.current.set(id, h);
      }
      list.push(h);
    }
    const song = project.music ? await files.blob(project.music.media) : null;
    return { list, music: song && project.music ? await listenMusic(song, project.music.offset, target) : null };
  };

  const local = async () => {
    setError(null);
    setWork('working');
    try {
      const { list, music } = await hear();
      const clips = autoCut(list, { style, target, music });
      if (clips.length === 0) setError('nothing');
      else onDone(clips, '', false);
    } catch {
      setError('nothing');
    }
    setWork(null);
  };

  const kine = async () => {
    setError(null);
    setWork('working');
    try {
      const auth = await signIn();
      if (!auth.Authorization) {
        setError('aiLogin');
        setWork(null);
        return;
      }
      const state = await fetch('/api/desktop/ai-consent', { headers: auth, cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!state) throw new Error('off');
      if (state.kineAi && !state.kineAi.allowed) {
        const why = String(state.kineAi.reason ?? '');
        if (why === 'adult' || why === 'consent') setConsent({ adult: !!state.adult, share: !!state.share });
        else setError(why === 'quota' ? 'aiQuota' : 'aiOff');
        setWork(null);
        return;
      }
      setConsent(null);
      const { list, music } = await hear();
      const each = Math.max(2, Math.min(12, Math.floor(FRAME_BUDGET / Math.max(1, medias.length))));
      const clips = [];
      for (const { id, m } of medias) {
        const file = await files.blob(id);
        const line = momentsLine(list.find((h) => h.media === id)?.moments, m.duration);
        clips.push({ id, title: m.name, game: null, durationSeconds: Math.round(m.duration * 100) / 100, lines: line ? [line] : [], frames: file ? await framesFor(file, m, each).catch(() => []) : [] });
      }
      setWork('thinking');
      const seconds = music ? Math.max(10, Math.round(music.durationSeconds)) : target;
      const res = await fetch('/api/desktop/ai-edit', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: lang, targetSeconds: seconds, style, instructions: wish.trim(), ...(music ? { music: musicSummary(music, music.durationSeconds) } : {}), clips }),
      });
      const answer = await res.json().catch(() => null);
      if (!res.ok || !answer?.plan) {
        const code = String(answer?.code ?? '');
        setError(code === 'quota' ? 'aiQuota' : code === 'login' ? 'aiLogin' : ['not-configured', 'not-ready', 'busy'].includes(code) ? 'aiOff' : 'aiFailed');
        setWork(null);
        return;
      }
      const made = clipsFromPlan(answer.plan, medias.map((x) => ({ id: x.id, duration: x.m.duration })));
      const cuts = music ? onBeats(made.clips, music, (id) => project.medias[id]?.duration ?? 0) : made.clips;
      if (cuts.length === 0) setError('nothing');
      else onDone(cuts, made.title, true);
    } catch (e) {
      setError((e as Error).message === 'off' ? 'aiOff' : 'aiFailed');
    }
    setWork(null);
  };

  const agree = async () => {
    if (!consent) return;
    setWork('thinking');
    const auth = await signIn();
    const ok = await fetch('/api/desktop/ai-consent', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(consent) }).then((r) => r.ok, () => false);
    if (ok) await kine();
    else {
      setError('aiFailed');
      setWork(null);
    }
  };

  const chips = <K extends string | number>(items: readonly K[], value: K, label: (k: K) => string, set: (k: K) => void) => (
    <div className="ked-choices">{items.map((k) => <button key={k} type="button" className={k === value ? 'on' : ''} aria-pressed={k === value} disabled={!!work} onClick={() => set(k)}>{label(k)}</button>)}</div>
  );
  if (work) return <p className="ked-working"><i className="ked-spin" />{t(work)}</p>;
  return (
    <div className="ked-auto">
      <b>{t('autoTitle')}</b>
      <p className="ked-hint">{t('autoHint')}</p>
      {chips(AUTO_STYLES, style, (k) => t(`as_${k}`), setStyle)}
      {!project.music && chips(TARGETS, target as (typeof TARGETS)[number], (k) => `${k} s`, setTarget)}
      <textarea className="ked-text" rows={2} maxLength={1000} placeholder={t('wish')} value={wish} onChange={(e) => setWish(e.target.value)} />
      {consent && (
        <div className="ked-consent">
          <p>{t('aiConsent')}</p>
          <label className="ked-check"><input type="checkbox" checked={consent.adult} onChange={(e) => setConsent({ adult: e.target.checked, share: e.target.checked && consent.share })} />{t('aiAdult')}</label>
          <label className="ked-check"><input type="checkbox" checked={consent.share} disabled={!consent.adult} onChange={(e) => setConsent({ ...consent, share: e.target.checked })} />{t('aiShare')}</label>
        </div>
      )}
      {error && <p className="ked-note">{t(error)}{error === 'aiLogin' && !native() && <> <Link href="/login">{t('signIn')}</Link></>}</p>}
      <div className="ked-two">
        <button type="button" className="ked-wide" onClick={() => void (consent ? agree() : kine())} disabled={consent ? !consent.adult : false}>{t('autoKine')}</button>
        <button type="button" className="ked-wide plain" onClick={() => void local()}>{t('autoLocal')}</button>
      </div>
      <p className="ked-hint">{t('autoKine')}: {t('autoKineHint')}</p>
      <p className="ked-hint">{t('autoLocal')}: {t('autoLocalHint')}</p>
    </div>
  );
}
