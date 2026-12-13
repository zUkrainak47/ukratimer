import { expect, test } from 'vitest';
import { fetchRelease } from './updates.ts';

const url = new URL('https://example.test/timer-beta/sw.js?v=old');
const signal = new AbortController().signal;
const id = 'a1234567890123456789';
const meta = '<meta name="ukra-build" content="' + id + '">';
const html = '<!DOCTYPE html>\n<html lang="en">\n<head>' + meta + '</head><body></body></html>';

function host(change: Partial<Response> = {}, body = html): typeof fetch {
  return async (input, options) => {
    expect(options).toMatchObject({ cache: 'no-store', mode: 'same-origin', redirect: 'error', signal });
    expect(String(input)).toMatch(/^https:\/\/example\.test\/timer-beta\/index\.html\?ukra-check=.+/);
    return Object.defineProperties(
      new Response(body, { headers: { 'Content-Type': 'text/html; charset=UTF-8' } }),
      Object.fromEntries(
        Object.entries({ url: String(input), type: 'basic', ...change }).map(([key, value]) => [
          key,
          { value },
        ]),
      ),
    );
  };
}

test('only a same-origin HTML response for the exact cache-bypassing request verifies the release', async () => {
  await expect(fetchRelease(url, signal, host())).resolves.toBe(id);
  for (const change of [
    { status: 204 },
    { redirected: true },
    { type: 'opaque' as const },
    { url: url.href },
    { headers: new Headers({ 'Content-Type': 'text/plain' }) },
  ]) {
    await expect(fetchRelease(url, signal, host(change))).rejects.toThrow('Invalid release response');
  }
});
test('rejects duplicate, spoofed, malformed and truncated markers', async () => {
  for (const body of [
    html.replace(id, 'bad'),
    html.replace(meta, ''),
    html.replace(meta, meta + meta),
    html.replace(meta, '<!--' + meta + '-->'),
    html.slice(0, -8),
  ]) {
    await expect(fetchRelease(url, signal, host({}, body))).rejects.toThrow('Invalid release marker');
  }
});
