import type { Metadata } from 'next';
import { supabaseServerCached } from '@/lib/supabaseServer';
import { SITE_URL, shorten } from '@/lib/linkPreview';
import { postImages } from '@/lib/posts';

export const revalidate = 300;

/**
 * Náhled odkazu na příspěvek (Discord, X...): kdo, text a první fotka.
 * Příspěvky jsou veřejné (stejně jako na kanálu); zablokovaný kanál nic neukáže
 * a příspěvek jen pro členy jen jméno kanálu (bez textu a fotek).
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  // Titulek { absolute }: šablona webu ('%s | Kine') by k němu jinak přidala Kine podruhé.
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { title: { absolute: 'Kine' } };
  // Metadata postu smí být až 5 minut stará (revalidate výše) - API cesty čtou vždy čerstvě.
  const client = supabaseServerCached(300);
  let { data: post, error } = await client
    .from('posts')
    .select('*, profiles!posts_owner_id_fkey(username, display_name, is_banned, is_shadow_banned)')
    .eq('id', id)
    .maybeSingle();
  // Databáze bez sloupce is_shadow_banned (odpověděla chybou s kódem): bez něj, jako dřív.
  if (error && (error as { code?: string }).code) {
    ({ data: post } = (await client.from('posts').select('*, profiles!posts_owner_id_fkey(username, display_name, is_banned)').eq('id', id).maybeSingle()) as any);
  }
  const author = (post as any)?.profiles;
  // Zablokovaný i skrytě zablokovaný kanál: nic (čte se tu bez RLS) - jako u videí a kanálu.
  if (!post || author?.is_banned || author?.is_shadow_banned) return { title: { absolute: 'Kine' }, robots: { index: false, follow: false } };
  const name = author?.display_name || author?.username || 'Kine';
  // Příspěvek jen pro členy: náhled odkazu nesmí prozradit text ani fotky (čte se tu bez RLS).
  if ((post as any).members_only) {
    return { title: { absolute: `${name} · Kine` }, robots: { index: false, follow: false }, openGraph: { type: 'article', title: `${name} · Kine`, siteName: 'Kine' } };
  }
  const text = shorten(post.content) ?? (post.type === 'poll' ? (post.poll_options ?? []).map((o: any) => o?.text).filter(Boolean).join(' · ') : null);
  const image = postImages(post)[0];
  const url = `${SITE_URL}/post/${post.id}`;
  return {
    title: { absolute: `${name} · Kine` },
    description: text ?? undefined,
    alternates: { canonical: url },
    openGraph: { type: 'article', title: `${name} · Kine`, description: text ?? undefined, url, siteName: 'Kine', images: image ? [{ url: image }] : undefined },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: `${name} · Kine`, description: text ?? undefined, images: image ? [image] : undefined },
  };
}

export default function PostLayout({ children }: { children: React.ReactNode }) {
  return children;
}
