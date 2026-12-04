/**
 * Strop na čekání na odpověď (fetch), aniž by se dotaz rušil.
 *
 * K čemu: titulek a náhled odkazu (generateMetadata) se počítají dřív, než se stránka
 * začne posílat. Když databáze neodpovídá (výpadek, zaseknuté spojení), čekal by na ni
 * návštěvník s prázdnou stránkou až do konce běhu funkce - Node sám čeká na hlavičky
 * odpovědi i 5 minut. Se stropem se stránka pošle hned po něm s obecným titulkem a
 * prohlížeč si data vezme sám.
 *
 * Schválně bez AbortSignal: dotaz doběhne na pozadí (Next si odpověď klidně uloží do
 * mezipaměti pro příště) a pravidla mezipaměti Next se signálem nemění.
 *
 * Chyba se jmenuje AbortError: klient Supabase (postgrest-js) čtecí dotazy po chybě sítě
 * sám opakuje (3x, s čekáním 1 + 2 + 4 s) - po vypršení stropu by tak čekal na každý pokus
 * znovu. AbortError neopakuje. Čistá funkce - má test (tests/fetchDeadline.test.mjs).
 */
export function fetchWithDeadline(fetchImpl: typeof fetch, ms: number): typeof fetch {
  return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`bez odpovědi do ${Math.round(ms / 1000)} s`);
        error.name = 'AbortError';
        reject(error);
      }, ms);
    });
    return Promise.race([fetchImpl(input, init), deadline]).finally(() => clearTimeout(timer));
  }) as typeof fetch;
}
