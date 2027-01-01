/** A firm shared by several people. Members are sent totals and nothing about each other. Only the owner sees people. */
import { randomBytes, randomInt } from 'node:crypto';
import type { Express, Request } from 'express';
import { isEmail } from '../shared/booking.js';
import { addRates, firmMonth, MAX_PEOPLE, sharedWork, teamTotals, withKept, type FirmPerson, type MyFirm, type RateList, type SharedWork } from '../shared/firm.js';
import type { TaskType } from '../types.js';
import { currentEmail, ip, type AuthDeps } from './auth.js';
import { sha256, type Db } from './db.js';
import { inviteEmail } from './email.js';
import { HttpError, route } from './http.js';
import { appUrl } from './url.js';

const INVITE_MS = 7 * 86_400_000;
const MAX_TRIES = 20;
const NO_FIRM = "You're not in a firm.";
const OVER = 'This invitation has run out or was already used. Ask for a new one.';
const DUPLICATE = '23505';
const isId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

interface FirmRow { id: string; name: string; owner_email: string; rates: RateList[]; revision: number }
interface MemberRow { user_email: string; active: boolean; kept: SharedWork | null }
interface InviteRow { id: string; firm_id: string; email: string | null; expires_at: string }

function nameFrom(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().slice(0, 80) : '';
  if (!name) throw new HttpError(400, "Enter the firm's name.");
  return name;
}

function tasksFrom(value: unknown): TaskType[] {
  const tasks = (Array.isArray(value) ? value : []).map((t) => ({ id: t?.id, name: typeof t?.name === 'string' ? t.name.trim() : '', rate: t?.rate }));
  const ok = Array.isArray(value) && tasks.length <= 100 && new Set(tasks.map((t) => t.id)).size === tasks.length &&
    tasks.every((t) => typeof t.id === 'string' && t.id && t.id.length <= 64 && t.name && t.name.length <= 80 && Number.isFinite(t.rate) && t.rate >= 0 && t.rate <= 1_000_000);
  if (!ok) throw new HttpError(400, 'Every task needs its own name and an hourly rate.');
  return tasks;
}

