/**
 * Kine Editor - automatický střih. Bez AI (celé v telefonu): najde místa, kde se něco děje, podle
 * úderů ve zvuku a střihá v tichých místech; s hudbou sedí střihy na doby. S Kine AI: plán ze serveru
 * (/api/desktop/ai-edit, stejný jako v Clipperu do PC) se převede na střihy editoru.
 * Čistá logika - test tests/editor.test.mjs.
 */
import { calmEdge } from './audio';
import type { AudioMoments, MusicInfo } from './listen';
import { ALL_SOUNDS, clamp, clipSeconds, newClip, totalSeconds, uid, type Clip, type Look, type SoundKind, type Transition } from './project';

export const AUTO_STYLES = ['auto', 'montage', 'meme', 'calm'] as const;
export type AutoStyle = (typeof AUTO_STYLES)[number];
export type Heard = { media: string; duration: number; moments: AudioMoments; level: Float32Array };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Kolik před a po okamžiku se do střihu vezme. */
const ROOM: Record<AutoStyle, [number, number]> = { auto: [2.6, 1.8], montage: [0.9, 0.8], meme: [3, 1.6], calm: [3.5, 3] };

export function autoCut(heard: readonly Heard[], o: { style: AutoStyle; target: number; music?: MusicInfo | null }): Clip[] {
  const [before, after] = ROOM[o.style];
  type Pick = { order: number; media: string; from: number; to: number; at: number; strength: number };
  const all: Pick[] = heard.flatMap((h, order) => {
    const peaks = h.moments.peaks.filter((p) => p.t > 0.3 && p.t < h.duration - 0.2);
    // Klip bez výrazného zvuku: klip vzniká těsně po akci, tak se vezme jeho konec.
    const list = peaks.length > 0 ? peaks : [{ t: Math.max(0, h.duration - Math.min(4, h.duration / 2)), strength: 0 }];
    return list.map((p) => ({ order, media: h.media, at: p.t, strength: p.strength, from: Math.max(0, p.t - before), to: Math.min(h.duration, p.t + after) }));
  });
  // Z každého videa napřed to nejlepší, pak teprve další - ať výsledek není z jednoho klipu.
  const rank = new Map<string, number>();
  const sorted = [...all].sort((a, b) => b.strength - a.strength || a.order - b.order || a.at - b.at);
  const queue = sorted.map((p) => {
    const n = rank.get(p.media) ?? 0;
    rank.set(p.media, n + 1);
    return { p, n };
  }).sort((a, b) => a.n - b.n || b.p.strength - a.p.strength);
  const limit = o.music ? Math.min(o.target, o.music.durationSeconds) : o.target;
  const chosen: Pick[] = [];
  let sum = 0;
  for (const { p } of queue) {
    if (sum >= limit) break;
    const near = chosen.find((c) => c.media === p.media && p.from <= c.to + 0.3 && p.to >= c.from - 0.3);
    if (near) {
      const was = near.to - near.from;
      near.from = Math.min(near.from, p.from);
      near.to = Math.max(near.to, p.to);
      sum += near.to - near.from - was;
      continue;
    }
    chosen.push({ ...p });
    sum += p.to - p.from;
  }
  chosen.sort((a, b) => a.order - b.order || a.from - b.from);
  const best = Math.max(0, ...chosen.map((c) => c.strength));
  let accents = 0;
  const clips = chosen.map((c, i) => {
    const h = heard[c.order];
    const from = o.style === 'montage' ? c.from : calmEdge(h.level, 10, c.from, 0.7, 0, c.at);
    const to = o.style === 'montage' ? c.to : calmEdge(h.level, 10, c.to, 0.7, c.at + 0.3, h.duration);
    const clip = newClip(c.media, from, Math.max(from + 0.5, to));
    const strong = c.strength >= 2;
    if (o.style === 'montage') {
      clip.look = 'teal';
      clip.hits = strong || c.strength === best ? [{ at: c.at, kind: 'punch' }, ...(c.strength === best && accents++ < 2 ? [{ at: c.at, kind: 'flash' as const }] : [])] : [];
      if (i > 0 && i % 3 === 0) clip.transition = 'zoom';
    } else if (o.style === 'meme') {
      if (strong && accents++ < 4) {
        clip.hits = [{ at: c.at, kind: accents % 2 ? 'shake' : 'punch' }];
        clip.sounds = [{ at: c.at, kind: accents % 2 ? 'scratch' : 'pop', volume: 0.7 }];
      }
    } else if (o.style === 'auto' && c.strength === 3 && accents++ < 2) clip.hits = [{ at: c.at, kind: 'punch' }];
    else if (o.style === 'calm' && i === 0) clip.transition = 'fade';
    return clip;
  });
  return fitTarget(o.music ? onBeats(clips, o.music, (id) => heard.find((h) => h.media === id)?.duration ?? 0) : clips, limit);
}

