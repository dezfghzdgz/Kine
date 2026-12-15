import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabaseServer';
import { desktopUserId } from '@/lib/kineAiServer';
import { isAdminUser, isMissingTable } from '@/lib/apiUser';
import { hasClipsPlus } from '@/lib/plus';
import { SOUNDS_BUCKET, SOUND_MAX_BYTES, SOUND_MAX_COUNT, SOUND_MAX_TOTAL_BYTES, sanitizeSoundRequest, soundExt, soundFits, soundPath } from '@/lib/sounds';

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status, headers: noStore });
const limits = { maxBytes: SOUND_MAX_BYTES, maxCount: SOUND_MAX_COUNT, maxTotalBytes: SOUND_MAX_TOTAL_BYTES };

type Row = { id: string; name: string; path: string; size_bytes: number; duration_seconds: number | null; ready: boolean; created_at: string };

async function isPlus(userId: string): Promise<boolean> {
  const [{ data }, admin] = await Promise.all([
    supabaseServer.from('profiles').select('plan, plan_until').eq('id', userId).maybeSingle(),
    isAdminUser(userId).catch(() => false),
  ]);
  const p = data as { plan?: string | null; plan_until?: string | null } | null;
  return admin || hasClipsPlus(p?.plan, p?.plan_until);
}

async function rowsOf(userId: string): Promise<{ rows: Row[]; missing: boolean; failed: boolean }> {
  const { data, error } = await supabaseServer.from('sound_library').select('id, name, path, size_bytes, duration_seconds, ready, created_at').eq('user_id', userId).order('created_at', { ascending: false });
  if (error) return { rows: [], missing: isMissingTable(error), failed: true };
  return { rows: (data ?? []) as Row[], missing: false, failed: false };
}

const publicRow = (r: Row) => ({ id: r.id, name: r.name, sizeBytes: Number(r.size_bytes) || 0, durationSeconds: r.duration_seconds === null ? null : Number(r.duration_seconds) });

/**
 * Hudba v cloudu pro Kine Clipper (lib/sounds.ts). Vše jen pro přihlášeného majitele.
 *  GET            seznam nahraných písniček (+ limity, jestli má Klipy Plus)
 *  GET ?id=       krátce platná adresa ke stažení jedné písničky
 *  POST           chci nahrát: vrátí podepsanou adresu, na kterou appka soubor pošle sama
 *  PATCH          nahráno: server ověří, že soubor v úložišti je, a písničku ukáže v seznamu
 *  DELETE ?id=    smazat písničku (soubor i záznam)
 * Nahrávat smí jen Klipy Plus; stáhnout a smazat své písničky může i ten, komu Plus skončilo.
 */
export async function GET(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`sounds-get:${userId}`, 60, 60_000)) return tooManyRequests(20);
  const { rows, missing, failed } = await rowsOf(userId);
  if (failed) return fail(503, missing ? 'not-ready' : 'unavailable', 'Hudba v cloudu teď není dostupná.');
  const id = req.nextUrl.searchParams.get('id');
  if (id) {
    const row = rows.find((r) => r.id === id && r.ready);
    if (!row) return fail(404, 'not-found', 'Písnička nenalezena.');
    const { data, error } = await supabaseServer.storage.from(SOUNDS_BUCKET).createSignedUrl(row.path, 120);
    if (error || !data?.signedUrl) return fail(502, 'storage', 'Písničku se nepodařilo připravit ke stažení.');
    return NextResponse.json({ ...publicRow(row), ext: soundExt(row.path), url: data.signedUrl }, { headers: noStore });
  }
  return NextResponse.json({ sounds: rows.filter((r) => r.ready).map(publicRow), limits, plus: await isPlus(userId) }, { headers: noStore });
}

