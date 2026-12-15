/**
 * Hudba v cloudu (Klipy Plus): vlastní písničky hráče uložené na Kine, ať je má Kine Clipper
 * po ruce na každém počítači. Soubory leží v soukromém úložišti "sounds" - čte je jen jejich
 * majitel přes krátce platnou podepsanou adresu, kterou vydá /api/desktop/sounds.
 * Nikde na Kine se nezveřejňují a nikomu dalšímu se nepředávají.
 */
export const SOUNDS_BUCKET = 'sounds';
/** Jedna písnička nejvýš 20 MB, nejvýš 30 písniček, dohromady nejvýš 300 MB na účet. */
export const SOUND_MAX_BYTES = 20 * 1024 * 1024;
export const SOUND_MAX_COUNT = 30;
export const SOUND_MAX_TOTAL_BYTES = 300 * 1024 * 1024;

export const SOUND_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
};

/** Přípona souboru (malými), jen když jde o podporovaný zvuk; jinak null. */
export function soundExt(name: unknown): string | null {
  const m = /\.([a-z0-9]{2,5})$/i.exec(typeof name === 'string' ? name.trim() : '');
  const ext = m ? m[1].toLowerCase() : '';
  return ext in SOUND_TYPES ? ext : null;
}

/** Název k zobrazení: bez cest a řídicích znaků, nejvýš 120 znaků. */
export function soundName(name: unknown): string {
  const raw = typeof name === 'string' ? name : '';
  const base = raw.split(/[\\/]/).pop() ?? '';
  return base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
}

export type SoundRequest = { name: string; ext: string; sizeBytes: number; durationSeconds: number | null };

/** Požadavek na nahrání: platný název se zvukovou příponou a velikost do limitu; jinak null. */
export function sanitizeSoundRequest(raw: unknown): SoundRequest | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = soundName(r.name);
  const ext = soundExt(name);
  const size = Math.round(Number(r.sizeBytes));
  if (!name || !ext || !Number.isFinite(size) || size <= 0 || size > SOUND_MAX_BYTES) return null;
  const d = Number(r.durationSeconds);
  return { name, ext, sizeBytes: size, durationSeconds: Number.isFinite(d) && d > 0 && d < 6 * 3600 ? Math.round(d * 100) / 100 : null };
}

/** Vejde se další písnička? (počet i celková velikost) */
export function soundFits(existing: { sizeBytes: number }[], sizeBytes: number): 'ok' | 'count' | 'total' {
  if (existing.length >= SOUND_MAX_COUNT) return 'count';
  const total = existing.reduce((sum, s) => sum + Math.max(0, s.sizeBytes), 0);
  return total + sizeBytes > SOUND_MAX_TOTAL_BYTES ? 'total' : 'ok';
}

/** Cesta v úložišti: složka účtu / id.přípona - název od hráče se do cesty nedostane. */
export function soundPath(userId: string, id: string, ext: string): string {
  return `${userId}/${id}.${ext}`;
}
