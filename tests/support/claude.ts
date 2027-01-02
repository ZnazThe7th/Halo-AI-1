/** Plays Claude with the official client library. */
import { createHash, randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { Halo } from './halo';

export const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
export const CLAUDE = 'https://claude.ai/oauth/mcp-client-metadata';
export const CARDS = { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } };

export function claudeAt(halo: () => Halo) {
  /** What Claude puts in the address it opens. */
  function asking(over: Record<string, string> = {}) {
    const verifier = randomBytes(32).toString('base64url');
    return { verifier, request: {
      response_type: 'code', client_id: CLAUDE, redirect_uri: CALLBACK, state: 'abc 123', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), scope: 'halo', resource: `${halo().url}/mcp`, ...over,
    } };
  }
  const approve = (cookie: string | undefined, request: object, allow = true, timezone?: string) => halo().call('POST', '/api/claude/approve', { cookie, body: { request, allow, timezone } });
  async function token(form: Record<string, string>) {
    const res = await fetch(`${halo().url}/api/claude/token`, { method: 'POST', body: new URLSearchParams(form) });
    return { status: res.status, body: await res.json() as any };
  }
  async function connect(who?: { email: string; cookie: string }, timezone?: string) {
    const owner = who ?? await halo().signup();
    const { verifier, request } = asking();
    const { body } = await approve(owner.cookie, request, true, timezone);
    const code = new URL(body.redirect).searchParams.get('code')!;
    const redeem = (over: Record<string, string> = {}) => token({ grant_type: 'authorization_code', client_id: CLAUDE, redirect_uri: CALLBACK, code, code_verifier: verifier, resource: `${halo().url}/mcp`, ...over });
    return { owner, code, redeem };
  }
  const renew = (refresh_token: string, over: Record<string, string> = {}) => token({ grant_type: 'refresh_token', client_id: CLAUDE, refresh_token, ...over });
  const raw = (key: string | null, body: object = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) => fetch(`${halo().url}/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body),
  });
  const works = async (key: string) => (await raw(key)).status;
  async function claude(key: string, capabilities: object = CARDS) {
    const client = new Client({ name: 'claude', version: '1' }, { capabilities });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${halo().url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    return client;
  }
  const signedIn = async (who?: { email: string; cookie: string }) => { const c = await connect(who); const { body } = await c.redeem(); return { ...c, key: body.access_token as string, refresh: body.refresh_token as string }; };
  return { asking, approve, connect, token, renew, raw, works, claude, signedIn };
}
