/** Hotové video z editoru pro stránku Nahrát (bez ukládání - přechází se mezi stránkami bez načtení znovu). */
let waiting: File | null = null;
export const handOver = (file: File) => {
  waiting = file;
};
export const takeOver = (): File | null => {
  const f = waiting;
  waiting = null;
  return f;
};
