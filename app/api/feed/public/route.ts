import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { mergeCandidates } from '@/lib/homeRecommendation';
import { FIRST_PAGE, commonCandidateQueries, isMissingColumn, pageQuery, type PublicFeed } from '@/lib/publicFeed';

export const dynamic = 'force-dynamic';

/**
 * Společná část hlavní stránky pro všechny (lib/publicFeed.ts), minutu v mezipaměti Vercelu.
 * Schválně s veřejným klíčem (ne service role): databáze vrátí jen to, co smí vidět kdokoli.
 */
export async function GET() {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const cutoff = new Date().toISOString();
  const load = async (rank: boolean) => Promise.all([pageQuery(db, 0, FIRST_PAGE, cutoff, rank), ...commonCandidateQueries(db, cutoff, rank)]);
  let rank = true;
  let results = await load(rank);
  if (results.some((r) => isMissingColumn(r.error))) {
    rank = false;
    results = await load(rank);
  }
  const [page, ...rest] = results;
  if (page.error) {
    console.error('Kine: /api/feed/public', page.error.message);
    return NextResponse.json({ error: 'Videa se teď nepodařilo načíst.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const body: PublicFeed = { cutoff, rank, page: page.data ?? [], candidates: mergeCandidates(rest.map((r) => (r.error ? null : (r.data as any[])))) };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=120' } });
}
