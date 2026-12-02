/**
 * Nahrávání velkých videí po částech (protokol tus).
 *
 * PROČ TO TU JE
 *
 * Cloudflare přijme jedním obyčejným požadavkem nejvýš 200 MB. Větší
 * soubor odmítne uprostřed nahrávání - a protože odmítnutá odpověď
 * nenese hlavičky pro cizí doménu, prohlížeč z ní nic nepřečte a ohlásí
 * jen "chyba sítě". Appka pak tvrdila, že vypadlo připojení, i když
 * připojení bylo v pořádku a problém byl ve velikosti.
 *
 * Odtud i to podezřelé "vždycky po 20 %": u souboru kolem gigabajtu je
 * 200 MB právě pětina.
 *
 * JAK TO FUNGUJE
 *
 * Soubor se posílá po kusech. Server (naše /api/videos/create-upload-url)
 * si u Cloudflare vyžádá jednorázovou adresu a prohlížeč do ní posílá
 * jeden kus za druhým, každý s údajem, kolik bajtů už je nahraných.
 * Když jeden kus selže, nezačíná se od začátku: appka se zeptá, kolik
 * toho druhá strana má, a pokračuje odtamtud. Přerušené nahrávání na
 * mobilu tedy nemusí znamenat začínat znovu.
 *
 * Velikost kusu má od Cloudflare dvě podmínky: nejméně 5 MiB a musí být
 * dělitelná 256 KiB.
 */

/**
 * Velikost kusu - JEDNA pro celé nahrávání. Cloudflare chce kusy stejně
 * velké po celou dobu ("Chunk sizes must be consistent across the entire
 * upload and divisible by 256 KiB"), jen poslední smí být menší. Dřív se
 * velikost měnila podle rychlosti připojení (a po výpadku zmenšovala) -
 * Cloudflare pak nahrávání na konci odmítl. Teď se vybere jednou podle
 * velikosti souboru: kolem 1/24 souboru, 8-64 MiB (doporučení Cloudflare
 * ~50 MB u velkých souborů), vždy dělitelná 256 KiB.
 */
export const TUS_MIN_CHUNK = 8 * 1024 * 1024;
export const TUS_MAX_CHUNK = 64 * 1024 * 1024;
const TUS_QUANTUM = 256 * 1024;

/** Velikost kusu pro soubor dané velikosti (po celou dobu nahrávání stejná). */
export function tusChunkSize(fileSize: number): number {
  if (!(fileSize > 0)) return TUS_MIN_CHUNK;
  const target = Math.ceil(fileSize / 24 / TUS_QUANTUM) * TUS_QUANTUM;
  return Math.min(TUS_MAX_CHUNK, Math.max(TUS_MIN_CHUNK, target));
}

/** Výchozí kus (malé soubory). */
export const TUS_CHUNK_SIZE = TUS_MIN_CHUNK;

/**
 * Stav nahrání u Cloudflare (výsledek GET /stream/<uid>) pro /api/videos/upload-state:
 * soubor došel celý ('uploaded' - fronta / zpracování / hotové), ještě ne ('pending'),
 * nahrání neexistuje ('missing'), nebo ho Cloudflare odmítl ('error').
 */
export function uploadStateFrom(video: unknown): 'uploaded' | 'pending' | 'missing' | 'error' {
  if (!video || typeof video !== 'object') return 'missing';
  const state = String((video as { status?: { state?: unknown } }).status?.state ?? '');
  if (state === 'pendingupload' || state === '') return 'pending';
  if (state === 'error') return 'error';
  return 'uploaded';
}

/**
 * Od jaké velikosti se posílá po částech.
 *
 * Cloudflare zvládne jedním požadavkem 200 MB; práh je níž schválně, ať
 * je rezerva na to, že multipart obálka soubor o kousek nafoukne.
 */
export const RESUMABLE_FROM_BYTES = 150 * 1024 * 1024;

