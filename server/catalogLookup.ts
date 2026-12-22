import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { CatalogLookupKind, CatalogLookupResult } from '../src/types.ts';

const USER_AGENT = 'HomeDeck/1.0 (self-hosted home inventory)';
const REQUEST_TIMEOUT_MS = 8500;
const MAX_COVER_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_REDIRECTS = 3;

const ALLOWED_COVER_HOSTS = new Set([
  'covers.openlibrary.org',
  'coverartarchive.org',
]);

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const AUTHOR_KEY_RE = /^\/authors\/OL\d+A$/;

const lookupRateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 35;

export function isLookupRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const rec = lookupRateBuckets.get(ipKey);
  if (!rec || rec.resetAt <= now) return false;
  return rec.count >= RATE_MAX_REQUESTS;
}

export function recordLookupRequest(ipKey: string): void {
  const now = Date.now();
  const rec = lookupRateBuckets.get(ipKey);
  if (!rec || rec.resetAt <= now) {
    lookupRateBuckets.set(ipKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return;
  }
  rec.count += 1;
}

export function normalizeBarcode(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s-]+/g, '').toUpperCase();
  if (/^\d{8,14}$/.test(cleaned)) return cleaned;
  // ISBN-10 can end with X
  if (/^\d{9}X$/.test(cleaned)) return cleaned;
  return null;
}

export function isLikelyIsbn(code: string): boolean {
  if (/^\d{9}[\dX]$/.test(code)) return true;
  if (/^(978|979)\d{10}$/.test(code)) return true;
  return false;
}

function isAllowedCoverUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_COVER_HOSTS.has(host)) return parsed;
  // Cover Art Archive redirects 307 to archive.org / ia*.us.archive.org
  if (host === 'archive.org' || host.endsWith('.archive.org')) return parsed;
  return null;
}

function extractYear(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = String(raw).match(/\b(1[5-9]\d{2}|20\d{2})\b/);
  return m ? m[1] : undefined;
}

function normalizeMusicFormat(raw?: string): string | undefined {
  if (!raw) return undefined;
  const low = raw.toLowerCase();
  if (low.includes('vinyl') || low.includes('lp') || low.includes('12"') || low.includes('7"')) {
    return 'Vinile';
  }
  if (low.includes('cd')) return 'CD';
  if (low.includes('cassette')) return 'Cassetta';
  if (low.includes('dvd') || low.includes('blu-ray')) return 'Video / Disc';
  if (low.includes('sacd')) return 'SACD';
  return raw;
}

