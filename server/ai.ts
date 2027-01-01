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

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;
export interface CompletionRequest { messages: Message[]; tools: boolean; json: boolean }
export type Complete = (request: CompletionRequest) => Promise<OpenAI.Chat.Completions.ChatCompletionMessage>;

/** The list of actions is Halo's, so nobody can send the AI others. */
const TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = ACTIONS.map(({ name, description, inputs, required = [] }) => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties: inputs, required } },
}));

export function aiFromEnv(send?: typeof fetch): Complete | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const openai = new OpenAI({ apiKey, fetch: send });
  return async ({ messages, tools, json }) => {
    const r = await openai.chat.completions.create({
      model: AI_MODEL, max_completion_tokens: MAX_REPLY_TOKENS, store: false, messages,
      // This model refuses tools here unless its reasoning is off
      ...(tools ? { tools: TOOLS, tool_choice: 'auto' as const, reasoning_effort: 'none' as const } : {}),
      ...(json ? { response_format: { type: 'json_object' as const } } : {}),
    });
    return r.choices[0].message;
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
