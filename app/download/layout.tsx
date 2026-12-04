import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Download Kine Clipper and Kine for PC', { path: '/download', description: 'Press a key and the last 30 seconds of your game are saved as a clip. Clips upload to Kine after the game, never during play. Free for Windows 10/11.' });

export default function DownloadLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
