import { pageMeta } from '@/lib/pageMeta';

/** Titulek stránky v prohlížeči a ve vyhledávači (stránka sama běží v prohlížeči - lib/pageMeta.ts). */
export const metadata = pageMeta('Support Kine', { path: '/donate', description: 'A one-time donation helps keep Kine running and growing. Payment is handled securely through Stripe.' });

export default function DonateLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
