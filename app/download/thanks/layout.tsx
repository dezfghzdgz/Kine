import { pageMeta } from '@/lib/pageMeta';

/** Stránka po kliknutí na Stáhnout - do vyhledávače nepatří (lib/pageMeta.ts). */
export const metadata = { ...pageMeta('Thanks for downloading Kine', { path: '/download/thanks', description: 'Your download has started. Three steps to your first clip.' }), robots: { index: false, follow: true } };

export default function DownloadThanksLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
