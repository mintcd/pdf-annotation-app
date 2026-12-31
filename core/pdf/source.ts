import { fileNameFromGithubLikeUrl, normalizeGithubCdnUrl } from '../github/documents.ts';

export type RemotePdfSource = {
  readonly kind: 'remote';
  readonly documentKey: string;
  readonly name: string;
  readonly originalUrl: string;
};

export type LocalPdfSource = {
  readonly kind: 'local';
  readonly buffer: ArrayBuffer;
  readonly documentKey: string;
  readonly name: string;
};

export type PdfSource = RemotePdfSource | LocalPdfSource;

export function fnv1aHex(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function safePdfName(value: string): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const name = cleaned || 'document.pdf';
  return name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`;
}

export function createRemotePdfSource(rawUrl: string): RemotePdfSource {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Enter an http:// or https:// PDF URL.');
  }

  parsed.hash = '';
  const originalUrl = normalizeGithubCdnUrl(parsed.toString()) ?? parsed.toString();
  const sourceUrl = new URL(originalUrl);
  const pathName = fileNameFromGithubLikeUrl(originalUrl)
    ?? decodeURIComponent(sourceUrl.pathname.split('/').filter(Boolean).at(-1) ?? '');

  return {
    kind: 'remote',
    documentKey: `url-${fnv1aHex(originalUrl)}`,
    name: safePdfName(pathName || parsed.hostname),
    originalUrl,
  };
}

export function createLocalPdfSourceFromDigest(input: {
  readonly buffer: ArrayBuffer;
  readonly fileName: string;
  readonly sha256Hex: string;
}): LocalPdfSource {
  return {
    kind: 'local',
    buffer: input.buffer,
    documentKey: `sha256-${input.sha256Hex.slice(0, 24)}`,
    name: safePdfName(input.fileName),
  };
}
