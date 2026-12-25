import { MetadataRoute } from 'next';
import { supabaseServerCached } from '@/lib/supabaseServer';
import { SITE_URL } from '@/lib/linkPreview';
import { ownerHidden } from '@/lib/publicVideo';

// Tenhle soubor appka automaticky promění na /sitemap.xml - je to seznam
// všech stránek appky, ať appka vyhledávačů ví, co všechno na appce
// zaindexovat (kromě toho, na co narazí sama procházením odkazů).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = SITE_URL;

  const staticRoutes = ['', '/explore', '/streams', '/about', '/login', '/signup', '/terms', '/privacy', '/rules', '/copyright', '/download', '/clipper', '/editor', '/plus', '/supporters'].map((path) => ({
    url: `${baseUrl}${path}`,
    lastModified: new Date(),
  }));

  // Mapa webu se obnoví nejvýš jednou za hodinu (dřív jen při nasazení).
  const released = `scheduled_at.is.null,scheduled_at.lte.${new Date().toISOString()},is_premiere.eq.true`;
  const videoQuery = (fields: string) =>
    supabaseServerCached(3600)
      .from('videos')
      .select(fields)
      .eq('status', 'ready')
      .eq('visibility', 'public')
      // Naplánované video do mapy webu až po vydání (premiéra s odpočtem hned).
      .or(released)
      .order('created_at', { ascending: false })
      .limit(500);
  let videosRes = await videoQuery('id, created_at, profiles!videos_owner_id_fkey(is_banned, is_shadow_banned)');
  // Databáze bez sloupců o blokaci (odpověděla chybou s kódem): bez nich, jako dřív.
  if (videosRes.error && (videosRes.error as { code?: string }).code) videosRes = await videoQuery('id, created_at');
  // Videa zablokovaného tvůrce do mapy webu nepatří (čte se tu bez RLS, které je ostatním schová).
  const videos = ((videosRes.data ?? []) as unknown as { id: string; created_at: string; profiles?: unknown }[]).filter(
    (v) => !ownerHidden((Array.isArray(v.profiles) ? v.profiles[0] : v.profiles) as Parameters<typeof ownerHidden>[0])
  );

  const videoRoutes = videos.map((v) => ({
    url: `${baseUrl}/watch/${v.id}`,
    lastModified: new Date(v.created_at),
  }));

  // Zablokované kanály do mapy webu nepatří; nejnovější napřed (bez řazení vracela databáze
  // náhodných 500). Databáze bez sloupců o blokaci: postaru.
  let { data: channels, error: channelsError } = await supabaseServerCached(3600)
    .from('profiles')
    .select('id, created_at')
    .not('is_banned', 'is', true)
    .not('is_shadow_banned', 'is', true)
    .order('created_at', { ascending: false })
    .limit(500);
  if (channelsError && (channelsError as { code?: string }).code) {
    ({ data: channels } = await supabaseServerCached(3600).from('profiles').select('id, created_at').order('created_at', { ascending: false }).limit(500));
  }

  const channelRoutes = (channels ?? []).map((c) => ({
    url: `${baseUrl}/channel/${c.id}`,
    lastModified: new Date(c.created_at),
  }));

  return [...staticRoutes, ...videoRoutes, ...channelRoutes];
}