export function firmRoutes(app: Express, deps: AuthDeps): void {
  const { db, now, sendMail } = deps;
  const table = (name: 'firms' | 'firm_members' | 'firm_invites') => db().client.from(name);

  const firmById = (id: string) => db().one<FirmRow>('firms', 'id,name,owner_email,rates,revision', { id });
  const firmOf = async (email: string): Promise<FirmRow | null> => {
    const member = await db().one<{ firm_id: string }>('firm_members', 'firm_id', { user_email: email, active: true });
    return member && firmById(member.firm_id);
  };
  const myFirm = async (req: Request) => {
    const email = await currentEmail(req, deps);
    const firm = await firmOf(email);
    if (!firm) throw new HttpError(404, NO_FIRM);
    return { email, firm };
  };
  const ownFirm = async (req: Request) => {
    const mine = await myFirm(req);
    if (mine.firm.owner_email !== mine.email) throw new HttpError(403, 'Only the owner of the firm can do that.');
    return mine;
  };
  const members = async (firmId: string): Promise<MemberRow[]> => {
    const { data, error } = await table('firm_members').select('user_email,active,kept').eq('firm_id', firmId);
    if (error) throw error;
    return data;
  };
  const nameOf = async (email: string) => {
    const row = await db().one<{ business_profile: { ownerName?: string } | null }>('user_data', 'business_profile', { email });
    return row?.business_profile?.ownerName?.trim() || email;
  };
  const describe = async (firm: FirmRow, email: string): Promise<MyFirm> => ({
    id: firm.id, name: firm.name, role: firm.owner_email === email ? 'owner' : 'member', owner: await nameOf(firm.owner_email),
    people: (await members(firm.id)).filter((m) => m.active).length, rates: firm.rates,
  });
  const alreadyIn = (firm: FirmRow) => new HttpError(409, `You're already in ${firm.name}. Leave it first to join another firm.`);

  /** Reads one person's account and keeps only what they marked for this firm. */
  const sharedBy = async (database: Db, firm: FirmRow, m: MemberRow): Promise<FirmPerson> => {
    const account = await database.account({ email: m.user_email });
    const live = m.active && account ? sharedWork(account, firm.id, firm.rates) : { tasks: [], expenses: [] };
    return {
      email: m.user_email, name: account?.businessProfile?.ownerName?.trim() || m.user_email,
      active: m.active, owner: m.user_email === firm.owner_email, work: withKept(m.kept, live),
    };
  };

  /** Ends someone's sharing. The firm keeps their work as it is now. */
  const endMembership = async (firm: FirmRow, email: string) => {
    const member = (await members(firm.id)).find((m) => m.user_email === email && m.active);
    if (!member) throw new HttpError(404, "They're not in your firm.");
    const { work } = await sharedBy(db(), firm, member);
    const { error } = await table('firm_members').update({ active: false, kept: work }).eq('firm_id', firm.id).eq('user_email', email);
    if (error) throw error;
  };

  // ---- The firm ----

  app.get('/api/firm', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const firm = await firmOf(email);
    res.json({ firm: firm && await describe(firm, email) });
  }));

  app.post('/api/firm', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const name = nameFrom(req.body?.name);
    await db().limit('firm', email, 10, 60 * 60);
    const current = await firmOf(email);
    if (current) throw alreadyIn(current);
    const profile = (await db().account({ email }))?.businessProfile;
    const rates = addRates([], { tasks: profile?.taskTypes ?? [], roundUp: !!profile?.roundUpTasks }, now());
    const { data, error } = await table('firms').insert({ name, owner_email: email, rates, created_at: now().toISOString() }).select('id');
    if (error?.code === DUPLICATE) throw new HttpError(409, 'You already have a firm.');
    if (error) throw error;
    const added = await table('firm_members').insert({ firm_id: data[0].id, user_email: email, joined_at: now().toISOString() });
    if (added.error) {
      await table('firms').delete().eq('id', data[0].id);
      throw added.error;
    }
    res.status(201).json({ firm: await describe((await firmById(data[0].id))!, email) });
  }));

  app.put('/api/firm', route(async (req, res) => {
    const { email, firm: mine } = await ownFirm(req);
    const name = req.body?.name === undefined ? undefined : nameFrom(req.body.name);
    const list = req.body?.tasks === undefined ? undefined : { tasks: tasksFrom(req.body.tasks), roundUp: req.body?.roundUp === true };
    // The history of rates prices past work, so two devices saving at once must both be kept.
    for (let i = 0; i < MAX_TRIES; i++) {
      const firm = await firmById(mine.id);
      if (!firm) throw new HttpError(404, NO_FIRM);
      const rates = list ? addRates(firm.rates, list, now()) : firm.rates;
      const { data, error } = await table('firms').update({ name: name ?? firm.name, rates, revision: firm.revision + 1 }).eq('id', firm.id).eq('revision', firm.revision).select('id,name,owner_email,rates,revision');
      if (error) throw error;
      if (data.length) { res.json({ firm: await describe(data[0] as FirmRow, email) }); return; }
      await new Promise((r) => setTimeout(r, randomInt(5, 40)));
    }
    throw new HttpError(503, 'Halo is busy. Please try again.');
  }));

  app.delete('/api/firm', route(async (req, res) => {
    const { firm } = await ownFirm(req);
    const { error } = await table('firms').delete().eq('id', firm.id);
    if (error) throw error;
    res.json({ success: true });
  }));

  app.get('/api/firm/month', route(async (req, res) => {
    const { email, firm } = await myFirm(req);
    const asked = String(req.query.month ?? '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) throw new HttpError(400, 'Choose a month.');
    const month = firmMonth(await Promise.all((await members(firm.id)).map((m) => sharedBy(db(), firm, m))), asked);
    if (firm.owner_email !== email) { res.json({ month: asked, totals: teamTotals(month) }); return; }
    const { data, error } = await table('firm_invites').select('id,email,expires_at').eq('firm_id', firm.id).gt('expires_at', now().toISOString()).order('expires_at', { ascending: false });
    if (error) throw error;
    res.json({ ...month, invites: data.map((i) => ({ id: i.id, email: i.email, expiresAt: new Date(i.expires_at).toISOString() })) });
  }));

  // ---- People ----

  app.post('/api/firm/invites', route(async (req, res) => {
    const { email: owner, firm } = await ownFirm(req);
    const typed = String(req.body?.email ?? '').toLowerCase().trim();
    if (typed && !isEmail(typed)) throw new HttpError(400, 'Enter a valid email address.');
    await db().limit('firm-invite', owner, 60, 24 * 60 * 60);
    const old = await table('firm_invites').delete().eq('firm_id', firm.id).lte('expires_at', now().toISOString());
    if (old.error) throw old.error;
    const token = randomBytes(32).toString('base64url');
    const { data, error } = await table('firm_invites').insert({
      token_hash: sha256(token), firm_id: firm.id, email: typed || null, expires_at: new Date(now().getTime() + INVITE_MS).toISOString(),
    }).select('id');
    if (error) throw error;
    const path = `/join/${token}`;
    let emailed = false;
    if (typed && sendMail) {
      try { await sendMail({ to: typed, ...inviteEmail({ owner: await nameOf(owner), firm: firm.name, link: appUrl(req) + path }) }); emailed = true; }
      catch (e) { console.error('Invitation email failed:', e); }
    }
    res.status(201).json({ id: data[0].id, path, emailed });
  }));

  app.delete('/api/firm/invites/:id', route(async (req, res) => {
    const { firm } = await ownFirm(req);
    if (isId(req.params.id)) {
      const { error } = await table('firm_invites').delete().eq('firm_id', firm.id).eq('id', req.params.id);
      if (error) throw error;
    }
    res.json({ success: true });
  }));

  const invitation = async (token: unknown) => {
    const invite = typeof token === 'string' && token ? await db().one<InviteRow>('firm_invites', 'id,firm_id,email,expires_at', { token_hash: sha256(token) }) : null;
    const firm = invite && new Date(invite.expires_at) > now() ? await firmById(invite.firm_id) : null;
    if (!invite || !firm) throw new HttpError(404, OVER);
    return { invite, firm };
  };

  app.get('/api/public/join/:token', route(async (req, res) => {
    await db().limit('join-ip', ip(req), 60, 15 * 60);
    const { firm } = await invitation(req.params.token);
    res.json({ firm: firm.name, owner: await nameOf(firm.owner_email) });
  }));

  app.post('/api/firm/join', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { invite, firm } = await invitation(req.body?.token);
    const current = await firmOf(email);
    if (current) throw alreadyIn(current);
    const people = await members(firm.id);
    if (people.filter((m) => m.active).length >= MAX_PEOPLE) throw new HttpError(409, `This firm already has ${MAX_PEOPLE} people.`);
    // Removing the invitation first means two people can't both use it.
    const used = await table('firm_invites').delete().eq('id', invite.id).select('id');
    if (used.error) throw used.error;
    if (!used.data.length) throw new HttpError(404, OVER);
    const joined_at = now().toISOString();
    const { error } = people.some((m) => m.user_email === email)
      ? await table('firm_members').update({ active: true, joined_at }).eq('firm_id', firm.id).eq('user_email', email)
      : await table('firm_members').insert({ firm_id: firm.id, user_email: email, joined_at });
    if (error?.code === DUPLICATE) throw new HttpError(409, "You're already in a firm.");
    if (error) throw error;
    res.json({ firm: await describe(firm, email) });
  }));

  app.post('/api/firm/leave', route(async (req, res) => {
    const { email, firm } = await myFirm(req);
    if (firm.owner_email === email) throw new HttpError(400, "You own this firm, so you can't leave it. You can close it instead.");
    await endMembership(firm, email);
    res.json({ success: true });
  }));

  app.delete('/api/firm/members/:email', route(async (req, res) => {
    const { email, firm } = await ownFirm(req);
    const leaving = req.params.email.toLowerCase();
    if (leaving === email) throw new HttpError(400, "You own this firm, so you can't leave it. You can close it instead.");
    await endMembership(firm, leaving);
    res.json({ success: true });
  }));
}
