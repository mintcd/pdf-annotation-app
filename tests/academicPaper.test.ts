import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyInternalDestination,
  extractReferenceEntryFromPageItems,
  findEmbeddedUrlInEntryBounds,
  type PdfLinkAnnotationBox,
  type PdfTextItemBox,
} from '../core/academic/citationExtraction.ts';
import {
  arxivDoiForId,
  extractAcademicQueryFromHref,
  normalizeArxivId,
  normalizeDoi,
  parseCitationEntry,
} from '../core/academic/identifiers.ts';
import {
  buildOpenAlexRequestPlan,
  formatPaperBibtex,
  normalizeOpenAlexWork,
  reconstructAbstract,
  selectBestOpenAlexWork,
} from '../core/academic/openalex.ts';
import { lookupAcademicPaperOnOpenAlex } from '../shell/server/openalexClient.ts';

test('normalizeDoi and normalizeArxivId clean prefixes, versions, and trailing punctuation', () => {
  assert.equal(normalizeDoi('https://doi.org/10.1145/3292500.3330701.'), '10.1145/3292500.3330701');
  assert.equal(normalizeDoi('doi:10.1038/s41586-021-03819-2,'), '10.1038/s41586-021-03819-2');
  assert.equal(normalizeDoi('not a doi'), null);

  assert.equal(normalizeArxivId('1706.03762v7.pdf'), '1706.03762');
  assert.equal(normalizeArxivId('cs/0112017v2'), 'cs/0112017');
  assert.equal(normalizeArxivId('invalid-id'), null);
  assert.equal(arxivDoiForId('1706.03762'), '10.48550/arXiv.1706.03762');
});

test('extractAcademicQueryFromHref resolves DOI, arXiv, PubMed, PMC, OpenAlex, publisher DOIs, and generic URLs', () => {
  assert.deepEqual(extractAcademicQueryFromHref('https://doi.org/10.1038/nature14539'), {
    kind: 'doi',
    doi: '10.1038/nature14539',
    sourceUrl: 'https://doi.org/10.1038/nature14539',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://dx.doi.org/10.48550/arXiv.1706.03762'), {
    kind: 'arxiv',
    arxivId: '1706.03762',
    doi: '10.48550/arXiv.1706.03762',
    sourceUrl: 'https://dx.doi.org/10.48550/arXiv.1706.03762',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://arxiv.org/pdf/2303.08774v4.pdf'), {
    kind: 'arxiv',
    arxivId: '2303.08774',
    doi: '10.48550/arXiv.2303.08774',
    sourceUrl: 'https://arxiv.org/pdf/2303.08774v4.pdf',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://pubmed.ncbi.nlm.nih.gov/34265844/'), {
    kind: 'pmid',
    pmid: '34265844',
    sourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/34265844/',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://pmc.ncbi.nlm.nih.gov/articles/PMC8371605/'), {
    kind: 'pmcid',
    pmcid: 'PMC8371605',
    sourceUrl: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8371605/',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://openalex.org/W2963403868'), {
    kind: 'openalex',
    openalexId: 'W2963403868',
    sourceUrl: 'https://openalex.org/W2963403868',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://dl.acm.org/doi/10.1145/3292500.3330701'), {
    kind: 'doi',
    doi: '10.1145/3292500.3330701',
    sourceUrl: 'https://dl.acm.org/doi/10.1145/3292500.3330701',
  });

  assert.deepEqual(extractAcademicQueryFromHref('https://proceedings.neurips.cc/paper/2017/file/paper.pdf'), {
    kind: 'url',
    url: 'https://proceedings.neurips.cc/paper/2017/file/paper.pdf',
  });

  assert.equal(extractAcademicQueryFromHref('javascript:alert(1)'), null);
  assert.equal(extractAcademicQueryFromHref('mailto:author@example.edu'), null);
  assert.equal(extractAcademicQueryFromHref('not a url'), null);
});

