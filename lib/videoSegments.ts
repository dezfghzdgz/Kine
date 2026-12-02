/**
 * Úseky videa, které tvůrce označí: placená propagace (sponzor) a úvod.
 *
 *  - Placená propagace: každý divák vidí štítek „Placená propagace“
 *    (a na začátku videa upozornění, že ji video obsahuje). Kine Plus ji
 *    může přeskočit - tlačítkem, nebo automaticky (volba v Nastavení ->
 *    Přehrávání, platí pro zařízení).
 *  - Úvod: „Přeskočit úvod“ pro všechny (jako na Netflixu).
 *
 * Sloupec videos.video_segments (supabase-migration-placena-propagace.sql),
 * pole [{ kind, start, end }] v sekundách. Čistá logika bez Reactu - má test.
 */

export type SegmentKind = 'sponsor' | 'intro';
export const SEGMENT_KINDS: readonly SegmentKind[] = ['sponsor', 'intro'];

export type VideoSegment = { kind: SegmentKind; start: number; end: number };

/** Nejvíc úseků u jednoho videa. */
export const MAX_SEGMENTS = 12;
/** Nejkratší úsek (s) - kratší nemá smysl přeskakovat. */
export const MIN_SEGMENT_SECONDS = 2;
/** Konec úseku se nebere úplně do posledního zlomku - přeskok těsně před koncem by jen cukl. */
const END_MARGIN = 0.4;
/** Úvod může být jen na začátku videa (nejvýš prvních 10 minut). */
const INTRO_MAX_START = 600;

/**
 * Srovná úseky od klienta nebo z databáze: jen známé druhy a čísla,
 * začátek >= 0, aspoň 2 s, uvnitř délky videu (je-li známá), seřazené,
 * bez překryvů (stejný druh se slije), nejvýš 12. Rozbité položky pryč.
 */
export function sanitizeSegments(raw: unknown, durationSeconds?: number | null): VideoSegment[] {
  if (!Array.isArray(raw)) return [];
  const duration = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : null;
  const items: VideoSegment[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const kind = SEGMENT_KINDS.includes(r.kind as SegmentKind) ? (r.kind as SegmentKind) : null;
    let start = typeof r.start === 'number' && Number.isFinite(r.start) ? Math.max(0, r.start) : null;
    let end = typeof r.end === 'number' && Number.isFinite(r.end) ? r.end : null;
    if (!kind || start === null || end === null) continue;
    if (duration !== null) {
      end = Math.min(end, duration);
      start = Math.min(start, duration);
    }
    start = Math.round(start * 10) / 10;
    end = Math.round(end * 10) / 10;
    if (end - start < MIN_SEGMENT_SECONDS) continue;
    if (kind === 'intro' && start > INTRO_MAX_START) continue;
    items.push({ kind, start, end });
  }
  items.sort((a, b) => a.start - b.start || a.end - b.end);
  const out: VideoSegment[] = [];
  for (const seg of items) {
    const prev = out[out.length - 1];
    if (prev && seg.start < prev.end) {
      // Překryv: stejný druh se spojí, jiný se ořízne až za předchozí.
      if (prev.kind === seg.kind) {
        prev.end = Math.max(prev.end, seg.end);
        continue;
      }
      const start = prev.end;
      if (seg.end - start < MIN_SEGMENT_SECONDS) continue;
      out.push({ ...seg, start });
    } else {
      out.push({ ...seg });
    }
    if (out.length >= MAX_SEGMENTS) break;
  }
  // Úvod nejvýš jeden (první).
  let introSeen = false;
  return out.filter((s) => {
    if (s.kind !== 'intro') return true;
    if (introSeen) return false;
    introSeen = true;
    return true;
  });
}

/** Úsek, ve kterém video právě je (a ještě má smysl ho přeskočit); jinak null. */
export function segmentAt(segments: readonly VideoSegment[], seconds: number): VideoSegment | null {
  if (!Number.isFinite(seconds)) return null;
  for (const s of segments) {
    if (seconds >= s.start && seconds < s.end - END_MARGIN) return s;
  }
  return null;
}

/** Kam skočit při přeskočení úseku (navazující úseky se přeskočí naráz). */
export function skipTarget(segments: readonly VideoSegment[], segment: VideoSegment): number {
  let end = segment.end;
  for (const s of segments) {
    if (s.kind === segment.kind && s.start <= end + 0.5 && s.end > end) end = s.end;
  }
  return end;
}

