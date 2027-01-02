/** Lets a person's own Claude into their Halo account, following the published standard: OAuth 2.1 with PKCE. */
import { createHash, randomBytes } from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import { currentEmail } from './auth.js';
import { rememberTimezone, type CalendarDeps } from './calendar.js';
import { answerClaude, showsCards } from './claudeTools.js';
import { sha256 } from './db.js';
import { HttpError, route } from './http.js';
import { appUrl } from './url.js';

/** The only place a sign-in result is ever sent, so an app that only looks like Claude gets nothing. */
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CLAUDE_HOST = /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/;
const SCOPE = 'halo';
const MINUTE_MS = 60_000;
const CODE_MS = 5 * MINUTE_MS;
const KEY_SECONDS = 60 * 60;
const UNUSED_MS = 90 * 24 * 60 * MINUTE_MS;
/** Two of Claude's computers may renew at the same moment. After this, the old key in use again means that someone copied it. */
const SAME_MOMENT_MS = MINUTE_MS;
const NOT_CLAUDE = "This request didn't come from Claude, so Halo stopped it.";
const INCOMPLETE = 'Something is missing from this request. Go back to Claude and try connecting again.';

export interface Connection { id: string; user_email: string; shows_cards: boolean; last_used_at: string | null }
interface Row extends Connection {
  client_id: string; code_challenge: string; code_expires_at: string; code_used: boolean;
  access_expires_at: string | null; refresh_expires_at: string | null; renewed_at: string | null; created_at: string;
}
const COLUMNS = 'id,user_email,client_id,code_challenge,code_expires_at,code_used,access_expires_at,refresh_expires_at,renewed_at,shows_cards,created_at,last_used_at';

/** A refusal in the words the standard gives for it. */
class Refused extends Error { constructor(readonly code: 'invalid_grant' | 'unsupported_grant_type') { super(code); } }

const secret = () => randomBytes(32).toString('base64url');
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const addressOf = (req: Request) => `${appUrl(req)}/mcp`;

function fromClaude(id: string): boolean {
  try { const url = new URL(id); return url.protocol === 'https:' && CLAUDE_HOST.test(url.hostname); } catch { return false; }
}

/** What Claude asks for when it sends a person to Halo. Throws unless every part is right. */
function checked(asked: Record<string, unknown>, address: string) {
  const clientId = text(asked.client_id);
  if (!fromClaude(clientId) || asked.redirect_uri !== CALLBACK) throw new HttpError(400, NOT_CLAUDE);
  const challenge = text(asked.code_challenge);
  const complete = asked.response_type === 'code' && asked.code_challenge_method === 'S256' && /^[\w-]{43}$/.test(challenge) && (asked.resource === undefined || asked.resource === address);
  if (!complete) throw new HttpError(400, INCOMPLETE);
  return { clientId, challenge, state: text(asked.state) };
}

