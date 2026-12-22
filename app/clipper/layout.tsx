import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Kine Clipper - save the last 30 seconds of your game', { path: '/clipper', description: 'Press F8 and the last 30 seconds of your game are saved. Trim, turn the game down and Discord up, add subtitles and share. Free for Windows, macOS and Linux.' });

export default function ClipperLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
