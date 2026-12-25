/**
 * Kine Editor - projekt (0183): střihy za sebou na jedné ose, každý drží svoje texty, zvuky a údery.
 *
 * Všechny časy uvnitř střihu (`in`, `out`, `at`) jsou vteřiny původního videa. Díky tomu se nic nerozjede,
 * když se střih posune, zkrátí, zrychlí nebo přesune do skupiny. Funkce projekt nikdy nemění na místě -
 * vrací nový (Zpět / Znovu jsou pak jen dva seznamy). Čistá logika - test tests/editor.test.mjs.
 */
export const FORMATS = ['9:16', '16:9', '1:1'] as const;
export type Format = (typeof FORMATS)[number];
export const FITS = ['blur', 'crop', 'fit'] as const;
export type Fit = (typeof FITS)[number];
export const LOOKS = ['none', 'vivid', 'warm', 'cold', 'bw', 'vintage', 'dramatic', 'teal'] as const;
export type Look = (typeof LOOKS)[number];
export const HITS = ['punch', 'flash', 'shake'] as const;
export type HitKind = (typeof HITS)[number];
export const TRANSITIONS = ['none', 'fade', 'flash', 'zoom'] as const;
export type Transition = (typeof TRANSITIONS)[number];
export const TEXT_STYLES = ['plain', 'box', 'impact'] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
/** Knihovna zvuků podle nálady (public/editor/*.mp3, vlastní výroba - žádná cizí licence). */
export const SOUNDS = {
  hit: ['hit', 'boom', 'bass', 'thud'],
  fun: ['scratch', 'buzzer', 'pop', 'boing'],
  tension: ['riser', 'heartbeat', 'tick'],
  move: ['whoosh', 'glitch', 'shutter'],
  win: ['ding', 'levelup'],
} as const;
export type SoundKind = (typeof SOUNDS)[keyof typeof SOUNDS][number];
export const ALL_SOUNDS = Object.values(SOUNDS).flat() as SoundKind[];

export type Hit = { at: number; kind: HitKind };
export type Sound = { at: number; kind: SoundKind; volume: number };
export type TextItem = { id: string; at: number; dur: number; text: string; y: number; size: number; style: TextStyle };
export type Clip = {
  id: string;
  media: string;
  in: number;
  out: number;
  speed: number;
  volume: number;
  look: Look;
  zoom: number;
  /** Pomalé najíždění z 1 na `zoom` během střihu. */
  push: boolean;
  /** Kam míří výřez, když je video širší než výsledek (0 vlevo, 1 vpravo). */
  x: number;
  hits: Hit[];
  sounds: Sound[];
  texts: TextItem[];
  transition: Transition;
  group?: string;
};
export type Media = { name: string; duration: number; width: number; height: number; audio: boolean };
export type Project = { v: 1; id: string; title: string; format: Format; fit: Fit; medias: Record<string, Media>; clips: Clip[]; music: { media: string; offset: number; volume: number } | null; at: number };

export const MIN_CLIP = 0.2;
/** Delší video by se na telefonu nemuselo vejít do paměti. */
export const MAX_SECONDS = 300;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

export const newProject = (title = ''): Project => ({ v: 1, id: uid(), title, format: '9:16', fit: 'blur', medias: {}, clips: [], music: null, at: Date.now() });
export const newClip = (media: string, from: number, to: number): Clip => ({ id: uid(), media, in: r3(from), out: r3(to), speed: 1, volume: 1, look: 'none', zoom: 1, push: false, x: 0.5, hits: [], sounds: [], texts: [], transition: 'none' });

/** Rozměr výsledku; `short` = kratší strana (720 / 1080). */
export function frameSize(format: Format, short: number): { w: number; h: number } {
  const long = Math.round((short * 16) / 9 / 2) * 2;
  return format === '9:16' ? { w: short, h: long } : format === '16:9' ? { w: long, h: short } : { w: short, h: short };
}

