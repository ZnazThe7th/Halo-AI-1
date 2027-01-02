/** A team shared by several people. Members are sent totals and nothing about each other. Only the owner sees people. */
import { randomBytes, randomInt } from 'node:crypto';
import type { Express, Request } from 'express';
import { isEmail } from '../shared/booking.js';
import { addRates, teamMonth, MAX_PEOPLE, sharedWork, sharedTotals, withKept, type TeamPerson, type MyTeam, type RateList, type SharedWork } from '../shared/team.js';
import type { TaskType } from '../types.js';
import { currentEmail, ip, type AuthDeps } from './auth.js';
import { sha256, type Db } from './db.js';
import { inviteEmail } from './email.js';
import { HttpError, route } from './http.js';
import { appUrl } from './url.js';

const INVITE_MS = 7 * 86_400_000;
const MAX_TRIES = 20;
const NO_TEAM = "You're not in a team.";
const OVER = 'This invitation has run out or was already used. Ask for a new one.';
const DUPLICATE = '23505';
const isId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

interface TeamRow { id: string; name: string; owner_email: string; rates: RateList[]; revision: number }
interface MemberRow { user_email: string; active: boolean; kept: SharedWork | null }
interface InviteRow { id: string; team_id: string; email: string | null; expires_at: string }

function nameFrom(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().slice(0, 80) : '';
  if (!name) throw new HttpError(400, "Enter the team's name.");
  return name;
}

function tasksFrom(value: unknown): TaskType[] {
  const tasks = (Array.isArray(value) ? value : []).map((t) => ({ id: t?.id, name: typeof t?.name === 'string' ? t.name.trim() : '', rate: t?.rate }));
  const ok = Array.isArray(value) && tasks.length <= 100 && new Set(tasks.map((t) => t.id)).size === tasks.length &&
    tasks.every((t) => typeof t.id === 'string' && t.id && t.id.length <= 64 && t.name && t.name.length <= 80 && Number.isFinite(t.rate) && t.rate >= 0 && t.rate <= 1_000_000);
  if (!ok) throw new HttpError(400, 'Every task needs its own name and an hourly rate.');
  return tasks;
}

/** Reads teams, and how one looks to a person in it. */
export function teamReader({ db }: Pick<AuthDeps, 'db'>) {
  const teamById = (id: string) => db().one<TeamRow>('teams', 'id,name,owner_email,rates,revision', { id });
  const teamOf = async (email: string): Promise<TeamRow | null> => {
    const member = await db().one<{ team_id: string }>('team_members', 'team_id', { user_email: email, active: true });
    return member && teamById(member.team_id);
  };
  const members = async (teamId: string): Promise<MemberRow[]> => {
    const { data, error } = await db().client.from('team_members').select('user_email,active,kept').eq('team_id', teamId);
    if (error) throw error;
    return data;
  };
  const nameOf = async (email: string) => {
    const row = await db().one<{ business_profile: { ownerName?: string } | null }>('user_data', 'business_profile', { email });
    return row?.business_profile?.ownerName?.trim() || email;
  };
  const describe = async (team: TeamRow, email: string): Promise<MyTeam> => ({
    id: team.id, name: team.name, role: team.owner_email === email ? 'owner' : 'member', owner: await nameOf(team.owner_email),
    people: (await members(team.id)).filter((m) => m.active).length, rates: team.rates,
  });
  const mine = async (email: string): Promise<MyTeam | null> => { const team = await teamOf(email); return team && describe(team, email); };
  return { teamById, teamOf, members, nameOf, describe, mine };
}

