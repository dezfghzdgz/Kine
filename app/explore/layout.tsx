import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Explore', { path: '/explore', description: 'Discover videos and Sparks on Kine - popular, trending and brand new, by category.' });

export default function ExploreLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
