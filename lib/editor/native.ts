/**
 * Kine Editor uvnitř appky Kine Clipper pro Android (WebView): seznam klipů z telefonu, jejich soubory
 * a uložení hotového videa do Galerie. V obyčejném prohlížeči nic z toho není (`native()` = null).
 */
type Bridge = {
  /** JSON: [{ id, title, durationMs, width, height }] */
  clips(): string;
  /** Přihlášení z appky (jen pro Kine AI); prázdné = nepřihlášený. */
  token(): string;
  begin(): boolean;
  chunk(base64: string): boolean;
  /** Uloží video do Galerie a mezi klipy appky; true = hotovo. */
  finish(title: string, durationMs: number, width: number, height: number): boolean;
  abort(): void;
  share(): void;
  close(): void;
};
export type NativeClip = { id: string; title: string; durationMs: number; width: number; height: number };

export const native = (): Bridge | null => (typeof window === 'undefined' ? null : ((window as unknown as { KineApp?: Bridge }).KineApp ?? null));

export function nativeClips(): NativeClip[] {
  try {
    const list = JSON.parse(native()?.clips() ?? '[]') as NativeClip[];
    return Array.isArray(list) ? list.filter((c) => c && typeof c.id === 'string') : [];
  } catch {
    return [];
  }
}
/** Soubor klipu: appka tuhle adresu vyřídí sama, na server nejde. */
export async function nativeClipFile(c: NativeClip): Promise<File> {
  const res = await fetch(`/__kine/clip/${encodeURIComponent(c.id)}`);
  if (!res.ok) throw new Error('missing-media');
  return new File([await res.blob()], `${c.title || 'clip'}.mp4`, { type: 'video/mp4' });
}
export const nativeThumb = (c: NativeClip) => `/__kine/thumb/${encodeURIComponent(c.id)}`;

/** Hotové video do appky po kouscích (most umí jen text). */
export async function nativeSave(blob: Blob, title: string, seconds: number, width: number, height: number): Promise<boolean> {
  const app = native();
  if (!app || !app.begin()) return false;
  const size = 768 * 1024;
  for (let at = 0; at < blob.size; at += size) {
    const bytes = new Uint8Array(await blob.slice(at, at + size).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    if (!app.chunk(btoa(s))) {
      app.abort();
      return false;
    }
  }
  return app.finish(title, Math.round(seconds * 1000), width, height);
}