/**
 * Jak dlouho platí odkaz na nahrávání u Cloudflare. Bez údaje jen 30 minut -
 * a appka do PC nahrávání během hraní pozastaví, takže po delší hře (nebo
 * u pomalého nahrávání velké nahrávky) navazovala na prošlý odkaz a končila
 * chybou "HEAD 400". Cloudflare dovolí nejvýš 6 hodin.
 */
export const UPLOAD_LINK_HOURS = 6;

/** Konec platnosti odkazu (RFC 3339 bez milisekund) - 10 minut pod stropem, ať rozdíl hodin nevadí. */
export function uploadLinkExpiry(now = Date.now()): string {
  return new Date(now + UPLOAD_LINK_HOURS * 3600 * 1000 - 10 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Base64 pro hlavičku Upload-Metadata.
 *
 * Vlastní, protože Buffer je jen v Node a btoa jen v prohlížeči - a
 * tenhle soubor se používá na obou stranách. Vstup jsou vždycky číslice,
 * takže stačí obyčejné ASCII.
 */
export function base64Ascii(text: string): string {
  const abeceda = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let vysledek = '';

  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i);
    const b = i + 1 < text.length ? text.charCodeAt(i + 1) : NaN;
    const c = i + 2 < text.length ? text.charCodeAt(i + 2) : NaN;

    vysledek += abeceda[a >> 2];
    vysledek += abeceda[((a & 3) << 4) | (Number.isNaN(b) ? 0 : b >> 4)];
    vysledek += Number.isNaN(b) ? '=' : abeceda[((b & 15) << 2) | (Number.isNaN(c) ? 0 : c >> 6)];
    vysledek += Number.isNaN(c) ? '=' : abeceda[c & 63];
  }

  return vysledek;
}

export type TusOptions = {
  /** Jednorázová adresa od Cloudflare (hlavička Location při zakládání). */
  url: string;
  file: Blob;
  /** Kolik procent je hotovo, 0-100. */
  onProgress?: (percent: number) => void;
  /** Pevná velikost kusu (testy); bez ní se velikost přizpůsobuje rychlosti připojení. */
  chunkSize?: number;
  /** Kolikrát zkusit jeden kus znovu, než to appka vzdá. */
  maxRetries?: number;
  /** Jen kvůli testu. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

export class TusError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'TusError';
  }
}

const TUS_VERSION = '1.0.0';

function pockej(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * Zjistí, kolik bajtů už druhá strana má.
 *
 * Volá se po neúspěchu: bez toho by se posílal kus, který už tam možná
 * je, a nahrávání by se rozešlo.
 */
async function zjistiOffset(url: string, doFetch: typeof fetch): Promise<number | null> {
  try {
    const res = await doFetch(url, {
      method: 'HEAD',
      headers: { 'Tus-Resumable': TUS_VERSION, 'Cache-Control': 'no-store' },
    });
    if (!res.ok) return null;
    const hlavicka = res.headers.get('Upload-Offset');
    if (hlavicka === null) return null;
    const hodnota = Number(hlavicka);
    return Number.isFinite(hodnota) && hodnota >= 0 ? hodnota : null;
  } catch {
    // Prohlížeč hlavičku vidět nemusí (cizí doména). Pak se pokračuje
    // podle vlastního počítadla - horší varianta, ale ne chyba.
    return null;
  }
}

type KusOdpoved = { ok: boolean; status: number; offset: number | null };

/**
 * Jeden kus přes XMLHttpRequest - na rozdíl od fetch hlásí průběh odesílání,
 * takže proužek se hýbe i během velkého kusu.
 */
function posliKusXhr(url: string, offset: number, kus: Blob, onBytes: (sent: number) => void): Promise<KusOdpoved> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PATCH', url);
    xhr.setRequestHeader('Tus-Resumable', TUS_VERSION);
    xhr.setRequestHeader('Upload-Offset', String(offset));
    xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () => {
      const hlavicka = xhr.getResponseHeader('Upload-Offset');
      const hodnota = hlavicka === null ? NaN : Number(hlavicka);
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, offset: Number.isFinite(hodnota) ? hodnota : null });
    };
    xhr.onerror = () => reject(new Error('Failed to fetch'));
    xhr.ontimeout = () => reject(new Error('timeout'));
    xhr.send(kus);
  });
}

