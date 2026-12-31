import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { build } from 'vite';

const SECRETS = ['OPENAI_API_KEY', 'VITE_OPENAI_API_KEY', 'RESEND_API_KEY', 'VITE_RESEND_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'GEMINI_API_KEY', 'API_KEY'];
let out: string;
let files: { name: string; text: string }[];

beforeAll(async () => {
  for (const s of SECRETS) process.env[s] = `CANARY-${s}`;
  out = mkdtempSync(join(tmpdir(), 'halo-build-'));
  await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
  files = (readdirSync(out, { recursive: true }) as string[])
    .filter((f) => /\.(js|css|html|json|map)$/.test(f))
    .map((name) => ({ name, text: readFileSync(join(out, name), 'utf8') }));
});
afterAll(() => rmSync(out, { recursive: true, force: true }));

test('no secret reaches the files sent to visitors', () => {
  expect(files.length).toBeGreaterThan(2);
  const leaks = files.flatMap((f) => SECRETS.filter((s) => f.text.includes(`CANARY-${s}`)).map((s) => `${s} in ${f.name}`));
  expect(leaks).toEqual([]);
});

test('the page loads no code or styles from third-party CDNs', () => {
  const html = files.find((f) => f.name === 'index.html')!.text;
  expect(html).not.toMatch(/cdn\.tailwindcss\.com|esm\.sh/);
});