async function fetchJsonSafe(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function lookupBookByIsbn(code: string): Promise<CatalogLookupResult[]> {
  const apiUrl = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(code)}&format=json&jscmd=data`;
  const data = await fetchJsonSafe(apiUrl);
  const entry = data?.[`ISBN:${code}`];

  if (entry && typeof entry.title === 'string' && entry.title.trim()) {
    const authors = Array.isArray(entry.authors)
      ? entry.authors
          .map((a: any) => (typeof a?.name === 'string' ? a.name.trim() : ''))
          .filter(Boolean)
      : [];
    const publishers = Array.isArray(entry.publishers)
      ? entry.publishers
          .map((p: any) => (typeof p?.name === 'string' ? p.name.trim() : ''))
          .filter(Boolean)
      : [];
    const subjects = Array.isArray(entry.subjects)
      ? entry.subjects
          .slice(0, 3)
          .map((s: any) => (typeof s?.name === 'string' ? s.name.trim() : ''))
          .filter(Boolean)
      : [];
    const coverCandidate = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(code)}-L.jpg?default=false`;
    const pages = typeof entry.number_of_pages === 'number' && entry.number_of_pages > 0
      ? entry.number_of_pages
      : undefined;

    return [
      {
        id: `ol-${code}`,
        kind: 'book',
        source: 'Open Library',
        title: entry.title.trim(),
        subtitle: typeof entry.subtitle === 'string' ? entry.subtitle.trim() : undefined,
        author: authors.length > 0 ? authors.join(', ') : undefined,
        publisher: publishers[0],
        year: extractYear(entry.publish_date),
        pages,
        format: 'Libro',
        genre: subjects.join(', ') || undefined,
        barcode: code,
        coverUrl: entry.cover ? coverCandidate : undefined,
      },
    ];
  }

  // Fallback to /isbn/<code>.json for newer editions missing from jscmd=data
  const isbnDoc = await fetchJsonSafe(`https://openlibrary.org/isbn/${encodeURIComponent(code)}.json`);
  if (!isbnDoc || typeof isbnDoc.title !== 'string' || !isbnDoc.title.trim()) {
    return [];
  }

  let authorName: string | undefined;
  if (Array.isArray(isbnDoc.authors) && isbnDoc.authors.length > 0) {
    const names: string[] = [];
    for (const ref of isbnDoc.authors.slice(0, 3)) {
      const key = typeof ref?.key === 'string' ? ref.key : '';
      if (!AUTHOR_KEY_RE.test(key)) continue;
      const authorDoc = await fetchJsonSafe(`https://openlibrary.org${key}.json`);
      if (typeof authorDoc?.name === 'string' && authorDoc.name.trim()) {
        names.push(authorDoc.name.trim());
      }
    }
    if (names.length > 0) authorName = names.join(', ');
  }

  const publisher = Array.isArray(isbnDoc.publishers) && typeof isbnDoc.publishers[0] === 'string'
    ? isbnDoc.publishers[0].trim()
    : undefined;
  const coverId = Array.isArray(isbnDoc.covers) && typeof isbnDoc.covers[0] === 'number' && isbnDoc.covers[0] > 0
    ? isbnDoc.covers[0]
    : null;

  return [
    {
      id: `ol-${code}`,
      kind: 'book',
      source: 'Open Library',
      title: isbnDoc.title.trim(),
      subtitle: typeof isbnDoc.subtitle === 'string' ? isbnDoc.subtitle.trim() : undefined,
      author: authorName,
      publisher,
      year: extractYear(isbnDoc.publish_date),
      pages: typeof isbnDoc.number_of_pages === 'number' && isbnDoc.number_of_pages > 0 ? isbnDoc.number_of_pages : undefined,
      format: 'Libro',
      barcode: code,
      coverUrl: coverId
        ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false`
        : undefined,
    },
  ];
}

function mapMusicBrainzReleases(releases: any[], fallbackBarcode?: string): CatalogLookupResult[] {
  const results: CatalogLookupResult[] = [];
  for (const rel of releases) {
    if (!rel || typeof rel.title !== 'string' || !rel.title.trim()) continue;
    const mbid = typeof rel.id === 'string' && UUID_RE.test(rel.id) ? rel.id : null;
    if (!mbid) continue;

    const artistParts = Array.isArray(rel['artist-credit'])
      ? rel['artist-credit']
          .map((ac: any) => `${typeof ac?.name === 'string' ? ac.name : ''}${typeof ac?.joinphrase === 'string' ? ac.joinphrase : ''}`)
          .join('')
          .trim()
      : '';

    const labelInfo = Array.isArray(rel['label-info']) ? rel['label-info'][0] : null;
    const labelName = typeof labelInfo?.label?.name === 'string' ? labelInfo.label.name.trim() : undefined;
    const catNum = typeof labelInfo?.['catalog-number'] === 'string' ? labelInfo['catalog-number'].trim() : undefined;

    const media = Array.isArray(rel.media) ? rel.media[0] : null;
    const formatRaw = typeof media?.format === 'string' ? media.format : undefined;
    const trackCount = Array.isArray(rel.media)
      ? rel.media.reduce((sum: number, m: any) => sum + (typeof m?.['track-count'] === 'number' ? m['track-count'] : 0), 0)
      : 0;

    const barcode = typeof rel.barcode === 'string' && rel.barcode.trim() ? rel.barcode.trim() : fallbackBarcode;
    const country = typeof rel.country === 'string' && rel.country.trim() ? rel.country.trim() : undefined;

    results.push({
      id: `mb-${mbid}`,
      kind: 'music',
      source: 'MusicBrainz',
      title: rel.title.trim(),
      author: artistParts || undefined,
      publisher: labelName,
      year: extractYear(rel.date),
      format: normalizeMusicFormat(formatRaw) || 'Disco / CD',
      barcode,
      catalogNumber: catNum,
      country,
      trackCount: trackCount > 0 ? trackCount : undefined,
      coverUrl: `https://coverartarchive.org/release/${mbid}/front-500`,
    });
  }
  return results;
}

async function lookupMusicByBarcode(code: string): Promise<CatalogLookupResult[]> {
  const url = `https://musicbrainz.org/ws/2/release?query=barcode:${encodeURIComponent(code)}&fmt=json&limit=6`;
  const data = await fetchJsonSafe(url);
  if (!Array.isArray(data?.releases)) return [];
  return mapMusicBrainzReleases(data.releases, code);
}

