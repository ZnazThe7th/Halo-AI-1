import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const config = () => JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
/** Vercel matches a rewrite's source against the whole path and uses the first match. */
const destination = (path: string) =>
  config().rewrites.find((r: any) => new RegExp(`^${r.source.replace(/:\w+/g, '[^/]+')}$`).test(path))?.destination;

test('vercel.json is valid, so deployments can start', () => { expect(config).not.toThrow(); });
test('customer links open the app', () => {
  expect(destination('/book/harmony-studio')).toBe('/index.html');
  expect(destination('/rate/abc123')).toBe('/index.html');
  expect(destination('/join/abc123')).toBe('/index.html');
});
test('API calls still reach the API', () => { expect(destination('/api/public/book/x')).toBe('/api'); });
test('Claude reaches the API, and the person who connects it reaches the app', () => {
  for (const path of ['/mcp', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) expect(destination(path)).toBe('/api');
  expect(destination('/connect')).toBe('/index.html');
});
