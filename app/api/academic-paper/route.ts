import {
  extractAcademicQueryFromHref,
  parseCitationEntry,
} from '../../../core/academic/identifiers.ts';
import { getEnv } from '../../../shell/server/env.ts';
import { lookupAcademicPaperOnOpenAlex } from '../../../shell/server/openalexClient.ts';
import { readTrustedSession } from '../../../shell/server/session.ts';

export const runtime = 'edge';

type AcademicPaperRequestBody = {
  href?: unknown;
  citationText?: unknown;
  embeddedUrl?: unknown;
};

export async function POST(request: Request): Promise<Response> {
  try {
    const env = getEnv();
    const session = await readTrustedSession(request, env.DB);
    if (!session) {
      return Response.json(
        { error: 'Sign in to look up academic papers.' },
        { status: 401, headers: { 'cache-control': 'no-store' } },
      );
    }

    const body = (await request.json().catch(() => null)) as AcademicPaperRequestBody | null;
    if (!body || typeof body !== 'object') {
      return Response.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const href = typeof body.href === 'string' ? body.href.trim() : '';
    const citationText = typeof body.citationText === 'string' ? body.citationText.trim() : '';
    const embeddedUrl = typeof body.embeddedUrl === 'string' ? body.embeddedUrl.trim() : '';

    const query = citationText
      ? parseCitationEntry(citationText, embeddedUrl || href || null)
      : href
        ? extractAcademicQueryFromHref(href)
        : null;

    if (!query) {
      return Response.json(
        { ok: true, found: false, queryKind: null, paper: null },
        { headers: { 'cache-control': 'no-store' } },
      );
    }

    const result = await lookupAcademicPaperOnOpenAlex(query, {
      apiKey: env.OPENALEX_API_KEY,
    });

    return Response.json(
      {
        ok: true,
        found: result.found,
        queryKind: query.kind,
        paper: result.paper,
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Academic paper lookup failed.';
    return Response.json(
      { error: message },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  }
}
