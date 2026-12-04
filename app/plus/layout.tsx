import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Kine Plus', { path: '/plus', description: 'The basics stay free and unlimited. A subscription adds the extras: a badge and a higher limit on the site, automatic clip uploads and long clips in the app - or both, for less.' });

export default function PlusLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
