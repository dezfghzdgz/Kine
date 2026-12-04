import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Community Rules', { path: '/rules', description: 'What is and is not allowed on Kine - videos, Sparks, posts, comments and live streams.' });

export default function RulesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