/** Konec každého střihu na nejbližší dobu hudby. */
export function onBeats(clips: readonly Clip[], music: Pick<MusicInfo, 'beats' | 'durationSeconds'>, duration: (media: string) => number): Clip[] {
  let t = 0;
  const out: Clip[] = [];
  for (const c of clips) {
    if (t >= music.durationSeconds - 0.3) break;
    const want = t + clipSeconds(c);
    const max = t + (duration(c.media) - c.in) / c.speed;
    const options = music.beats.filter((b) => b > t + 0.35 && b <= max + 1e-6);
    const end = options.length > 0 ? options.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : Math.min(want, max);
    out.push({ ...c, out: Math.round((c.in + (end - t) * c.speed) * 1000) / 1000 });
    t = end;
  }
  return out;
}

/** Přebytek nad cílovou délku se ubere z konce (střih, ze kterého by nic nezbylo, vypadne). */
function fitTarget(clips: Clip[], target: number): Clip[] {
  const out = [...clips];
  let over = totalSeconds({ clips: out }) - target * 1.15;
  while (over > 0 && out.length > 1) {
    const last = out[out.length - 1];
    if (clipSeconds(last) - over < 1) {
      over -= clipSeconds(last);
      out.pop();
    } else {
      out[out.length - 1] = { ...last, out: r2(last.out - over * last.speed) };
      over = 0;
    }
  }
  return out;
}

const LOOK_OF: Record<string, Look> = { vivid: 'vivid', warm: 'warm', cold: 'cold', bw: 'bw', vintage: 'vintage', dramatic: 'dramatic', cinematic: 'teal', teal: 'teal', neon: 'vivid' };
const TRANSITION_OF: Record<string, Transition> = { fade: 'fade', dissolve: 'fade', dip: 'fade', flash: 'flash', glitch: 'flash' };

/** Plán střihů od Kine AI -> střihy editoru. `medias` = id videí ve stejném pořadí, v jakém šla na server. */
export function clipsFromPlan(plan: unknown, medias: readonly { id: string; duration: number }[]): { title: string; clips: Clip[] } {
  const p = (plan && typeof plan === 'object' ? plan : {}) as { title?: unknown; cuts?: unknown };
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const clips = (Array.isArray(p.cuts) ? p.cuts : []).flatMap((raw): Clip[] => {
    const c = raw as Record<string, any>;
    const m = medias.find((x) => x.id === c?.clip);
    if (!m) return [];
    const from = clamp(n(c.start, 0), 0, m.duration);
    const to = clamp(n(c.end, 0), 0, m.duration);
    if (to - from < 0.4) return [];
    const clip = newClip(m.id, from, to);
    clip.speed = clamp(n(c.speed, 1), 0.5, 2);
    clip.zoom = clamp(n(c.zoom, 1), 1, 1.8);
    clip.push = c.push === true;
    if (c.focus === 'left') clip.x = 0.2;
    if (c.focus === 'right') clip.x = 0.8;
    clip.look = LOOK_OF[String(c.filter)] ?? 'none';
    clip.transition = c.transition ? (TRANSITION_OF[String(c.transition)] ?? 'zoom') : 'none';
    // Časy efektů má plán od začátku střihu, editor ve vteřinách videa.
    const at = (v: unknown) => r2(clamp(from + n(v, 0), from, to));
    for (const h of Array.isArray(c.hits) ? c.hits : []) {
      if (h?.kind === 'slam') clip.hits.push({ at: at(h.at), kind: 'punch' }, { at: at(h.at), kind: 'flash' });
      else clip.hits.push({ at: at(h?.at), kind: h?.kind === 'flash' ? 'flash' : h?.kind === 'shake' || h?.kind === 'rgb' ? 'shake' : 'punch' });
    }
    if (c.shake === true) clip.hits.push({ at: from, kind: 'shake' });
    if (ALL_SOUNDS.includes(c.sfx as SoundKind)) clip.sounds.push({ at: at(c.sfxAt), kind: c.sfx as SoundKind, volume: 0.8 });
    if (typeof c.text === 'string' && c.text.trim()) clip.texts.push({ id: uid(), at: from, dur: 2, text: c.text.trim().slice(0, 60), y: c.textStyle === 'impact' ? 0.82 : 0.16, size: 1, style: c.textStyle === 'impact' ? 'impact' : 'plain' });
    return [clip];
  });
  return { title: typeof p.title === 'string' ? p.title.slice(0, 100) : '', clips };
}
