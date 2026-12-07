import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { deleteSamples, desktopUserId, kineAiState, loadConsent, publicState, saveConsent } from '@/lib/kineAiServer';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

/**
 * Kine AI a sdílení dat pro zlepšování AI - stav a souhlas hráče (appka Kine Clipper).
 *
 * GET    stav: potvrzený věk, sdílení dat, jestli Kine AI běží a jestli ji hráč smí použít.
 * POST   { adult?: boolean, share?: boolean } - potvrzení věku a zapnutí / vypnutí sdílení.
 * DELETE vypne sdílení a smaže všechny vzorky hráče (odvolání souhlasu a výmaz jedním krokem).
 *
 * Sdílení je dobrovolné: klipování, titulky i sestřih v počítači fungují bez něj. Zdarma je jen
 * "vstupenkou" ke Kine AI; kdo má Klipy Plus, sdílet nemusí (lib/kineAi.ts -> kineAiAccess).
 */
export async function GET(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return NextResponse.json({ error: 'Musíš být přihlášený.', code: 'login' }, { status: 401, headers: noStore });
  if (!allowRequest(`ai-consent-get:${userId}`, 30, 60_000)) return tooManyRequests(30);
  return NextResponse.json(publicState(await kineAiState(userId)), { headers: noStore });
}

export async function POST(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return NextResponse.json({ error: 'Musíš být přihlášený.', code: 'login' }, { status: 401, headers: noStore });
  if (!allowRequest(`ai-consent:${userId}`, 10, 60_000)) return tooManyRequests(30);
  const body = (await req.json().catch(() => null)) as { adult?: unknown; share?: unknown } | null;
  if (!body || (typeof body.adult !== 'boolean' && typeof body.share !== 'boolean')) return NextResponse.json({ error: 'Chybí adult nebo share.', code: 'bad-request' }, { status: 400, headers: noStore });
  const current = await loadConsent(userId);
  if (!current.ready) return NextResponse.json({ error: 'Kine AI ještě není připravená.', code: 'not-ready' }, { status: 503, headers: noStore });
  const adult = typeof body.adult === 'boolean' ? body.adult : current.adult;
  // Sdílet data smí jen ten, kdo potvrdil věk - bez něj se sdílení nezapne (a vypne, když věk odvolá).
  const share = adult && (typeof body.share === 'boolean' ? body.share : current.share);
  if (!(await saveConsent(userId, { adult, share }))) return NextResponse.json({ error: 'Nepodařilo se uložit.', code: 'save-failed' }, { status: 500, headers: noStore });
  return NextResponse.json(publicState(await kineAiState(userId)), { headers: noStore });
}

export async function DELETE(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return NextResponse.json({ error: 'Musíš být přihlášený.', code: 'login' }, { status: 401, headers: noStore });
  if (!allowRequest(`ai-consent-delete:${userId}`, 3, 60_000)) return tooManyRequests(60);
  const current = await loadConsent(userId);
  if (!current.ready) return NextResponse.json({ error: 'Kine AI ještě není připravená.', code: 'not-ready' }, { status: 503, headers: noStore });
  if (!(await saveConsent(userId, { adult: current.adult, share: false }))) return NextResponse.json({ error: 'Nepodařilo se uložit.', code: 'save-failed' }, { status: 500, headers: noStore });
  const deleted = await deleteSamples(userId);
  return NextResponse.json({ ...publicState(await kineAiState(userId)), deleted }, { headers: noStore });
}
