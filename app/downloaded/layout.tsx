import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Download history');

export default function DownloadedLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
