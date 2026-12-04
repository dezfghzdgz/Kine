import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Privacy Policy', { path: '/privacy', description: 'What data Kine collects, why, how long it is kept and how to get or delete yours.' });

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