/**
 * Nahraje soubor po částech. Vrací se, až je nahraný celý.
 *
 * Vyhodí TusError, když se ani po opakovaných pokusech nepovede jeden
 * a ten samý kus.
 */
export async function uploadResumable(options: TusOptions): Promise<void> {
  const {
    url,
    file,
    onProgress,
    maxRetries = 5,
    fetchImpl,
    sleep = pockej,
  } = options;

  const doFetch = fetchImpl ?? fetch;
  // V prohlížeči XMLHttpRequest (průběh i uvnitř kusu); v testu podstrčený fetch.
  const xhr = !fetchImpl && typeof XMLHttpRequest !== 'undefined';
  const celkem = file.size;
  // Jedna velikost kusu na celé nahrávání (Cloudflare jinou nepřijme) - i po výpadku.
  const velikostKusu = options.chunkSize ?? tusChunkSize(celkem);
  let offset = 0;
  let pokusy = 0;
  let hlaseno = 0;
  const hlas = (bajty: number) => {
    const procenta = Math.min(100, Math.round((bajty / celkem) * 100));
    // Průběh nikdy necouvá (opakovaný kus začíná znovu od začátku kusu).
    if (procenta > hlaseno) {
      hlaseno = procenta;
      onProgress?.(procenta);
    }
  };

  onProgress?.(0);

  while (offset < celkem) {
    const konec = Math.min(offset + velikostKusu, celkem);
    const kus = file.slice(offset, konec);

    let odpoved: KusOdpoved | null = null;
    let chyba: unknown = null;

    try {
      if (xhr) {
        const od = offset;
        odpoved = await posliKusXhr(url, offset, kus, (odeslano) => hlas(od + Math.min(odeslano, konec - od) * 0.99));
      } else {
        const res = await doFetch(url, {
          method: 'PATCH',
          headers: {
            'Tus-Resumable': TUS_VERSION,
            'Upload-Offset': String(offset),
            'Content-Type': 'application/offset+octet-stream',
          },
          body: kus,
        });
        const hlavicka = res.headers.get('Upload-Offset');
        const hodnota = hlavicka === null ? NaN : Number(hlavicka);
        odpoved = { ok: res.ok, status: res.status, offset: Number.isFinite(hodnota) ? hodnota : null };
      }
    } catch (e) {
      chyba = e;
    }

    if (odpoved && odpoved.ok) {
      pokusy = 0;
      // Přednost má to, co hlásí druhá strana; když to prohlížeč nevidí,
      // pokračuje se podle vlastního počítadla.
      offset = odpoved.offset !== null && odpoved.offset > offset ? odpoved.offset : konec;

      hlas(offset);
      continue;
    }

    // Neúspěch. 4xx kromě 409/423 nemá cenu opakovat - odpověď se
    // opakováním nezmění.
    const status = odpoved?.status;
    if (status && status >= 400 && status < 500 && status !== 409 && status !== 423) {
      throw new TusError(`Cloudflare odmítl část souboru (kód ${status}).`, status);
    }

    pokusy++;
    if (pokusy > maxRetries) {
      throw new TusError(
        chyba instanceof Error
          ? `Nahrávání se přerušilo: ${chyba.message}`
          : `Nahrávání se přerušilo (kód ${status ?? '—'}).`,
        status
      );
    }

    // Chvíli počkat a zjistit, kde druhá strana doopravdy je.
    await sleep(Math.min(1000 * 2 ** (pokusy - 1), 8000));
    const skutecny = await zjistiOffset(url, doFetch);
    if (skutecny !== null && skutecny >= 0 && skutecny <= celkem) offset = skutecny;
  }

  onProgress?.(100);
}