export async function lookupByBarcode(
  rawCode: string,
  kind: CatalogLookupKind = 'auto',
): Promise<{ barcode: string; results: CatalogLookupResult[] }> {
  const barcode = normalizeBarcode(rawCode);
  if (!barcode) {
    throw new Error('Codice a barre non valido. Inserisci tra 8 e 14 cifre (ISBN, EAN o UPC).');
  }

  let results: CatalogLookupResult[] = [];
  if (kind === 'book') {
    results = await lookupBookByIsbn(barcode);
  } else if (kind === 'music') {
    results = await lookupMusicByBarcode(barcode);
  } else if (isLikelyIsbn(barcode)) {
    results = await lookupBookByIsbn(barcode);
    if (results.length === 0) {
      results = await lookupMusicByBarcode(barcode);
    }
  } else {
    results = await lookupMusicByBarcode(barcode);
    if (results.length === 0) {
      results = await lookupBookByIsbn(barcode);
    }
  }

  return { barcode, results };
}

export async function searchCatalogByText(
  rawQuery: string,
  kind: 'book' | 'music',
): Promise<CatalogLookupResult[]> {
  const q = rawQuery.trim();
  if (q.length < 2) {
    throw new Error('Inserisci almeno 2 caratteri per la ricerca.');
  }

  if (kind === 'book') {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=8&fields=key,title,subtitle,author_name,first_publish_year,publisher,isbn,number_of_pages_median,cover_i,subject`;
    const data = await fetchJsonSafe(url);
    if (!Array.isArray(data?.docs)) return [];

    return data.docs
      .filter((d: any) => d && typeof d.title === 'string' && d.title.trim())
      .map((d: any, idx: number): CatalogLookupResult => {
        const isbn = Array.isArray(d.isbn)
          ? d.isbn.find((x: any) => typeof x === 'string' && /^97[89]\d{10}$/.test(x)) ||
            d.isbn.find((x: any) => typeof x === 'string' && /^\d{9}[\dX]$/i.test(x))
          : undefined;
        const coverId = typeof d.cover_i === 'number' && d.cover_i > 0 ? d.cover_i : null;
        return {
          id: `ol-s-${typeof d.key === 'string' ? d.key.replace(/[^a-zA-Z0-9]/g, '') : idx}`,
          kind: 'book',
          source: 'Open Library',
          title: d.title.trim(),
          subtitle: typeof d.subtitle === 'string' ? d.subtitle.trim() : undefined,
          author: Array.isArray(d.author_name) ? d.author_name.slice(0, 3).join(', ') : undefined,
          publisher: Array.isArray(d.publisher) && typeof d.publisher[0] === 'string' ? d.publisher[0] : undefined,
          year: typeof d.first_publish_year === 'number' ? String(d.first_publish_year) : undefined,
          pages: typeof d.number_of_pages_median === 'number' && d.number_of_pages_median > 0 ? d.number_of_pages_median : undefined,
          format: 'Libro',
          genre: Array.isArray(d.subject) ? d.subject.slice(0, 3).join(', ') : undefined,
          barcode: isbn,
          coverUrl: coverId
            ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false`
            : undefined,
        };
      });
  }

  const url = `https://musicbrainz.org/ws/2/release?query=${encodeURIComponent(q)}&fmt=json&limit=8`;
  const data = await fetchJsonSafe(url);
  if (!Array.isArray(data?.releases)) return [];
  return mapMusicBrainzReleases(data.releases);
}

export async function downloadAndSaveCoverImage(
  rawUrl: string,
  uploadsDir: string,
): Promise<string | null> {
  let currentUrl = isAllowedCoverUrl(rawUrl);
  if (!currentUrl) {
    throw new Error('URL copertina non consentito.');
  }

  let response: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'image/jpeg,image/png,image/webp,*/*;q=0.1',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return null;
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, currentUrl);
      } catch {
        return null;
      }
      const checked = isAllowedCoverUrl(nextUrl.toString());
      if (!checked) return null;
      currentUrl = checked;
      continue;
    }

    response = res;
    break;
  }

  if (!response || !response.ok) {
    return null;
  }

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = ALLOWED_MIME_EXT[contentType];
  if (!ext) {
    return null;
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_COVER_BYTES) {
    throw new Error('Copertina troppo grande.');
  }

  const reader = response.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_COVER_BYTES) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      throw new Error('Copertina troppo grande.');
    }
    chunks.push(value);
  }

  if (total < 100) return null;

  fs.mkdirSync(uploadsDir, { recursive: true });
  const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const dest = path.resolve(uploadsDir, fileName);
  if (!dest.startsWith(path.resolve(uploadsDir) + path.sep)) {
    throw new Error('Percorso file non sicuro.');
  }

  const buf = Buffer.concat(chunks);
  fs.writeFileSync(dest, buf, { mode: 0o644 });
  return `/api/files/${encodeURIComponent(fileName)}`;
}
