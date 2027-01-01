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

/** What OpenAI is sent for a request, and what Halo makes of a reply. */
async function through(request: object, output: object[], status = 'completed') {
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-only';
  let sent: any, address = '';
  const openai = (async (url: unknown, init: RequestInit) => { address = String(url); sent = JSON.parse(String(init.body)); return Response.json({ id: 'r', object: 'response', status, output }); }) as typeof fetch;
  try {
    return { message: await aiFromEnv(openai)!({ messages: [{ role: 'user', content: 'hi' }], tools: false, json: false, ...request }), sent, address };
  } finally {
    if (before === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = before;
  }
}
const says = (text: string) => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] });

test('OpenAI gets a model that keeps working after January 14, may think a little, and is asked not to store anything', async () => {
  const { sent, address, message } = await through({ tools: true }, [says('hello')]);
  expect(address).toMatch(/\/responses$/); // Its other address allows actions only without thinking
  expect(sent).toMatchObject({ model: 'gpt-6-luna', store: false, reasoning: { effort: 'low' }, input: [{ role: 'user', content: 'hi' }] });
  expect(sent.max_output_tokens).toBeGreaterThan(0);
  expect(sent.tools.find((t: any) => t.name === 'moveAppointment')).toMatchObject({ type: 'function', strict: false, parameters: { type: 'object', required: ['who'] } });
  expect(message).toEqual({ role: 'assistant', content: 'hello' });
  expect((await through({ json: true }, [says('{}')])).sent).toMatchObject({ text: { format: { type: 'json_object' } } });
  expect((await through({}, [says('hi')])).sent).not.toHaveProperty('tools');
});

test('actions and their results go back and forth', async () => {
  const call = { id: 'c1', type: 'function' as const, function: { name: 'getWork', arguments: '{"from":"2027-01-05"}' } };
  const { sent } = await through({ tools: true, messages: [
    { role: 'system', content: 'rules' }, { role: 'user', content: 'hours?' }, { role: 'assistant', content: 'Looking.', tool_calls: [call] }, { role: 'tool', tool_call_id: 'c1', content: '{"found":1}' },
  ] }, [says('one')]);
  expect(sent.input).toEqual([
    { role: 'system', content: 'rules' }, { role: 'user', content: 'hours?' }, { role: 'assistant', content: 'Looking.' },
    { type: 'function_call', call_id: 'c1', name: 'getWork', arguments: '{"from":"2027-01-05"}' }, { type: 'function_call_output', call_id: 'c1', output: '{"found":1}' },
  ]);
  const { message } = await through({ tools: true }, [{ type: 'reasoning', id: 'x', summary: [] }, { type: 'function_call', id: 'f', call_id: 'c2', name: 'getWork', arguments: '{}' }]);
  expect(message).toEqual({ role: 'assistant', content: null, tool_calls: [{ id: 'c2', type: 'function', function: { name: 'getWork', arguments: '{}' } }] });
});

test('an answer that was cut off is a failure, not half an answer', async () => {
  await expect(through({}, [says('You have')], 'incomplete')).rejects.toThrow(/incomplete/);
});