test('parseCitationEntry prioritizes embedded links and inline IDs before falling back to title/year/author hints', () => {
  const fromEmbedded = parseCitationEntry(
    '[1] Ashish Vaswani et al. Attention Is All You Need. NeurIPS 2017.',
    'https://arxiv.org/abs/1706.03762',
  );
  assert.equal(fromEmbedded?.kind, 'arxiv');
  assert.equal(fromEmbedded?.kind === 'arxiv' ? fromEmbedded.arxivId : null, '1706.03762');

  const fromInlineDoi = parseCitationEntry(
    '[2] Yann LeCun, Yoshua Bengio, and Geoffrey Hinton. Deep learning. Nature, 2015. doi:10.1038/nature14539.',
  );
  assert.equal(fromInlineDoi?.kind, 'doi');
  assert.equal(fromInlineDoi?.kind === 'doi' ? fromInlineDoi.doi : null, '10.1038/nature14539');

  const fromInlineArxiv = parseCitationEntry(
    '[3] Jacob Devlin et al. BERT: Pre-training of Deep Bidirectional Transformers. arXiv:1810.04805, 2018.',
  );
  assert.equal(fromInlineArxiv?.kind, 'arxiv');
  assert.equal(fromInlineArxiv?.kind === 'arxiv' ? fromInlineArxiv.arxivId : null, '1810.04805');

  const fromIeee = parseCitationEntry(
    '[12] A. Vaswani, N. Shazeer, and N. Parmar, "Attention is all you need," in Proc. NeurIPS, 2017, pp. 5998-6008.',
  );
  assert.equal(fromIeee?.kind, 'citation');
  if (fromIeee?.kind === 'citation') {
    assert.equal(fromIeee.titleHint, 'Attention is all you need');
    assert.equal(fromIeee.yearHint, 2017);
    assert.equal(fromIeee.authorHint, 'Vaswani');
  }

  const fromApa = parseCitationEntry(
    'He, K., Zhang, X., Ren, S., & Sun, J. (2016). Deep Residual Learning for Image Recognition. CVPR.',
  );
  assert.equal(fromApa?.kind, 'citation');
  if (fromApa?.kind === 'citation') {
    assert.equal(fromApa.titleHint, 'Deep Residual Learning for Image Recognition');
    assert.equal(fromApa.yearHint, 2016);
    assert.equal(fromApa.authorHint, 'He');
  }
});

test('reconstructAbstract restores word order from OpenAlex inverted index', () => {
  const abstract = reconstructAbstract({
    The: [0],
    dominant: [1],
    sequence: [2],
    transduction: [3],
    models: [4],
    are: [5],
    based: [6],
    on: [7],
    'attention.': [8],
  });
  assert.equal(abstract, 'The dominant sequence transduction models are based on attention.');
  assert.equal(reconstructAbstract(null), null);
  assert.equal(reconstructAbstract({}), null);
});

test('buildOpenAlexRequestPlan attaches api_key and generates fallback attempts', () => {
  const arxivPlan = buildOpenAlexRequestPlan(
    { kind: 'arxiv', arxivId: '1706.03762', doi: '10.48550/arXiv.1706.03762' },
    'test-key-123',
  );
  assert.equal(arxivPlan.length, 3);
  for (const attempt of arxivPlan) {
    const parsed = new URL(attempt.url);
    assert.equal(parsed.searchParams.get('api_key'), 'test-key-123');
    assert.ok(parsed.searchParams.get('select')?.includes('abstract_inverted_index'));
  }
  assert.equal(
    new URL(arxivPlan[0].url).searchParams.get('filter'),
    'doi:https://doi.org/10.48550/arXiv.1706.03762',
  );

  const pdfUrlPlan = buildOpenAlexRequestPlan(
    { kind: 'url', url: 'https://example.org/papers/demo.pdf' },
    'test-key-123',
  );
  assert.equal(pdfUrlPlan.length, 2);
  assert.ok(new URL(pdfUrlPlan[1].url).searchParams.get('filter')?.startsWith('locations.pdf_url:'));
});

test('selectBestOpenAlexWork picks matching citation and rejects unrelated search results', () => {
  const query = {
    kind: 'citation' as const,
    rawText: 'Vaswani et al. (2017). Attention Is All You Need. NeurIPS.',
    titleHint: 'Attention Is All You Need',
    yearHint: 2017,
    authorHint: 'Vaswani',
  };
  const candidates = [
    {
      id: 'https://openalex.org/W1111',
      title: 'Completely Unrelated Study on Ocean Currents',
      publication_year: 2017,
      authorships: [{ author: { display_name: 'Jane Doe' } }],
    },
    {
      id: 'https://openalex.org/W2963403868',
      title: 'Attention Is All You Need',
      publication_year: 2017,
      authorships: [{ author: { display_name: 'Ashish Vaswani' } }],
    },
  ];

  const selected = selectBestOpenAlexWork(candidates, query) as { id?: string } | null;
  assert.equal(selected?.id, 'https://openalex.org/W2963403868');

  const noMatch = selectBestOpenAlexWork([candidates[0]], query);
  assert.equal(noMatch, null);
});

