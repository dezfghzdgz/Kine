import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Channel stats');

export default function ChannelStatsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
