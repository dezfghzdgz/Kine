'use client';

import { Suspense, useEffect, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { useWatchProgress } from '@/lib/useWatchProgress';
import { useSearchParams } from 'next/navigation';
import { filterBySearch } from '@/lib/searchScope';
import ScopedSearchEmpty from '@/components/ScopedSearchEmpty';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '@/lib/supabaseClient';
import VerifiedBadge from '@/components/VerifiedBadge';
import PostCard from '@/components/PostCard';
import { buildVideoBlocks } from '@/lib/videoBlocks';
import VideoCard from '@/components/VideoCard';
import ProfileImage from '@/components/ProfileImage';
import { isHiddenScheduled, visibleNowFilter } from '@/lib/scheduling';
import { filterHidden, loadHiddenContent, NOTHING_HIDDEN } from '@/lib/hiddenContent';

function SubscriptionsPageInner() {
  const { t } = useLanguage();
  const searchParams = useSearchParams();
  const query = searchParams.get('q')?.toLowerCase() ?? '';
  // Hledání v knihovně (pole nahoře) - lib/searchScope.ts; původní text pro hlášku „nic tu není“.
  const rawQuery = searchParams.get('q') ?? '';
  const [channels, setChannels] = useState<any[]>([]);
  const [videos, setVideos] = useState<any[]>([]);
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const watchProgress = useWatchProgress(videos.map((v: any) => v.id));
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      setLoading(false);
      return;
    }
    setUserId(authData.user.id);

    const { data: subs } = await supabase
      .from('subscriptions')
      .select('channel_id, profiles!subscriptions_channel_id_fkey(id, username, display_name, avatar_url, verification_tier)')
      .eq('subscriber_id', authData.user.id);

    const channelList = (subs ?? []).map((s: any) => s.profiles).filter(Boolean);
    setChannels(channelList);

    // Shadow-bannovaný tvůrce zůstává v seznamu odběrů (výše), ale jeho
    // videa/posty se v samotném feedu nezobrazí.
    // Shadow ban schovává videa už databáze (restriktivní politika na
    // tabulce videos), takže se tu nefiltruje nic - a hlavně se sem
    // netahá sloupec, který by prozradil, kdo ho má.
    const channelIds = channelList.map((c: any) => c.id);
    if (channelIds.length > 0) {
      const [{ data: videoData }, { data: postData }, hidden] = await Promise.all([
        supabase
          .from('videos')
          // scheduled_at + is_premiere: naplánované video (ne premiéra) sem do času zveřejnění
          // nepatří - dřív ho odběratelé viděli (název i náhled) dřív, než ho tvůrce vydal.
          .select('id, owner_id, title, thumbnail_url, views, width, height, duration_seconds, created_at, scheduled_at, is_premiere, cloudflare_video_id, profiles!videos_owner_id_fkey(username, display_name, avatar_url)')
          .in('owner_id', channelIds)
          .eq('status', 'ready')
          .eq('visibility', 'public')
          .or(visibleNowFilter())
          .order('created_at', { ascending: false })
          .limit(48),
        supabase
          .from('posts')
          .select('*, profiles!posts_owner_id_fkey(id, username, display_name, avatar_url, verification_tier)')
          .in('owner_id', channelIds)
          .order('created_at', { ascending: false })
          .limit(48),
        loadHiddenContent(authData.user.id).catch(() => NOTHING_HIDDEN),
      ]);
      // Pojistka i v prohlížeči (databáze to hlídá taky). "Nezajímá mě" u konkrétního videa
      // platí i tady; "Nedoporučovat kanál" ne - odběr si divák vybral sám.
      const now = Date.now();
      const released = (videoData ?? []).filter((v: any) => !isHiddenScheduled(v, now));
      setVideos(filterHidden(released, { videoIds: hidden.videoIds, channelIds: new Set<string>() }));
      setPosts(postData ?? []);
    }

    setLoading(false);
  }

  if (loading) return <p style={{ color: 'var(--text-faint)' }}>{t('loading')}</p>;

  if (!userId) {
    return (
      <div className="auth-gate">
        <p>{t('loginToViewSubscriptionsNote')}</p>
        <Link href="/login">{t('loginLink')}</Link>
      </div>
    );
  }

  if (channels.length === 0) {
    return (
      <div className="auth-gate">
        <p>{t('subscriptions')}</p>
        <p style={{ fontSize: 13 }}>{t('noSubscriptionsYet')}</p>
      </div>
    );
  }

  const filteredVideos = filterBySearch(videos, query);
  // Hledání v odběrech: i kanály nahoře podle jména.
  const shownChannels = filterBySearch(channels, query);

  // Příspěvky (fotky, ankety, poznámky) nemají feed zahltit - vedle videí jich je nejvýš zhruba třetina
  // (nejnovější se nechají). Bez videí se jich ukáže víc, ať kanál bez videí není prázdný.
  const cappedPosts = (() => {
    const max = filteredVideos.length === 0 ? 12 : Math.max(2, Math.ceil(filteredVideos.length / 3));
    return [...posts].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, max);
  })();
  const feedItems = query
    ? filteredVideos.map((v) => ({ kind: 'video' as const, item: v, created_at: v.created_at }))
    : [
        ...filteredVideos.map((v) => ({ kind: 'video' as const, item: v, created_at: v.created_at })),
        ...cappedPosts.map((p) => ({ kind: 'post' as const, item: p, created_at: p.created_at })),
      ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return (
    <div>
      <p className="section-title">{t('subscriptionsTitle')}</p>

      {query && filteredVideos.length === 0 && shownChannels.length === 0 && <ScopedSearchEmpty query={rawQuery} />}
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 20, marginBottom: 28 }}>
        {shownChannels.map((c: any) => (
          <Link
            key={c.id}
            href={`/channel/${c.id}`}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, flexShrink: 0, width: 104 }}
          >
            <span className="creator-avatar" style={{ width: 64, height: 64, overflow: 'hidden' }}>
              {c.avatar_url ? <ProfileImage src={c.avatar_url} alt={c.username} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
            </span>
            {/* Jeden řádek: dlouhé jméno končí třemi tečkami (celé je v bublině), neláme se uprostřed slova. */}
            <span style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 3, width: '100%', fontSize: 12, lineHeight: 1.3, color: 'var(--text-dim)' }}>
              <span title={c.display_name ?? c.username} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.display_name ?? c.username}</span>
              <VerifiedBadge tier={c.verification_tier} />
            </span>
          </Link>
        ))}
      </div>

      <p className="panel-heading">{t('subscriptionsFeedHeading')}</p>
      {feedItems.length === 0 ? (
        <p style={{ color: 'var(--text-faint)' }}>{t('noVideosToShowSubs')}</p>
      ) : (
        (() => {
          // Seskupí po sobě jdoucí videa do bloků (kvůli grid layoutu), posty vykreslí samostatně
          const groups: { kind: 'videos' | 'post'; videos?: any[]; post?: any }[] = [];
          feedItems.forEach((entry) => {
            if (entry.kind === 'video') {
              const last = groups[groups.length - 1];
              if (last && last.kind === 'videos') last.videos!.push(entry.item);
              else groups.push({ kind: 'videos', videos: [entry.item] });
            } else {
              groups.push({ kind: 'post', post: entry.item });
            }
          });

          return groups.map((group, gi) => {
            if (group.kind === 'post') {
              const post = group.post;
              const author = post.profiles;
              return (
                <div key={`post-${post.id}`} className="post-list">
                  <PostCard post={post} userId={userId} author={author} onDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))} />
                </div>
              );
            }

            return (
              <div key={`videos-${gi}`}>
                {buildVideoBlocks(group.videos!).map((block, bi) => (
                  <div key={bi} className={block.type === 'sparks' ? 'shorts-grid' : 'video-grid'} style={{ marginBottom: 20 }}>
                    {block.items.map((v: any) => (
                      <VideoCard
                        key={v.id}
                        video={v}
                        href={block.type === 'sparks' ? `/sparks?start=${v.id}` : `/watch/${v.id}`}
                        isSparks={block.type === 'sparks'}
                      />
                    ))}
                  </div>
                ))}
              </div>
            );
          });
        })()
      )}
    </div>
  );
}

export default function SubscriptionsPage() {
  return (
    <Suspense fallback={null}>
      <SubscriptionsPageInner />
    </Suspense>
  );
}