test('normalizeOpenAlexWork normalizes metadata, OA PDF URL, and valid BibTeX', () => {
  const normalized = normalizeOpenAlexWork({
    id: 'https://openalex.org/W2963403868',
    doi: 'https://doi.org/10.48550/arxiv.1706.03762',
    title: 'Attention Is All You Need',
    publication_year: 2017,
    type: 'proceedings-article',
    cited_by_count: 145000,
    referenced_works_count: 42,
    authorships: [
      { author: { display_name: 'Ashish Vaswani' } },
      { author: { display_name: 'Noam Shazeer' } },
    ],
    primary_location: {
      landing_page_url: 'https://arxiv.org/abs/1706.03762',
      source: { display_name: 'Advances in Neural Information Processing Systems' },
    },
    best_oa_location: {
      pdf_url: 'https://arxiv.org/pdf/1706.03762.pdf',
      landing_page_url: 'https://arxiv.org/abs/1706.03762',
    },
    open_access: { is_oa: true, oa_status: 'green' },
    abstract_inverted_index: { Attention: [0], is: [1], all: [2], you: [3], 'need.': [4] },
    biblio: { volume: '30', first_page: '5998', last_page: '6008' },
  });

  assert.ok(normalized);
  assert.equal(normalized.id, 'W2963403868');
  assert.equal(normalized.arxivId, '1706.03762');
  assert.equal(normalized.pdfUrl, 'https://arxiv.org/pdf/1706.03762.pdf');
  assert.equal(normalized.abstract, 'Attention is all you need.');
  assert.equal(normalized.isOpenAccess, true);
  assert.equal(normalized.citedByCount, 145000);
  assert.ok(normalized.bibtex.startsWith('@inproceedings{vaswani2017attention,'));
  assert.ok(normalized.bibtex.includes('author = {Ashish Vaswani and Noam Shazeer}'));
  assert.ok(normalized.bibtex.includes('pages = {5998--6008}'));

  const directBib = formatPaperBibtex({ ...normalized });
  assert.equal(directBib, normalized.bibtex);
});

test('classifyInternalDestination distinguishes citation targets from sections, figures, and unknown destinations', () => {
  assert.equal(classifyInternalDestination('cite.vaswani2017'), 'citation');
  assert.equal(classifyInternalDestination('bib:12'), 'citation');
  assert.equal(classifyInternalDestination('reference_4'), 'citation');
  assert.equal(classifyInternalDestination('section.2'), 'non-citation');
  assert.equal(classifyInternalDestination('figure.3'), 'non-citation');
  assert.equal(classifyInternalDestination('equation.1.2'), 'non-citation');
  assert.equal(classifyInternalDestination('table.1'), 'non-citation');
  assert.equal(classifyInternalDestination(null), 'unknown');
  assert.equal(classifyInternalDestination('custom_anchor'), 'unknown');
});

