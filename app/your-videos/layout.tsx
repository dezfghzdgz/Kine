import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Your videos');

export default function YourVideosLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
