import { afterAll, beforeAll, expect, test } from 'vitest';
import { aiFromEnv } from '../server/ai';
import { startHalo, type Halo } from './support/halo';

let halo: Halo;
const calls: any[] = [];
const complete = async (request: any) => { calls.push(request); return { role: 'assistant', content: 'hello' }; };
beforeAll(async () => { halo = await startHalo({ deps: { complete } }); });
afterAll(() => halo.close());
const ask = (body: object, cookie?: string) => halo.call('POST', '/api/ai/chat', { body, cookie });
const messages = [{ role: 'user', content: 'hi' }];

test('AI is only for signed-in owners', async () => {
  expect((await ask({ messages })).status).toBe(401);
  expect(calls).toHaveLength(0);
});

test('the server chooses the model and the limits, not the browser', async () => {
  const { cookie } = await halo.signup();
  const r = await ask({ messages, model: 'most-expensive', max_tokens: 999999 }, cookie);
  expect(r).toMatchObject({ status: 200, body: { message: { content: 'hello' } } });
  expect(calls.at(-1)).toEqual({ messages, tools: false, json: false });
});

test('oversized requests are refused', async () => {
  const { cookie } = await halo.signup();
  expect((await ask({ messages: [{ role: 'user', content: 'x'.repeat(60_000) }] }, cookie)).status).toBe(400);
  expect((await ask({ messages: 'hi' }, cookie)).status).toBe(400);
});

test('one account cannot run up an unlimited bill', async () => {
  const { cookie } = await halo.signup();
  const statuses = [];
  for (let i = 0; i < 181; i++) statuses.push((await ask({ messages }, cookie)).status);
  expect(statuses.filter((s) => s === 200)).toHaveLength(180);
  expect(statuses.at(-1)).toBe(429);
});

test('without a key it says AI is not set up', async () => {
  const off = await startHalo({ deps: { complete: null } });
  const { cookie } = await off.signup();
  expect((await off.call('POST', '/api/ai/chat', { cookie, body: { messages } })).status).toBe(503);
  await off.close();
});

test('OpenAI gets a model that keeps working after January 14, and is asked not to store anything', async () => {
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-only';
  let sent: any;
  const openai = (async (_url: unknown, init: RequestInit) => { sent = JSON.parse(String(init.body)); return Response.json({ choices: [{ message: { role: 'assistant', content: 'hi' } }] }); }) as typeof fetch;
  await aiFromEnv(openai)!({ messages: [{ role: 'user', content: 'hi' }], tools: true, json: false });
  if (before === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = before;
  expect(sent).toMatchObject({ model: 'gpt-6-luna', store: false });
  expect(sent.tools.length).toBeGreaterThan(0);
  expect(sent).not.toHaveProperty('max_tokens');
  expect(sent.reasoning_effort).toBe('none'); // Otherwise OpenAI refuses requests that come with actions
});
