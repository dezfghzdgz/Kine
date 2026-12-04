import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Search', { description: 'Search videos, Sparks and channels on Kine.' });

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
