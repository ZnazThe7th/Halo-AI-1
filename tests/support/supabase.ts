/**
 * A real Postgres (PGlite) behind the small part of Supabase's REST API that Halo uses.
 * The real supabase-js client talks to it, so queries, constraints and row security are genuine.
 *
 * Set HALO_TEST_SUPABASE_URL, HALO_TEST_SERVICE_KEY and HALO_TEST_ANON_KEY to run the same
 * tests against a real PostgREST or a throwaway Supabase project. Never point them at live data.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (p: string) => readFileSync(new URL(`../../backend/${p}`, import.meta.url), 'utf8');

/** The rules an existing Halo database has today: anyone may do anything. */
export const LEGACY_OPEN_POLICIES = `
  CREATE POLICY "Users can read their own data" ON user_data FOR SELECT USING (true);
  CREATE POLICY "Users can update their own data" ON user_data FOR UPDATE USING (true);
  CREATE POLICY "Users can insert their own data" ON user_data FOR INSERT WITH CHECK (true);
  CREATE POLICY "Devices full access" ON devices FOR ALL USING (true);
  CREATE POLICY "Savepoints full access" ON savepoints FOR ALL USING (true);`;

const ROLES = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;`;

export function databaseSetupSql(): string {
  return [ROLES, read('schema.sql'), LEGACY_OPEN_POLICIES, read('migrations/001_core_journey.sql'), ...Array(2).fill(read('migrations/002_task_clock.sql')), ...Array(2).fill(read('migrations/003_shared_team.sql')), ...Array(2).fill(read('migrations/004_calendar_links.sql')), ...Array(2).fill(read('migrations/005_claude_connection.sql'))].join('\n');
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const jsonb = (v: unknown) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
const OPS: Record<string, string> = { eq: '=', neq: '<>', lt: '<', gt: '>', lte: '<=', gte: '>=' };

export interface TestSupabase { url: string; serviceKey: string; anonKey: string; close(): Promise<void> }

export async function startSupabase(): Promise<TestSupabase> {
  if (process.env.HALO_TEST_SUPABASE_URL) {
    return {
      url: process.env.HALO_TEST_SUPABASE_URL,
      serviceKey: process.env.HALO_TEST_SERVICE_KEY!,
      anonKey: process.env.HALO_TEST_ANON_KEY!,
      close: async () => {},
    };
  }

  const db = await PGlite.create();
  await db.exec(databaseSetupSql());

  const run = (role: string, sql: string, params: unknown[]) =>
    db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      return (await tx.query<Record<string, unknown>>(sql, params)).rows;
    });

  const server = createServer(async (req, res) => {
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const url = new URL(req.url!, 'http://x');
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
      const role = req.headers.apikey === 'service' ? 'service_role' : 'anon';
      const path = url.pathname.replace('/rest/v1/', '');

      if (path.startsWith('rpc/')) {
        const keys = Object.keys(body ?? {});
        const rows = await run(role, `SELECT ${ident(path.slice(4))}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`)}) AS r`, keys.map((k) => jsonb(body[k])));
        return reply(200, rows[0].r);
      }

      const params: unknown[] = [];
      const bind = (v: unknown) => `$${params.push(jsonb(v))}`;
      const where = () => {
        const parts: string[] = [];
        for (const [k, v] of url.searchParams) {
          if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k)) continue;
          const dot = v.indexOf('.');
          parts.push(`${ident(k)} ${OPS[v.slice(0, dot)]} ${bind(v.slice(dot + 1))}`);
        }
        return parts.length ? ` WHERE ${parts.join(' AND ')}` : '';
      };
      const columns = (url.searchParams.get('select') ?? '*').split(',').map((c) => (c === '*' ? '*' : ident(c))).join(',');
      const table = ident(path);
      const prefer = String(req.headers.prefer ?? '');
      let sql: string;

      if (req.method === 'GET') {
        sql = `SELECT ${columns} FROM ${table}${where()}`;
        const order = url.searchParams.get('order');
        if (order) { const [c, d] = order.split('.'); sql += ` ORDER BY ${ident(c)} ${d === 'desc' ? 'DESC' : 'ASC'}`; }
        if (url.searchParams.get('limit')) sql += ` LIMIT ${Number(url.searchParams.get('limit'))}`;
      } else if (req.method === 'POST') {
        const keys = Object.keys(body);
        sql = `INSERT INTO ${table} (${keys.map(ident)}) VALUES (${keys.map((k) => bind(body[k]))})`;
        if (prefer.includes('resolution=merge-duplicates')) {
          sql += ` ON CONFLICT (${ident(url.searchParams.get('on_conflict')!)}) DO UPDATE SET ${keys.map((k) => `${ident(k)} = EXCLUDED.${ident(k)}`)}`;
        }
        sql += ` RETURNING ${columns}`;
      } else if (req.method === 'PATCH') {
        const set = Object.keys(body).map((k) => `${ident(k)} = ${bind(body[k])}`);
        sql = `UPDATE ${table} SET ${set}${where()} RETURNING ${columns}`;
      } else {
        sql = `DELETE FROM ${table}${where()} RETURNING ${columns}`;
      }

      const rows = await run(role, sql, params);
      if (String(req.headers.accept).includes('vnd.pgrst.object')) {
        if (rows.length !== 1) return reply(406, { code: 'PGRST116', message: 'expected one row', details: `${rows.length} rows` });
        return reply(200, rows[0]);
      }
      return reply(200, rows);
    } catch (e) {
      const err = e as { code?: string; message: string };
      reply(err.code === '42501' ? 401 : err.code === '23505' ? 409 : 400, { code: err.code, message: err.message });
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    serviceKey: 'service',
    anonKey: 'anon',
    close: async () => { server.closeAllConnections(); server.close(); await db.close(); },
  };
}
