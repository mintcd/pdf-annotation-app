import { validateRemotePdfUrl } from '../../../core/pdf/outboundPolicy.ts';
import { fetchRemotePdfWithSafeRedirects } from '../../../shell/server/outboundPdfFetch.ts';

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const rawTarget = requestUrl.searchParams.get('url');
    if (!rawTarget) {
      return Response.json({ error: 'Missing PDF URL.' }, { status: 400 });
    }

    const target = validateRemotePdfUrl(rawTarget);
    const upstream = await fetchRemotePdfWithSafeRedirects(target, request.headers.get('range'));
    if (!upstream.ok && upstream.status !== 206) {
      return Response.json(
        { error: `The PDF host returned ${upstream.status}.` },
        { status: upstream.status === 404 ? 404 : 502 },
      );
    }

    const headers = new Headers();
    for (const name of [
      'accept-ranges',
      'content-length',
      'content-range',
      'content-type',
      'etag',
      'last-modified',
    ]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (!headers.has('content-type')) headers.set('content-type', 'application/pdf');
    headers.set('cache-control', 'private, no-store');
    headers.set('x-content-type-options', 'nosniff');

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The PDF could not be fetched.';
    return Response.json({ error: message }, { status: 400 });
  }
}