test('extractReferenceEntryFromPageItems isolates bibliography entries, handles 2-column pages, and rejects plain body pages', () => {
  const pageItems: PdfTextItemBox[] = [
    { str: 'References', x: 60, y: 740, width: 80, height: 12 },
    { str: '[1] Ashish Vaswani et al. Attention is all you need for trans-', x: 60, y: 710, width: 220, height: 10 },
    { str: 'formers. NeurIPS, 2017. https://arxiv.org/abs/1706.03762', x: 74, y: 696, width: 200, height: 10 },
    { str: '[2] Jacob Devlin et al. BERT. NAACL, 2019.', x: 60, y: 676, width: 210, height: 10 },
    // Right column items to prove 2-column separation works
    { str: '[10] Kaiming He et al. Deep Residual Learning.', x: 320, y: 740, width: 210, height: 10 },
    { str: 'CVPR, 2016.', x: 334, y: 726, width: 80, height: 10 },
    { str: '[11] Alex Krizhevsky et al. ImageNet Classification.', x: 320, y: 710, width: 220, height: 10 },
    { str: 'NeurIPS, 2012.', x: 334, y: 696, width: 90, height: 10 },
    { str: '[12] Yann LeCun et al. Deep Learning. Nature, 2015.', x: 320, y: 676, width: 220, height: 10 },
    { str: '[13] Ian Goodfellow et al. GANs. NeurIPS, 2014.', x: 320, y: 656, width: 220, height: 10 },
    // Add enough left column items so 2-column threshold triggers
    { str: '[3] Alec Radford et al. GPT-2. 2019.', x: 60, y: 656, width: 200, height: 10 },
    { str: '[4] Tom Brown et al. GPT-3. 2020.', x: 60, y: 636, width: 200, height: 10 },
    { str: '[5] Colin Raffel et al. T5. 2020.', x: 60, y: 616, width: 200, height: 10 },
  ];

  const entry = extractReferenceEntryFromPageItems({
    items: pageItems,
    targetY: 712,
    targetX: 60,
    pageWidth: 612,
    requireBibliographySignal: true,
  });
  assert.ok(entry);
  assert.equal(entry.text, '[1] Ashish Vaswani et al. Attention is all you need for transformers. NeurIPS, 2017. https://arxiv.org/abs/1706.03762');

  const links: PdfLinkAnnotationBox[] = [
    { url: 'https://arxiv.org/abs/1706.03762', left: 110, bottom: 694, right: 270, top: 706 },
    { url: 'https://example.org/other', left: 320, bottom: 694, right: 420, top: 706 },
  ];
  assert.equal(findEmbeddedUrlInEntryBounds(links, entry), 'https://arxiv.org/abs/1706.03762');

  // Plain body page (like viewer.spec.ts page 3) must NOT trigger citation lookup
  const nonBib = extractReferenceEntryFromPageItems({
    items: [{ str: 'Final page three.', x: 60, y: 700, width: 150, height: 20 }],
    targetY: 700,
    targetX: 60,
    pageWidth: 612,
    requireBibliographySignal: true,
  });
  assert.equal(nonBib, null);
});

test('lookupAcademicPaperOnOpenAlex cascades fallbacks, forwards api_key, caches results, and reports auth/rate errors', async () => {
  const seenUrls: string[] = [];
  const fakeWork = {
    id: 'https://openalex.org/W2963403868',
    doi: 'https://doi.org/10.48550/arXiv.1706.03762',
    title: 'Attention Is All You Need',
    publication_year: 2017,
    cited_by_count: 100000,
    authorships: [{ author: { display_name: 'Ashish Vaswani' } }],
  };

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (seenUrls.length === 1) {
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ results: [fakeWork] }), { status: 200 });
  };

  const query = {
    kind: 'arxiv' as const,
    arxivId: '1706.03762',
    doi: '10.48550/arXiv.1706.03762',
  };

  const first = await lookupAcademicPaperOnOpenAlex(query, {
    apiKey: 'secret-test-key',
    fetchImpl: mockFetch,
  });
  assert.equal(first.found, true);
  assert.equal(first.paper?.title, 'Attention Is All You Need');
  assert.equal(seenUrls.length, 2);
  assert.equal(new URL(seenUrls[0]).searchParams.get('api_key'), 'secret-test-key');

  // Second call hits cache without extra network requests
  const second = await lookupAcademicPaperOnOpenAlex(query, {
    apiKey: 'secret-test-key',
    fetchImpl: mockFetch,
  });
  assert.equal(second.found, true);
  assert.equal(seenUrls.length, 2);

  // Auth errors surface clearly
  await assert.rejects(
    () =>
      lookupAcademicPaperOnOpenAlex(
        { kind: 'doi', doi: '10.1000/auth-failure-test' },
        {
          skipCache: true,
          fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
        },
      ),
    /authentication failed/i,
  );

  // Rate limit errors surface clearly
  await assert.rejects(
    () =>
      lookupAcademicPaperOnOpenAlex(
        { kind: 'doi', doi: '10.1000/rate-limit-test' },
        {
          skipCache: true,
          fetchImpl: async () => new Response('Too Many Requests', { status: 429 }),
        },
      ),
    /rate limit/i,
  );
});
