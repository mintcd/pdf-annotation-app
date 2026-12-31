export const PDF_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
export const MAX_PDF_REDIRECTS = 4;
export const PDF_FETCH_TIMEOUT_MS = 30_000;

export function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  const [first, second] = parts;
  return (
    first === 0
    || first === 10
    || first === 127
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168)
  );
}

export function isPrivateIpv6(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === '::1'
    || lower === '::'
    || lower.startsWith('fc')
    || lower.startsWith('fd')
    || lower.startsWith('fe80:')
    || lower.startsWith('::ffff:127.')
    || lower.startsWith('::ffff:10.')
    || lower.startsWith('::ffff:192.168.')
    || lower.startsWith('::ffff:169.254.')
    || lower.startsWith('::ffff:0.')
  );
}

/**
 * Pure SSRF validation policy for remote PDF proxy URLs and redirect hops.
 * Rejects non-HTTP(S) schemes and private/local/reserved literal hosts, and strips credentials.
 */
export function validateRemotePdfUrl(value: string | URL): URL {
  const url = value instanceof URL ? new URL(value.toString()) : new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https PDF URLs are supported.');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || isPrivateIpv4(hostname)
    || isPrivateIpv6(hostname)
  ) {
    throw new Error('Private network addresses cannot be fetched.');
  }

  url.username = '';
  url.password = '';
  return url;
}
