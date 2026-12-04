import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Copyright infringement notice', { path: '/copyright', description: 'Someone uploaded your work to Kine without permission? Send a notice here - no account needed, a moderator reviews every one.' });

export default function CopyrightLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
