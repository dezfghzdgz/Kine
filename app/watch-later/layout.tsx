import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Watch later');

export default function WatchLaterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
