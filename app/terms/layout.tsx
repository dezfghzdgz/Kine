import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Terms of Service', { path: '/terms', description: 'The terms you agree to when you use Kine - accounts, content, payments and subscriptions.' });

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
