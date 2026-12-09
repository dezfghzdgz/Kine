import { NextResponse } from 'next/server';
import { SITE_URL } from '@/lib/linkPreview';
import { enforcedDesktopMinVersion } from '@/lib/desktopGate';
import { kineAiChains, kineAiDrawConfig } from '@/lib/kineAi';

/**
 * Konfigurace pro appku Kine do PC (kine-desktop).
 *
 * Appka nemá nic zadrátovaného: při startu si odsud vezme adresu
 * Supabase a veřejný "anon" klíč - ten samý, který má každý návštěvník
 * webu v JavaScriptu, žádné tajemství. Díky tomu se dá appka přepnout
 * na jinou instalaci Kine (vývoj na localhostu) bez nové verze a klíče
 * jdou kdykoliv vyměnit na jednom místě.
 */
// Vždy živě - hodnoty se berou z prostředí serveru, ne z doby sestavení.
export const dynamic = 'force-dynamic';

export async function GET() {
  const chains = kineAiChains(process.env);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: 'Supabase není nakonfigurovaná.' }, { status: 500 });
  }
  return NextResponse.json(
    {
      supabaseUrl,
      supabaseAnonKey,
      siteUrl: SITE_URL,
      // Nejstarší verze appky, která smí na Kine nahrávat a vysílat (lib/desktopGate.ts) -
      // jen když je požadovaná verze už vydaná. Appka od 0.11.0 podle toho sama
      // řekne "aktualizuj" (starší verze hodnotu ignorují, odmítne je server).
      minDesktopVersion: (await enforcedDesktopMinVersion()) ?? '0.1.0',
      // Je Kine AI zapojená (klíč poskytovatele AI ve Vercelu)? Appka ji podle toho nabízí nebo píše "připravuje se".
      kineAi: chains.plan.length > 0,
      // Kine AI Pro (video se zvukem) - Gemini nebo video model přes OpenRouter.
      kineAiPro: chains.watch.length > 0,
      // Dokreslení do zastaveného snímku (obrázkový model Gemini) - Kine Clipper 0.26.0.
      kineAiDraw: !!kineAiDrawConfig(process.env),
    },
    {
      headers: { 'Access-Control-Allow-Origin': '*' },
    }
  );
}
