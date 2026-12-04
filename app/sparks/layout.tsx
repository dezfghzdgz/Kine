import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Sparks', { path: '/sparks', description: 'Sparks - short vertical videos on Kine. Clips from games, music and more, one swipe apart.' });

export default function SparksLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
