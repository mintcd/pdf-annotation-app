import {
  MAX_PDF_REDIRECTS,
  PDF_FETCH_TIMEOUT_MS,
  PDF_REDIRECT_STATUSES,
  validateRemotePdfUrl,
} from '../../core/pdf/outboundPolicy.ts';

export async function fetchRemotePdfWithSafeRedirects(
  target: URL,
  range: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  let current = validateRemotePdfUrl(target);

  for (let redirectCount = 0; redirectCount <= MAX_PDF_REDIRECTS; redirectCount += 1) {
    const response = await fetchImpl(current, {
      headers: {
        Accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.1',
        ...(range ? { Range: range } : {}),
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(PDF_FETCH_TIMEOUT_MS),
    });

    if (!PDF_REDIRECT_STATUSES.has(response.status)) return response;

    const location = response.headers.get('location');
    if (!location) throw new Error('The PDF host returned an invalid redirect.');
    current = validateRemotePdfUrl(new URL(location, current));
  }

  throw new Error('The PDF URL redirected too many times.');
}
