/** Starts the real Halo API over HTTP, with a real database and captured outgoing email. */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import express from 'express';
import { startSupabase, type TestSupabase } from './supabase';

export interface Mail { to: string; subject: string; html: string }
export interface Reply { status: number; body: any; cookie?: string }

export interface Halo {
  db: TestSupabase;
  mail: Mail[];
  url: string;
  /** Moves the server's clock. */
  setNow(iso: string): void;
  /** A second API process, as happens on serverless hosting. */
  another(): Promise<string>;
  call(method: string, path: string, opts?: { body?: unknown; cookie?: string; ip?: string; base?: string }): Promise<Reply>;
  signup(name?: string): Promise<{ email: string; cookie: string }>;
  close(): Promise<void>;
}

/** Serves the built app next to the API, sending customer links where vercel.json sends them. */
function withSite(dist: string, api: express.Express): express.Express {
  const { rewrites } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const app = express();
  app.use(express.static(dist));
  for (const r of rewrites) if (r.destination === '/index.html') app.get(r.source, (_req, res) => res.sendFile('index.html', { root: dist }));
  app.use(api);
  return app;
}

export async function startHalo(options: { deps?: Record<string, unknown>; email?: boolean; site?: string } = {}): Promise<Halo> {
  const db = await startSupabase();
  process.env.SUPABASE_URL = db.url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = db.serviceKey;
  process.env.SUPABASE_ANON_KEY = db.serviceKey; // what the API used before this change
  const { createApp } = await import('../../server/app');
  const mail: Mail[] = [];
  let now = () => new Date();
  const servers: Server[] = [];
  const listen = async () => {
    const api = createApp({
      now: () => now(),
      sendMail: options.email === false ? null : async (m: Mail) => { mail.push(m); },
      ...options.deps,
    });
    const app = options.site ? withSite(options.site, api) : api;
    const s = await new Promise<Server>((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    servers.push(s);
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };
  const url = await listen();
  const call: Halo['call'] = async (method, path, o = {}) => {
    const res = await fetch((o.base ?? url) + path, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-real-ip': o.ip ?? randomUUID(),
        ...(o.cookie ? { cookie: o.cookie } : {}),
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
    const text = await res.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  return {
    db, mail, url, call, another: listen,
    setNow: (iso) => { now = () => new Date(iso); },
    signup: async (name = 'owner') => {
      const email = `${name}-${randomUUID().slice(0, 8)}@example.com`;
      const r = await call('POST', '/api/auth/signup', { body: { email, password: 'correct horse' } });
      if (r.status !== 200) throw new Error(`signup failed: ${r.status} ${JSON.stringify(r.body)}`);
      return { email, cookie: r.cookie! };
    },
    close: async () => { servers.forEach((s) => { s.closeAllConnections(); s.close(); }); await db.close(); },
  };
}

export const studio = (over: Record<string, unknown> = {}) => ({
  name: 'Harmony Studio', ownerName: 'Alex', email: 'owner@example.com', category: 'Music Lessons',
  themePreference: 'dark', taxRate: 15, monthlyRevenueGoal: 5000, timezone: 'America/New_York',
  workingHours: { start: '09:00', end: '13:00' },
  services: [
    { id: 'piano', name: 'Piano Lesson', durationMin: 60, price: 75, description: '1-on-1' },
    { id: 'group', name: 'Group Workshop', durationMin: 90, price: 40, description: 'Group', pricePerPerson: true },
  ],
  ...over,
});

export const account = (over: Record<string, unknown> = {}) => ({
  businessProfile: studio(), clients: [], appointments: [], expenses: [], ratings: [], bonusEntries: [], timeEntries: [], ...over,
});