/** Jak divák s Kine Plus chce placenou propagaci přeskakovat (pamatuje se v prohlížeči). */
export type SponsorSkipPref = 'button' | 'auto';
export const SPONSOR_SKIP_KEY = 'kine-sponsor-skip';
export const SPONSOR_SKIP_EVENT = 'kine-sponsor-skip';

export function readSponsorSkipPref(): SponsorSkipPref {
  try {
    return localStorage.getItem(SPONSOR_SKIP_KEY) === 'auto' ? 'auto' : 'button';
  } catch {
    return 'button';
  }
}

export function saveSponsorSkipPref(pref: SponsorSkipPref): void {
  try {
    localStorage.setItem(SPONSOR_SKIP_KEY, pref);
  } catch {
    // soukromé okno - platí jen do obnovení stránky
  }
  try {
    window.dispatchEvent(new CustomEvent(SPONSOR_SKIP_EVENT, { detail: pref }));
  } catch {
    // mimo prohlížeč
  }
}

/**
 * Co ukázat v daném úseku:
 *  - 'auto'   přeskočit hned (Kine Plus s automatikou, ne po „Vrátit“),
 *  - 'button' tlačítko Přeskočit (Kine Plus u propagace, kdokoli u úvodu),
 *  - 'label'  jen štítek „Placená propagace“ (bez Kine Plus),
 *  - 'none'   nic (úsek, který divák sám vrátil, aby ho viděl).
 */
export type SegmentAction = 'auto' | 'button' | 'label' | 'none';
export function segmentAction(segment: VideoSegment | null, opts: { kinePlus: boolean; pref: SponsorSkipPref; dismissed: boolean }): SegmentAction {
  if (!segment) return 'none';
  if (segment.kind === 'intro') return opts.dismissed ? 'none' : 'button';
  if (!opts.kinePlus) return 'label';
  if (opts.dismissed) return 'label';
  return opts.pref === 'auto' ? 'auto' : 'button';
}

/** „1:05“ / „1:02:03“ / „75“ -> sekundy; nesmysl -> null. */
export function parseClock(text: string): number | null {
  const t = String(text ?? '').trim();
  if (!t) return null;
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d))?$/.exec(t);
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const min = Number(m[2]);
  const s = Number(m[3]);
  if (s >= 60 || (m[1] && min >= 60)) return null;
  return h * 3600 + min * 60 + s + (m[4] ? Number(m[4]) / 10 : 0);
}

/** 65 -> „1:05“, 3723 -> „1:02:03“. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** Celková délka placené propagace (s) - do upozornění pro diváka. */
export function sponsorSeconds(segments: readonly VideoSegment[]): number {
  return segments.filter((s) => s.kind === 'sponsor').reduce((sum, s) => sum + (s.end - s.start), 0);
}

/** Řádek v editoru (Upravit / Nahrát): časy jako text, jak je tvůrce píše. */
export type SegmentRow = { kind: SegmentKind; start: string; end: string };

export function segmentsToRows(segments: readonly VideoSegment[]): SegmentRow[] {
  return segments.map((s) => ({ kind: s.kind, start: formatClock(s.start), end: formatClock(s.end) }));
}

export type SegmentProblem = 'time' | 'order' | 'short' | 'intro-late' | 'too-many';

/**
 * Řádky z editoru -> úseky k uložení. Prázdné řádky se vynechají; první
 * chybný řádek vrátí problém (okno ukáže, který a proč) a nic se neuloží.
 */
export function rowsToSegments(rows: readonly SegmentRow[], durationSeconds?: number | null): { segments: VideoSegment[]; problem: SegmentProblem | null; row: number | null } {
  const filled = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.start.trim() || r.end.trim());
  if (filled.length > MAX_SEGMENTS) return { segments: [], problem: 'too-many', row: MAX_SEGMENTS };
  const parsed: VideoSegment[] = [];
  for (const { r, i } of filled) {
    const start = parseClock(r.start);
    const end = parseClock(r.end);
    if (start === null || end === null) return { segments: [], problem: 'time', row: i };
    if (end <= start) return { segments: [], problem: 'order', row: i };
    if (end - start < MIN_SEGMENT_SECONDS) return { segments: [], problem: 'short', row: i };
    if (r.kind === 'intro' && start > INTRO_MAX_START) return { segments: [], problem: 'intro-late', row: i };
    parsed.push({ kind: r.kind, start, end });
  }
  return { segments: sanitizeSegments(parsed, durationSeconds), problem: null, row: null };
}