export function teamRoutes(app: Express, deps: AuthDeps): void {
  const { db, now, sendMail } = deps;
  const table = (name: 'teams' | 'team_members' | 'team_invites') => db().client.from(name);

  const { teamById, teamOf, members, nameOf, describe, mine } = teamReader(deps);
  const myTeam = async (req: Request) => {
    const email = await currentEmail(req, deps);
    const team = await teamOf(email);
    if (!team) throw new HttpError(404, NO_TEAM);
    return { email, team };
  };
  const ownTeam = async (req: Request) => {
    const mine = await myTeam(req);
    if (mine.team.owner_email !== mine.email) throw new HttpError(403, 'Only the owner of the team can do that.');
    return mine;
  };
  const alreadyIn = (team: TeamRow) => new HttpError(409, `You're already in ${team.name}. Leave it first to join another team.`);

  /** Reads one person's account and keeps only what they marked for this team. */
  const sharedBy = async (database: Db, team: TeamRow, m: MemberRow): Promise<TeamPerson> => {
    const account = await database.account({ email: m.user_email });
    const live = m.active && account ? sharedWork(account, team.id, team.rates) : { tasks: [], expenses: [] };
    return {
      email: m.user_email, name: account?.businessProfile?.ownerName?.trim() || m.user_email,
      active: m.active, owner: m.user_email === team.owner_email, work: withKept(m.kept, live),
    };
  };

  /** Ends someone's sharing. The team keeps their work as it is now. */
  const endMembership = async (team: TeamRow, email: string) => {
    const member = (await members(team.id)).find((m) => m.user_email === email && m.active);
    if (!member) throw new HttpError(404, "They're not in your team.");
    const { work } = await sharedBy(db(), team, member);
    const { error } = await table('team_members').update({ active: false, kept: work }).eq('team_id', team.id).eq('user_email', email);
    if (error) throw error;
  };

  // ---- The team ----

  app.get('/api/team', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    res.json({ team: await mine(email) });
  }));

  app.post('/api/team', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const name = nameFrom(req.body?.name);
    await db().limit('team', email, 10, 60 * 60);
    const current = await teamOf(email);
    if (current) throw alreadyIn(current);
    const profile = (await db().account({ email }))?.businessProfile;
    const rates = addRates([], { tasks: profile?.taskTypes ?? [], roundUp: !!profile?.roundUpTasks }, now());
    const { data, error } = await table('teams').insert({ name, owner_email: email, rates, created_at: now().toISOString() }).select('id');
    if (error?.code === DUPLICATE) throw new HttpError(409, 'You already have a team.');
    if (error) throw error;
    const added = await table('team_members').insert({ team_id: data[0].id, user_email: email, joined_at: now().toISOString() });
    if (added.error) {
      await table('teams').delete().eq('id', data[0].id);
      throw added.error;
    }
    res.status(201).json({ team: await describe((await teamById(data[0].id))!, email) });
  }));

  app.put('/api/team', route(async (req, res) => {
    const { email, team: mine } = await ownTeam(req);
    const name = req.body?.name === undefined ? undefined : nameFrom(req.body.name);
    const list = req.body?.tasks === undefined ? undefined : { tasks: tasksFrom(req.body.tasks), roundUp: req.body?.roundUp === true };
    // The history of rates prices past work, so two devices saving at once must both be kept.
    for (let i = 0; i < MAX_TRIES; i++) {
      const team = await teamById(mine.id);
      if (!team) throw new HttpError(404, NO_TEAM);
      const rates = list ? addRates(team.rates, list, now()) : team.rates;
      const { data, error } = await table('teams').update({ name: name ?? team.name, rates, revision: team.revision + 1 }).eq('id', team.id).eq('revision', team.revision).select('id,name,owner_email,rates,revision');
      if (error) throw error;
      if (data.length) { res.json({ team: await describe(data[0] as TeamRow, email) }); return; }
      await new Promise((r) => setTimeout(r, randomInt(5, 40)));
    }
    throw new HttpError(503, 'Halo is busy. Please try again.');
  }));

  app.delete('/api/team', route(async (req, res) => {
    const { team } = await ownTeam(req);
    const { error } = await table('teams').delete().eq('id', team.id);
    if (error) throw error;
    res.json({ success: true });
  }));

  app.get('/api/team/month', route(async (req, res) => {
    const { email, team } = await myTeam(req);
    const asked = String(req.query.month ?? '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) throw new HttpError(400, 'Choose a month.');
    const month = teamMonth(await Promise.all((await members(team.id)).map((m) => sharedBy(db(), team, m))), asked);
    if (team.owner_email !== email) { res.json({ month: asked, totals: sharedTotals(month) }); return; }
    const { data, error } = await table('team_invites').select('id,email,expires_at').eq('team_id', team.id).gt('expires_at', now().toISOString()).order('expires_at', { ascending: false });
    if (error) throw error;
    res.json({ ...month, invites: data.map((i) => ({ id: i.id, email: i.email, expiresAt: new Date(i.expires_at).toISOString() })) });
  }));

  // ---- People ----

  app.post('/api/team/invites', route(async (req, res) => {
    const { email: owner, team } = await ownTeam(req);
    const typed = String(req.body?.email ?? '').toLowerCase().trim();
    if (typed && !isEmail(typed)) throw new HttpError(400, 'Enter a valid email address.');
    await db().limit('team-invite', owner, 60, 24 * 60 * 60);
    const old = await table('team_invites').delete().eq('team_id', team.id).lte('expires_at', now().toISOString());
    if (old.error) throw old.error;
    const token = randomBytes(32).toString('base64url');
    const { data, error } = await table('team_invites').insert({
      token_hash: sha256(token), team_id: team.id, email: typed || null, expires_at: new Date(now().getTime() + INVITE_MS).toISOString(),
    }).select('id');
    if (error) throw error;
    const path = `/join/${token}`;
    let emailed = false;
    if (typed && sendMail) {
      try { await sendMail({ to: typed, ...inviteEmail({ owner: await nameOf(owner), team: team.name, link: appUrl(req) + path }) }); emailed = true; }
      catch (e) { console.error('Invitation email failed:', e); }
    }
    res.status(201).json({ id: data[0].id, path, emailed });
  }));

  app.delete('/api/team/invites/:id', route(async (req, res) => {
    const { team } = await ownTeam(req);
    if (isId(req.params.id)) {
      const { error } = await table('team_invites').delete().eq('team_id', team.id).eq('id', req.params.id);
      if (error) throw error;
    }
    res.json({ success: true });
  }));

  const invitation = async (token: unknown) => {
    const invite = typeof token === 'string' && token ? await db().one<InviteRow>('team_invites', 'id,team_id,email,expires_at', { token_hash: sha256(token) }) : null;
    const team = invite && new Date(invite.expires_at) > now() ? await teamById(invite.team_id) : null;
    if (!invite || !team) throw new HttpError(404, OVER);
    return { invite, team };
  };

  app.get('/api/public/join/:token', route(async (req, res) => {
    await db().limit('join-ip', ip(req), 60, 15 * 60);
    const { team } = await invitation(req.params.token);
    res.json({ team: team.name, owner: await nameOf(team.owner_email) });
  }));

  app.post('/api/team/join', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { invite, team } = await invitation(req.body?.token);
    const current = await teamOf(email);
    if (current) throw alreadyIn(current);
    const people = await members(team.id);
    if (people.filter((m) => m.active).length >= MAX_PEOPLE) throw new HttpError(409, `This team already has ${MAX_PEOPLE} people.`);
    // Removing the invitation first means two people can't both use it.
    const used = await table('team_invites').delete().eq('id', invite.id).select('id');
    if (used.error) throw used.error;
    if (!used.data.length) throw new HttpError(404, OVER);
    const joined_at = now().toISOString();
    const { error } = people.some((m) => m.user_email === email)
      ? await table('team_members').update({ active: true, joined_at }).eq('team_id', team.id).eq('user_email', email)
      : await table('team_members').insert({ team_id: team.id, user_email: email, joined_at });
    if (error?.code === DUPLICATE) throw new HttpError(409, "You're already in a team.");
    if (error) throw error;
    res.json({ team: await describe(team, email) });
  }));

  app.post('/api/team/leave', route(async (req, res) => {
    const { email, team } = await myTeam(req);
    if (team.owner_email === email) throw new HttpError(400, "You own this team, so you can't leave it. You can close it instead.");
    await endMembership(team, email);
    res.json({ success: true });
  }));

  app.delete('/api/team/members/:email', route(async (req, res) => {
    const { email, team } = await ownTeam(req);
    const leaving = req.params.email.toLowerCase();
    if (leaving === email) throw new HttpError(400, "You own this team, so you can't leave it. You can close it instead.");
    await endMembership(team, leaving);
    res.json({ success: true });
  }));
}
