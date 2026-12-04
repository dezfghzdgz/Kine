import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Go live');

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