export async function POST(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`sounds-post:${userId}`, 12, 60_000)) return tooManyRequests(30);
  if (!(await isPlus(userId))) return fail(403, 'plus', 'Hudba v cloudu je součást Klipy Plus.');
  const wanted = sanitizeSoundRequest(await req.json().catch(() => null));
  if (!wanted) return fail(400, 'bad-request', 'Soubor není podporovaný zvuk nebo je větší než 20 MB.');
  const { rows, missing, failed } = await rowsOf(userId);
  if (failed) return fail(503, missing ? 'not-ready' : 'unavailable', 'Hudba v cloudu teď není dostupná.');
  // Nedokončená nahrání starší než hodinu uklidit (soubor i záznam), ať nezabírají místo v limitu.
  const stale = rows.filter((r) => !r.ready && Date.now() - new Date(r.created_at).getTime() > 60 * 60 * 1000);
  if (stale.length > 0) {
    await supabaseServer.storage.from(SOUNDS_BUCKET).remove(stale.map((r) => r.path));
    await supabaseServer.from('sound_library').delete().in('id', stale.map((r) => r.id)).eq('user_id', userId);
  }
  const live = rows.filter((r) => !stale.includes(r));
  const fits = soundFits(live.map((r) => ({ sizeBytes: Number(r.size_bytes) || 0 })), wanted.sizeBytes);
  if (fits !== 'ok') return fail(409, fits === 'count' ? 'limit-count' : 'limit-total', 'Knihovna hudby v cloudu je plná - něco smaž.');

  const id = crypto.randomUUID();
  const path = soundPath(userId, id, wanted.ext);
  const created = await supabaseServer.from('sound_library').insert({ id, user_id: userId, name: wanted.name, path, size_bytes: wanted.sizeBytes, duration_seconds: wanted.durationSeconds, ready: false });
  if (created.error) return fail(500, 'save-failed', 'Písničku se nepodařilo uložit.');
  const { data, error } = await supabaseServer.storage.from(SOUNDS_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) {
    await supabaseServer.from('sound_library').delete().eq('id', id).eq('user_id', userId);
    return fail(502, 'storage', 'Nahrání se nepodařilo připravit.');
  }
  return NextResponse.json({ id, upload: { url: data.signedUrl } }, { headers: noStore });
}

export async function PATCH(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`sounds-patch:${userId}`, 20, 60_000)) return tooManyRequests(30);
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  const { rows } = await rowsOf(userId);
  const row = rows.find((r) => r.id === id);
  if (!row) return fail(404, 'not-found', 'Písnička nenalezena.');
  // Soubor opravdu dorazil a není větší, než appka ohlásila (limit hlídá i úložiště).
  const folder = row.path.slice(0, row.path.lastIndexOf('/'));
  const file = row.path.slice(row.path.lastIndexOf('/') + 1);
  const { data } = await supabaseServer.storage.from(SOUNDS_BUCKET).list(folder, { search: file, limit: 5 });
  const found = (data ?? []).find((f) => f.name === file);
  const size = Number((found?.metadata as { size?: number } | null)?.size ?? 0);
  if (!found || size <= 0 || size > SOUND_MAX_BYTES) {
    await supabaseServer.storage.from(SOUNDS_BUCKET).remove([row.path]);
    await supabaseServer.from('sound_library').delete().eq('id', row.id).eq('user_id', userId);
    return fail(409, 'upload-missing', 'Soubor se nenahrál celý - zkus to znovu.');
  }
  await supabaseServer.from('sound_library').update({ ready: true, size_bytes: size }).eq('id', row.id).eq('user_id', userId);
  return NextResponse.json({ ...publicRow({ ...row, size_bytes: size }) }, { headers: noStore });
}

export async function DELETE(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`sounds-delete:${userId}`, 30, 60_000)) return tooManyRequests(30);
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const { rows } = await rowsOf(userId);
  const row = rows.find((r) => r.id === id);
  if (!row) return fail(404, 'not-found', 'Písnička nenalezena.');
  await supabaseServer.storage.from(SOUNDS_BUCKET).remove([row.path]);
  const { error } = await supabaseServer.from('sound_library').delete().eq('id', row.id).eq('user_id', userId);
  if (error) return fail(500, 'delete-failed', 'Písničku se nepodařilo smazat.');
  return NextResponse.json({ ok: true }, { headers: noStore });
}
