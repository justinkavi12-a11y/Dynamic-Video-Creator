// Pre-load flag images from flagcdn.com and cache them
// flagcdn.com provides free, reliable flag images by ISO 2-letter code

const cache = new Map<string, HTMLImageElement | null>();
const loading = new Map<string, Promise<HTMLImageElement | null>>();

export function getFlagUrl(countryCode: string): string {
  return `https://flagcdn.com/40x30/${countryCode.toLowerCase()}.png`;
}

export function loadFlag(countryCode: string): Promise<HTMLImageElement | null> {
  const code = (countryCode ?? "").toLowerCase();
  if (!code || code.length !== 2) return Promise.resolve(null);

  if (cache.has(code)) return Promise.resolve(cache.get(code)!);
  if (loading.has(code)) return loading.get(code)!;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = getFlagUrl(code);
    img.onload = () => {
      cache.set(code, img);
      resolve(img);
    };
    img.onerror = () => {
      cache.set(code, null);
      resolve(null);
    };
  });

  loading.set(code, p);
  return p;
}

export function getCachedFlag(countryCode: string): HTMLImageElement | null | undefined {
  return cache.get((countryCode ?? "").toLowerCase());
}

export async function preloadFlags(codes: string[]): Promise<void> {
  await Promise.all([...new Set(codes)].map(loadFlag));
}
