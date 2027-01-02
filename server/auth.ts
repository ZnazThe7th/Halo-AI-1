import { randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Express, Request, Response } from 'express';
import { isEmail } from '../shared/booking.js';
import { sha256, type Db } from './db.js';
import { resetEmail, type SendMail } from './email.js';
import { HttpError, route } from './http.js';

const COOKIE = 'sessionId';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_MS = 15 * 60 * 1000;
const MINUTES = 60;
const BAD_CODE = 'That code is wrong or has expired.';

export interface AuthDeps { db: () => Db; now: () => Date; sendMail: SendMail | null }

/** Vercel sets x-real-ip itself, so a visitor can't fake it there. */
export const ip = (req: Request): string => String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? 'unknown');

const cookieOptions = () => ({
  httpOnly: true, sameSite: 'lax' as const, path: '/',
  secure: process.env.NODE_ENV === 'production' || process.env.VERCEL === '1',
});

export async function currentEmail(req: Request, { db, now }: Pick<AuthDeps, 'db' | 'now'>): Promise<string> {
  const token = req.cookies?.[COOKIE];
  if (typeof token === 'string' && token) {
    const s = await db().one<{ user_email: string; expires_at: string }>('sessions', 'user_email,expires_at', { token_hash: sha256(token) });
    if (s && new Date(s.expires_at) > now()) return s.user_email;
  }
  throw new HttpError(401, 'Not authenticated');
}

export function authRoutes(app: Express, deps: AuthDeps): void {
  const { db, now, sendMail } = deps;

  const signIn = async (email: string, res: Response) => {
    const token = randomBytes(32).toString('base64url');
    const { error } = await db().client.from('sessions').insert({
      token_hash: sha256(token), user_email: email, expires_at: new Date(now().getTime() + SESSION_MS).toISOString(),
    });
    if (error) throw error;
    res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });
    res.json({ email });
  };
  const emailFrom = (req: Request) => {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    if (!isEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
    return email;
  };
  const passwordFrom = (req: Request) => {
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Use at least 8 characters for your password.');
    return password;
  };
  /** Returns false if the account already exists. */
  const createAccount = async (email: string, password_hash: string | null) => {
    const { error } = await db().client.from('user_data').insert({ email, password_hash });
    if (error && error.code !== '23505') throw error;
    return !error;
  };

  app.post('/api/auth/google', route(async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) throw new HttpError(503, 'Google sign-in is not set up.');
    const accessToken = req.body?.accessToken;
    if (typeof accessToken !== 'string' || !accessToken) throw new HttpError(400, 'Access token required');
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
    const info = r.ok ? await r.json() as { aud?: string; email?: string; email_verified?: string | boolean } : {};
    // A token given to any other app must not open a Halo account.
    if (info.aud !== clientId || String(info.email_verified) !== 'true' || !info.email) throw new HttpError(401, 'Google sign-in failed. Please try again.');
    const email = info.email.toLowerCase().trim();
    await createAccount(email, null);
    await signIn(email, res);
  }));

  app.post('/api/auth/signup', route(async (req, res) => {
    const email = emailFrom(req);
    const password = passwordFrom(req);
    await db().limit('signup', ip(req), 10, 60 * MINUTES);
    if (!await createAccount(email, await bcrypt.hash(password, 10))) throw new HttpError(400, 'Email already registered');
    await signIn(email, res);
  }));

  app.post('/api/auth/email', route(async (req, res) => {
    const email = emailFrom(req);
    await db().limit('login-ip', ip(req), 50, 15 * MINUTES);
    await db().limit('login', `${ip(req)}|${email}`, 10, 15 * MINUTES);
    const user = await db().one<{ password_hash: string | null }>('user_data', 'password_hash', { email });
    if (!user?.password_hash || !await bcrypt.compare(String(req.body?.password ?? ''), user.password_hash)) {
      throw new HttpError(401, 'Wrong email or password. If you joined with Google, use the Google button.');
    }
    await signIn(email, res);
  }));

  app.post('/api/auth/reset/request', route(async (req, res) => {
    if (!sendMail) throw new HttpError(503, 'Password reset email is not set up yet, so no code was sent.');
    const email = emailFrom(req);
    await db().limit('reset-ip', ip(req), 20, 60 * MINUTES);
    await db().limit('reset', email, 5, 60 * MINUTES);
    if (await db().one('user_data', 'email', { email })) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const { error } = await db().client.from('password_resets').upsert({
        user_email: email, code_hash: await bcrypt.hash(code, 10), expires_at: new Date(now().getTime() + RESET_MS).toISOString(),
      }, { onConflict: 'user_email' });
      if (error) throw error;
      // A delivery failure is logged, not shown: showing it would reveal that the account exists.
      await sendMail({ to: email, ...resetEmail(code) }).catch((e) => console.error('Reset email failed:', e));
    }
    res.json({ message: 'If that email has an account, a code is on its way.' });
  }));

  app.post('/api/auth/reset/confirm', route(async (req, res) => {
    const email = emailFrom(req);
    const password = passwordFrom(req);
    await db().limit('reset-try', email, 5, 15 * MINUTES);
    const reset = await db().one<{ code_hash: string; expires_at: string }>('password_resets', 'code_hash,expires_at', { user_email: email });
    if (!reset || new Date(reset.expires_at) <= now() || !await bcrypt.compare(String(req.body?.code ?? ''), reset.code_hash)) throw new HttpError(400, BAD_CODE);

    const client = db().client;
    // Removing the code first means two simultaneous requests can't both use it.
    const used = await client.from('password_resets').delete().eq('user_email', email).eq('code_hash', reset.code_hash).select('user_email');
    if (used.error) throw used.error;
    if (!used.data.length) throw new HttpError(400, BAD_CODE);
    const changed = await client.from('user_data').update({ password_hash: await bcrypt.hash(password, 10) }).eq('email', email);
    if (changed.error) throw changed.error;
    for (const open of ['sessions', 'claude_connections']) {
      const ended = await client.from(open).delete().eq('user_email', email);
      if (ended.error) throw ended.error;
    }
    res.json({ success: true });
  }));

  app.get('/api/me', route(async (req, res) => { res.json({ email: await currentEmail(req, deps) }); }));

  app.post('/api/logout', route(async (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (typeof token === 'string' && token) {
      const { error } = await db().client.from('sessions').delete().eq('token_hash', sha256(token));
      if (error) throw error;
    }
    res.clearCookie(COOKIE, cookieOptions());
    res.json({ success: true });
  }));
}
