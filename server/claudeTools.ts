/** What a connected Claude can do in Halo: look things up, and show a card that changes nothing, to see how Claude treats it. */
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Request, Response } from 'express';
import { createMcpHandler, McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { CalendarDeps } from './calendar.js';
import type { Connection } from './claude.js';
import { CARD_PAGE } from './claudeCard.js';
import { ABOUT_HALO, addLookups } from './claudeLookups.js';
import { sha256 } from './db.js';
import { HttpError } from './http.js';
import { appUrl } from './url.js';

const CARD_URI = 'ui://halo/card.html';
const CARD_TYPE = 'text/html;profile=mcp-app';
const CARDS = 'io.modelcontextprotocol/ui';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const CARD_MS = 60 * 60 * 1000;
const PER_HOUR = 180;
/** Kept for the button. The AI must not see these. */
const FOR_THE_CARD = { ui: { visibility: ['app'] } };
const TEST_CARD = { title: 'Test card', lines: ['This checks how Claude handles Halo’s buttons.', 'Nothing in Halo changes, whatever you press.'], confirm: 'Confirm', leave: 'Leave as is' };
const SAID = {
  waiting: '',
  confirmed: 'Confirmed. Nothing was saved, because this is a test.',
  left: 'Left as is.',
  expired: 'This card has expired. Ask Claude for a new one.',
};

interface CardRow { id: string; connection_id: string; key_hash: string; card: typeof TEST_CARD; state: 'waiting' | 'confirmed' | 'left'; expires_at: string }

/** Whether the app that is asking can show cards. Most requests don't say. */
export function showsCards(body: unknown): boolean | undefined {
  const params = (body as { params?: { capabilities?: object; _meta?: Record<string, object> } } | undefined)?.params;
  const said = ((body as { method?: string })?.method === 'initialize' ? params?.capabilities : params?._meta?.[CAPABILITIES]) as { extensions?: Record<string, { mimeTypes?: string[] }> } | undefined;
  return said && !!said.extensions?.[CARDS]?.mimeTypes?.includes(CARD_TYPE);
}

function haloFor(connection: Connection, deps: CalendarDeps): McpServer {
  const { db, now } = deps;
  const server = new McpServer({ name: 'halo', title: 'Halo', version: '1.1.0' }, { instructions: ABOUT_HALO });
  const table = () => db().client.from('claude_cards');

  /** Problems that are safe to show go to Claude as text. Anything else is logged, and Claude only hears that it failed. */
  const answering = <A>(fn: (args: A) => Promise<CallToolResult>) => async (args: A): Promise<CallToolResult> => {
    try {
      await db().limit('claude', connection.user_email, PER_HOUR, 60 * 60);
      return await fn(args);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error('Claude request failed:', e);
      return { isError: true, content: [{ type: 'text', text: e instanceof HttpError ? e.message : 'Something went wrong in Halo. Nothing was changed.' }] };
    }
  };
  const find = async (id: string) => {
    if (!z.uuid().safeParse(id).success) return null;
    const row = await db().one<CardRow>('claude_cards', 'id,connection_id,key_hash,card,state,expires_at', { id, connection_id: connection.id });
    return row && new Date(row.expires_at) > now() ? row : null;
  };
  const view = (row: CardRow | null): CallToolResult => {
    const state = row?.state ?? 'expired';
    return { content: [{ type: 'text', text: SAID[state] || 'Waiting for the person.' }], structuredContent: { state, said: SAID[state], ...(row?.card ?? { title: 'Halo', lines: [] }) } };
  };

  addLookups(server, connection, deps, answering);

  server.registerTool('showTestCard', {
    title: 'Show a test card',
    description: 'Shows a test card from Halo in this chat. It changes nothing. Use it when the person asks for a Halo test card.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: CARD_URI } },
  }, answering(async () => {
    const old = await table().delete().lt('expires_at', now().toISOString());
    if (old.error) throw old.error;
    const key = randomBytes(32).toString('base64url');
    const { data, error } = await table().insert({ connection_id: connection.id, key_hash: sha256(key), card: TEST_CARD, expires_at: new Date(now().getTime() + CARD_MS).toISOString() }).select('id');
    if (error) throw error;
    return {
      content: [{ type: 'text', text: 'Halo is showing the card to the person. Only the person can press its buttons. Don’t say that it is confirmed: you can’t see what they press until they tell you.' }],
      structuredContent: { card: data[0].id },
      _meta: { 'halo/key': key },
    };
  }));

  server.registerTool('openCard', {
    title: 'Read a card', description: 'Used by the card itself.', annotations: { readOnlyHint: true, openWorldHint: false }, _meta: FOR_THE_CARD,
    inputSchema: z.object({ card: z.string() }),
  }, answering(async ({ card }) => view(await find(card))));

  server.registerTool('settleCard', {
    title: 'Answer a card', description: 'Used by the card’s buttons, when the person presses one.', annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, _meta: FOR_THE_CARD,
    inputSchema: z.object({ card: z.string(), key: z.string(), confirm: z.boolean() }),
  }, answering(async ({ card, key, confirm }) => {
    const row = await find(card);
    if (!row) return view(null);
    if (sha256(key) !== row.key_hash) throw new HttpError(403, 'Only the person can press this card’s buttons.');
    const { error } = await table().update({ state: confirm ? 'confirmed' : 'left' }).eq('id', row.id).eq('state', 'waiting');
    if (error) throw error;
    return view(await find(card));
  }));

  server.registerResource('card', CARD_URI, { title: 'Halo card', mimeType: CARD_TYPE }, async () => ({
    contents: [{ uri: CARD_URI, mimeType: CARD_TYPE, text: CARD_PAGE, _meta: { ui: { prefersBorder: true } } }],
  }));
  return server;
}

/** Passes one request from Express to the official library and back. */
export async function answerClaude(req: Request, res: Response, connection: Connection, deps: CalendarDeps): Promise<void> {
  const headers = new Headers();
  for (const name of ['accept', 'content-type', 'mcp-protocol-version', 'mcp-method', 'mcp-name']) { const v = req.headers[name]; if (typeof v === 'string') headers.set(name, v); }
  const post = req.method === 'POST';
  const handler = createMcpHandler(() => haloFor(connection, deps), { onerror: (e) => console.error('Claude connection:', e.message) });
  const reply = await handler.fetch(new Request(`${appUrl(req)}/mcp`, { method: req.method, headers, ...(post ? { body: JSON.stringify(req.body) } : {}) }), post ? { parsedBody: req.body } : undefined);
  res.status(reply.status);
  reply.headers.forEach((value, name) => { if (name !== 'cache-control') res.setHeader(name, value); });
  if (reply.body) Readable.fromWeb(reply.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res); else res.end();
}
