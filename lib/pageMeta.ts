import type { Metadata } from 'next';
import { SITE_URL } from './linkPreview';

/**
 * Titulek (a u veřejných stránek i popis a náhled odkazu) pro stránky, které jsou
 * celé v prohlížeči ('use client') a vlastní metadata mít nemůžou - dostanou je
 * z layout.tsx vedle sebe. Dřív měly všechny stejný titulek "Kine - the video
 * platform for creators": v panelech prohlížeče, v historii i ve vyhledávači
 * nešly rozeznat a odkaz na /download nebo /plus se v Discordu rozbalil jako
 * obecný popis webu. Anglicky jako ostatní náhledy (app/layout.tsx).
 *
 *   pageMeta('Settings')                                   - jen titulek (soukromá stránka)
 *   pageMeta('Explore', { path: '/explore', description }) - i popis, kanonická adresa a náhled odkazu
 *
 * Bez `path` se kanonická adresa nenastaví (hledání - adresa se liší podle dotazu).
 */
export function pageMeta(title: string, opts: { path?: string; description?: string } = {}): Metadata {
  const { path, description } = opts;
  // Šablona webu přidává k titulku " | Kine" - titulek, který Kine už obsahuje ("Kine Plus"),
  // ji nechce ("Kine Plus | Kine"); náhled odkazu šablonu nemá a potřebuje Kine sám.
  const named = /kine/i.test(title);
  const pageTitle = named ? { absolute: title } : title;
  if (!description) return { title: pageTitle };
  const url = path ? `${SITE_URL}${path}` : undefined;
  const shared = named ? title : `${title} | Kine`;
  return {
    title: pageTitle,
    description,
    ...(url ? { alternates: { canonical: url } } : {}),
    openGraph: { type: 'website', title: shared, description, ...(url ? { url } : {}), siteName: 'Kine' },
    twitter: { card: 'summary_large_image', title: shared, description },
  };
}