export const clipSeconds = (c: Pick<Clip, 'in' | 'out' | 'speed'>) => (c.out - c.in) / (c.speed || 1);
export const totalSeconds = (p: Pick<Project, 'clips'>) => p.clips.reduce((s, c) => s + clipSeconds(c), 0);
export function startsOf(p: Pick<Project, 'clips'>): number[] {
  let t = 0;
  return p.clips.map((c) => {
    const at = t;
    t += clipSeconds(c);
    return at;
  });
}
/** Který střih a jaká vteřina jeho videa je v čase `t` výsledku. */
export function locate(p: Pick<Project, 'clips'>, t: number): { index: number; clip: Clip; src: number } | null {
  let at = 0;
  for (let index = 0; index < p.clips.length; index++) {
    const clip = p.clips[index];
    const len = clipSeconds(clip);
    if (t < at + len - 1e-6 || index === p.clips.length - 1) return { index, clip, src: clamp(clip.in + (t - at) * clip.speed, clip.in, clip.out) };
    at += len;
  }
  return null;
}

const within = <T extends { at: number }>(items: T[], from: number, to: number) => items.filter((x) => x.at >= from - 1e-6 && x.at < to - 1e-6);

export function splitAt(p: Project, t: number): Project {
  const at = locate(p, t);
  if (!at || at.src - at.clip.in < MIN_CLIP || at.clip.out - at.src < MIN_CLIP) return p;
  const cut = r3(at.src);
  const c = at.clip;
  const left: Clip = { ...c, out: cut, hits: within(c.hits, c.in, cut), sounds: within(c.sounds, c.in, cut), texts: within(c.texts, c.in, cut) };
  const right: Clip = { ...c, id: uid(), in: cut, transition: 'none', hits: within(c.hits, cut, c.out), sounds: within(c.sounds, cut, c.out), texts: within(c.texts, cut, c.out) };
  return { ...p, clips: p.clips.flatMap((x) => (x.id === c.id ? [left, right] : [x])) };
}

/** Nový začátek / konec střihu (vteřina původního videa). */
export function trim(p: Project, id: string, side: 'in' | 'out', src: number): Project {
  return {
    ...p,
    clips: p.clips.map((c) => {
      if (c.id !== id) return c;
      const max = p.medias[c.media]?.duration ?? c.out;
      const v = side === 'in' ? clamp(src, 0, c.out - MIN_CLIP) : clamp(src, c.in + MIN_CLIP, max);
      return { ...c, [side]: r3(v) };
    }),
  };
}

/** Skupina, do které střih patří (všechna id), nebo jen on sám. */
export function unitOf(p: Pick<Project, 'clips'>, id: string): string[] {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return [];
  return c.group ? p.clips.filter((x) => x.group === c.group).map((x) => x.id) : [id];
}

export function patchClips(p: Project, ids: readonly string[], patch: Partial<Clip>): Project {
  return { ...p, clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, ...patch } : c)) };
}

export function removeClips(p: Project, ids: readonly string[]): Project {
  return dropUnused({ ...p, clips: p.clips.filter((c) => !ids.includes(c.id)) });
}

/** Videa a hudba, které už projekt nepoužívá, pryč ze seznamu. */
export function dropUnused(p: Project): Project {
  const used = new Set([...p.clips.map((c) => c.media), ...(p.music ? [p.music.media] : [])]);
  return { ...p, medias: Object.fromEntries(Object.entries(p.medias).filter(([id]) => used.has(id))) };
}

/** Celky na ose: skupina se posouvá a kopíruje jako jeden kus. */
function units(p: Project): Clip[][] {
  const out: Clip[][] = [];
  for (const c of p.clips) {
    const last = out[out.length - 1];
    if (c.group && last?.[0].group === c.group) last.push(c);
    else out.push([c]);
  }
  return out;
}

/** Posune střih (nebo celou skupinu) o jedno místo. */
export function moveUnit(p: Project, id: string, dir: -1 | 1): Project {
  const list = units(p);
  const i = list.findIndex((u) => u.some((c) => c.id === id));
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return p;
  [list[i], list[j]] = [list[j], list[i]];
  return { ...p, clips: list.flat() };
}

