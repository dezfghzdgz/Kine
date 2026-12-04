import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('History');

export default function HistoryLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