export function claudeRoutes(app: Express, deps: CalendarDeps): void {
  const { db, now } = deps;
  const table = () => db().client.from('claude_connections');
  const inMs = (ms: number) => new Date(now().getTime() + ms).toISOString();
  const end = async (match: Record<string, string>) => { const { error } = await table().delete().match(match); if (error) throw error; };

  // ---- How Claude finds its way ----

  const about = (req: Request, res: Response) => {
    res.json({ resource: addressOf(req), resource_name: 'Halo', authorization_servers: [appUrl(req)], scopes_supported: [SCOPE], bearer_methods_supported: ['header'] });
  };
  app.get('/.well-known/oauth-protected-resource', about);
  app.get('/.well-known/oauth-protected-resource/mcp', about);
  app.get('/.well-known/oauth-authorization-server', (req, res) => {
    const url = appUrl(req);
    res.json({
      issuer: url, authorization_endpoint: `${url}/connect`, token_endpoint: `${url}/api/claude/token`, scopes_supported: [SCOPE],
      response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    });
  });

  // ---- The person agrees, or not ----

  app.get('/api/claude/request', route(async (req, res) => { checked(req.query, addressOf(req)); res.json({ ok: true }); }));

  app.post('/api/claude/approve', route(async (req, res) => {
    const { clientId, challenge, state } = checked(req.body?.request ?? {}, addressOf(req));
    const back = new URL(CALLBACK);
    if (req.body.allow === true) {
      const email = await currentEmail(req, deps);
      await db().limit('claude-connect', email, 20, 60 * 60);
      await rememberTimezone(deps, email, req.body.timezone); // So that "today" is right in Claude
      const unfinished = await table().delete().eq('code_used', false).lt('code_expires_at', now().toISOString());
      if (unfinished.error) throw unfinished.error;
      const code = secret();
      const { error } = await table().insert({ user_email: email, client_id: clientId, code_hash: sha256(code), code_challenge: challenge, code_expires_at: inMs(CODE_MS), created_at: now().toISOString() });
      if (error) throw error;
      back.searchParams.set('code', code);
    } else {
      back.searchParams.set('error', 'access_denied');
    }
    if (state) back.searchParams.set('state', state);
    back.searchParams.set('iss', appUrl(req));
    res.json({ redirect: back.href });
  }));

  // ---- Keys ----

  const find = (match: Record<string, string>) => db().one<Row>('claude_connections', COLUMNS, match);

  /** New keys for a connection, if it is still in the state that `only` describes. */
  async function keysFor(row: Row, only: Record<string, string | boolean>, more: Record<string, unknown>) {
    const [access, refresh] = [secret(), secret()];
    const { data, error } = await table().update({
      ...more, access_hash: sha256(access), access_expires_at: inMs(KEY_SECONDS * 1000), refresh_hash: sha256(refresh), refresh_expires_at: inMs(UNUSED_MS), renewed_at: now().toISOString(),
    }).match({ id: row.id, ...only }).select('id');
    if (error) throw error;
    if (!data.length) throw new Refused('invalid_grant');
    return { access_token: access, token_type: 'Bearer', expires_in: KEY_SECONDS, refresh_token: refresh, scope: SCOPE };
  }

  async function firstKeys(form: Record<string, unknown>, address: string) {
    const row = await find({ code_hash: sha256(text(form.code)) });
    if (!row) throw new Refused('invalid_grant');
    if (row.code_used) { await end({ id: row.id }); throw new Refused('invalid_grant'); }
    const proven = createHash('sha256').update(text(form.code_verifier)).digest('base64url') === row.code_challenge;
    const asked = form.client_id === row.client_id && form.redirect_uri === CALLBACK && (form.resource === undefined || form.resource === address);
    if (!proven || !asked || new Date(row.code_expires_at) <= now()) throw new Refused('invalid_grant');
    const keys = await keysFor(row, { code_used: false }, { code_used: true, last_used_at: now().toISOString() });
    // One connection for each person, so Disconnect never leaves another one open
    const others = await table().delete().eq('user_email', row.user_email).eq('code_used', true).neq('id', row.id);
    if (others.error) throw others.error;
    return keys;
  }

  async function renewedKeys(form: Record<string, unknown>) {
    const hash = sha256(text(form.refresh_token));
    const row = await find({ refresh_hash: hash });
    if (!row) {
      const copied = await find({ old_refresh_hash: hash });
      if (copied && now().getTime() - Date.parse(copied.renewed_at!) > SAME_MOMENT_MS) await end({ id: copied.id });
      throw new Refused('invalid_grant');
    }
    if (form.client_id !== row.client_id || new Date(row.refresh_expires_at!) <= now()) throw new Refused('invalid_grant');
    return keysFor(row, { refresh_hash: hash }, { old_refresh_hash: hash });
  }

  app.post('/api/claude/token', express.urlencoded({ extended: false, limit: '20kb' }), route(async (req, res) => {
    const form = (req.body ?? {}) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (form.grant_type === 'authorization_code') res.json(await firstKeys(form, addressOf(req)));
      else if (form.grant_type === 'refresh_token') res.json(await renewedKeys(form));
      else throw new Refused('unsupported_grant_type');
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      res.status(400).json({ error: e.code });
    }
  }));

  // ---- What Claude asks ----

  app.all('/mcp', route(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const key = /^Bearer ([\w-]+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const row = key ? await find({ access_hash: sha256(key) }) : null;
    if (!row || new Date(row.access_expires_at!) <= now()) {
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${appUrl(req)}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"${key ? ', error="invalid_token"' : ''}`);
      res.status(401).json({ error: 'Connect Claude to Halo first.' });
      return;
    }
    const cards = showsCards(req.body) ?? row.shows_cards;
    const quiet = now().getTime() - Date.parse(row.last_used_at ?? row.created_at) > MINUTE_MS;
    if (quiet || cards !== row.shows_cards) {
      const { error } = await table().update({ last_used_at: now().toISOString(), shows_cards: cards }).eq('id', row.id);
      if (error) throw error;
    }
    await answerClaude(req, res, { ...row, shows_cards: cards }, deps);
  }));

  // ---- Settings ----

  app.get('/api/claude', route(async (req, res) => {
    const row = await db().one<Row>('claude_connections', COLUMNS, { user_email: await currentEmail(req, deps), code_used: true });
    const open = row && new Date(row.refresh_expires_at!) > now();
    res.json({ address: addressOf(req), connected: open ? { since: new Date(row.created_at).toISOString(), lastUsed: new Date(row.last_used_at!).toISOString() } : null });
  }));
  app.delete('/api/claude', route(async (req, res) => { await end({ user_email: await currentEmail(req, deps) }); res.json({ success: true }); }));
}