/** Začátky celků (střih nebo skupina) - kam jde při přesouvání pustit. */
export function unitSpans(p: Project): { ids: string[]; start: number; end: number }[] {
  let t = 0;
  return units(p).map((u) => {
    const start = t;
    t += u.reduce((s, c) => s + clipSeconds(c), 0);
    return { ids: u.map((c) => c.id), start, end: t };
  });
}
/** Přesune střih (nebo celou skupinu) na místo `to` mezi ostatními celky (0 = úplně první). */
export function placeUnit(p: Project, id: string, to: number): Project {
  const list = units(p);
  const i = list.findIndex((u) => u.some((c) => c.id === id));
  if (i < 0 || clamp(to, 0, list.length - 1) === i) return p;
  const [u] = list.splice(i, 1);
  list.splice(clamp(to, 0, list.length), 0, u);
  return { ...p, clips: list.flat() };
}
/** Nejbližší začátek střihu před / za časem `t` (konec videa se počítá taky). */
export function nextCut(p: Pick<Project, 'clips'>, t: number, dir: -1 | 1): number {
  const marks = [...startsOf(p), totalSeconds(p)];
  // Kousek po začátku střihu "zpátky" vrátí na jeho začátek, podruhé až na ten předchozí.
  return dir > 0 ? (marks.find((m) => m > t + 0.05) ?? marks[marks.length - 1]) : ([...marks].reverse().find((m) => m < t - 0.25) ?? 0);
}

export function duplicate(p: Project, id: string): Project {
  const list = units(p);
  const i = list.findIndex((u) => u.some((c) => c.id === id));
  if (i < 0) return p;
  const group = list[i][0].group ? uid() : undefined;
  const copy = list[i].map((c) => ({ ...c, id: uid(), group, texts: c.texts.map((x) => ({ ...x, id: uid() })) }));
  return { ...p, clips: [...list.slice(0, i + 1), copy, ...list.slice(i + 1)].flat() };
}

/** Spojí střihy do skupiny (srovnají se za sebe na místo prvního z nich). */
export function group(p: Project, ids: readonly string[]): Project {
  const all = new Set(ids.flatMap((id) => unitOf(p, id)));
  if (all.size < 2) return p;
  const g = uid();
  const inside = p.clips.filter((c) => all.has(c.id)).map((c) => ({ ...c, group: g }));
  const first = p.clips.findIndex((c) => all.has(c.id));
  return { ...p, clips: [...p.clips.slice(0, first), ...inside, ...p.clips.slice(first).filter((c) => !all.has(c.id))] };
}
export function ungroup(p: Project, id: string): Project {
  const ids = unitOf(p, id);
  return { ...p, clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, group: undefined } : c)) };
}

/** Kontrola uloženého projektu (starší verze, poškozená data) - co nesedí, vypadne. */
export function sanitizeProject(raw: unknown): Project | null {
  const r = (raw && typeof raw === 'object' ? raw : null) as Project | null;
  if (!r || typeof r.id !== 'string' || !Array.isArray(r.clips) || !r.medias) return null;
  const base = newProject();
  const pick = <T,>(v: unknown, list: readonly T[], d: T) => (list.includes(v as T) ? (v as T) : d);
  const num = (v: unknown, d: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);
  const clips = r.clips.flatMap((c): Clip[] => {
    const m = r.medias[c?.media];
    if (!m || !(c.out - c.in >= MIN_CLIP / 2)) return [];
    const b = newClip(c.media, num(c.in, 0, 0, m.duration), num(c.out, m.duration, 0, m.duration));
    return [{
      ...b,
      id: typeof c.id === 'string' ? c.id : b.id,
      speed: num(c.speed, 1, 0.25, 4),
      volume: num(c.volume, 1, 0, 2),
      look: pick(c.look, LOOKS, 'none'),
      zoom: num(c.zoom, 1, 1, 3),
      push: c.push === true,
      x: num(c.x, 0.5, 0, 1),
      hits: (c.hits ?? []).filter((h) => HITS.includes(h.kind) && Number.isFinite(h.at)),
      sounds: (c.sounds ?? []).filter((s) => ALL_SOUNDS.includes(s.kind) && Number.isFinite(s.at)),
      texts: (c.texts ?? []).filter((x) => typeof x.text === 'string' && Number.isFinite(x.at)),
      transition: pick(c.transition, TRANSITIONS, 'none'),
      group: typeof c.group === 'string' ? c.group : undefined,
    }];
  });
  return { ...base, id: r.id, title: typeof r.title === 'string' ? r.title.slice(0, 100) : '', format: pick(r.format, FORMATS, '9:16'), fit: pick(r.fit, FITS, 'blur'), medias: r.medias, clips, music: r.music && r.medias[r.music.media] ? r.music : null, at: num(r.at, Date.now(), 0, 1e14) };
}
