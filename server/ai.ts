/** AI requests go through here so the OpenAI key never leaves the server. */
import type { Express } from 'express';
import OpenAI from 'openai';
import { currentEmail, type AuthDeps } from './auth.js';
import { HttpError, route } from './http.js';
import { ACTIONS } from '../shared/assistant.js';

const AI_MODEL = 'gpt-6-luna';
/** Counts the model's own thinking too, so it is more than the longest answer. */
const MAX_REPLY_TOKENS = 4000;
const MAX_MESSAGES = 60;
const MAX_CHARS = 50_000;
/** One question takes up to three trips to the AI, so this is 60 questions or more. */
const PER_HOUR = 180;

/** The shape the browser sends and gets. */
interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
interface Message { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string }
export interface CompletionRequest { messages: Message[]; tools: boolean; json: boolean }
export type Complete = (request: CompletionRequest) => Promise<Message>;

/** The list of actions is Halo's, so nobody can send the AI others. */
const TOOLS: OpenAI.Responses.FunctionTool[] = ACTIONS.map(({ name, description, inputs, required = [] }) => ({
  type: 'function', name, description, strict: false, parameters: { type: 'object', properties: inputs, required },
}));

const toInput = (messages: Message[]): OpenAI.Responses.ResponseInputItem[] => messages.flatMap((m): OpenAI.Responses.ResponseInputItem[] => {
  if (m.role === 'tool') return [{ type: 'function_call_output', call_id: m.tool_call_id ?? '', output: m.content ?? '' }];
  return [
    ...(m.content ? [{ role: m.role, content: m.content }] : []),
    ...(m.tool_calls ?? []).map((c) => ({ type: 'function_call' as const, call_id: c.id, name: c.function.name, arguments: c.function.arguments })),
  ];
});

export function aiFromEnv(send?: typeof fetch): Complete | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const openai = new OpenAI({ apiKey, fetch: send });
  return async ({ messages, tools, json }) => {
    const r = await openai.responses.create({
      model: AI_MODEL, max_output_tokens: MAX_REPLY_TOKENS, store: false, input: toInput(messages),
      // Without any thinking it mixed up "push back" and income with expenses
      reasoning: { effort: 'low' },
      ...(tools ? { tools: TOOLS } : {}),
      ...(json ? { text: { format: { type: 'json_object' as const } } } : {}),
    });
    if (r.status !== 'completed') throw new Error(`OpenAI's answer is ${r.status}`);
    const calls = r.output.flatMap((o): ToolCall[] => (o.type === 'function_call' ? [{ id: o.call_id, type: 'function', function: { name: o.name, arguments: o.arguments } }] : []));
    return { role: 'assistant', content: r.output_text || null, ...(calls.length ? { tool_calls: calls } : {}) };
  };
}

export function aiRoutes(app: Express, deps: AuthDeps & { complete: Complete | null }): void {
  app.post('/api/ai/chat', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    if (!deps.complete) throw new HttpError(503, 'Halo AI is not set up yet.');
    const { messages, tools, json } = req.body ?? {};
    if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES || JSON.stringify(messages).length > MAX_CHARS) {
      throw new HttpError(400, 'That conversation is too long. Please start a new one.');
    }
    await deps.db().limit('ai', email, PER_HOUR, 60 * 60);
    try {
      res.json({ message: await deps.complete({ messages, tools: tools === true, json: json === true }) });
    } catch (e) {
      console.error('AI request failed:', e);
      throw new HttpError(502, 'Halo AI could not answer just now. Please try again.');
    }
  }));
}
