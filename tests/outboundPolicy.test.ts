import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPrivateIpv4,
  isPrivateIpv6,
  validateRemotePdfUrl,
} from '../core/pdf/outboundPolicy.ts';
import { fetchRemotePdfWithSafeRedirects } from '../shell/server/outboundPdfFetch.ts';

test('validateRemotePdfUrl rejects non-http(s), local, and private IPv4/IPv6 hosts and strips credentials', () => {
  const safe = validateRemotePdfUrl('https://user:pass@cdn.example.com/papers/doc.pdf?x=1');
  assert.equal(safe.href, 'https://cdn.example.com/papers/doc.pdf?x=1');
  assert.equal(safe.username, '');
  assert.equal(safe.password, '');

  for (const blocked of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'ftp://files.example.com/doc.pdf',
    'http://localhost/doc.pdf',
    'http://sub.localhost/doc.pdf',
    'http://printer.local/doc.pdf',
    'http://metadata.internal/doc.pdf',
    'http://127.0.0.1/doc.pdf',
    'http://10.0.0.5/doc.pdf',
    'http://172.16.4.1/doc.pdf',
    'http://192.168.1.1/doc.pdf',
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/doc.pdf',
    'http://[::1]/doc.pdf',
    'http://[fe80::1]/doc.pdf',
    'http://[fc00::1]/doc.pdf',
    'http://[fd12::1]/doc.pdf',
  ]) {
    assert.throws(() => validateRemotePdfUrl(blocked), `Expected ${blocked} to be rejected`);
  }

  assert.equal(isPrivateIpv4('8.8.8.8'), false);
  assert.equal(isPrivateIpv4('172.32.0.1'), false);
  assert.equal(isPrivateIpv6('2606:4700:4700::1111'), false);
});

test('fetchRemotePdfWithSafeRedirects re-validates every redirect hop and caps redirect count', async () => {
  const visited: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    visited.push(url);
    if (url === 'https://a.example/start.pdf') {
      return new Response(null, { status: 302, headers: { location: 'https://b.example/final.pdf' } });
    }
    return new Response('PDF', { status: 200 });
  };
  const ok = await fetchRemotePdfWithSafeRedirects(new URL('https://a.example/start.pdf'), 'bytes=0-10', fakeFetch);
  assert.equal(ok.status, 200);
  assert.deepEqual(visited, ['https://a.example/start.pdf', 'https://b.example/final.pdf']);

  const ssrfRedirect: typeof fetch = async () =>
    new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret.pdf' } });
  await assert.rejects(
    fetchRemotePdfWithSafeRedirects(new URL('https://a.example/start.pdf'), null, ssrfRedirect),
    /Private network/,
  );

  const loopFetch: typeof fetch = async (input) =>
    new Response(null, { status: 302, headers: { location: `${String(input)}x` } });
  await assert.rejects(
    fetchRemotePdfWithSafeRedirects(new URL('https://a.example/loop'), null, loopFetch),
    /redirected too many times/,
  );
});
