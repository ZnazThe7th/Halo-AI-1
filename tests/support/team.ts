import type { Site } from './browser';

/** A busy team with long names: its owner, and everyone who joined. All have clocked work on 5 January 2027. */
export async function busyTeam(site: Site, profile: Record<string, unknown> = {}) {
  const at = (time: string) => new Date(`2027-01-05T${time}:00`).toISOString();
  const call = (who: { cookie: string }, method: string, path: string, body?: unknown) => site.halo.call(method, `/api/team${path}`, { cookie: who.cookie, body });
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const taskTypes = [{ id: 'email', name: 'Email', rate: 600 }, { id: 'read', name: 'Reading through the disclosure bundle', rate: 1250.5 }];
  const work = (team: string, n: number) => ({
    timeEntries: [
      { id: `${n}-1`, taskTypeId: 'read', task: taskTypes[1].name, rate: 1250.5, team, client: 'Featherstonehaugh-Cholmondeley against Worcestershire', date: '2027-01-05', startedAt: at('08:00'), finishedAt: at('08:50') },
      { id: `${n}-2`, taskTypeId: 'email', task: 'Email', rate: 600, team, client: 'Smith case', date: '2027-01-05', startedAt: at('09:00'), finishedAt: at('09:20') },
      { id: `${n}-3`, taskTypeId: 'own', task: 'Older work', rate: 50, date: '2027-01-04', startedAt: at('07:00'), finishedAt: at('07:30') },
    ],
    expenses: [{ id: `${n}-e`, name: 'Court filing fee', amount: 85, category: 'Other', date: '2027-01-05', team }, { id: `${n}-o`, name: 'Parking', amount: 12, category: 'Other', date: '2027-01-04' }],
  });
  const owner = await site.newOwner({}, { ownerName: 'Olive Smith', timezone, taskTypes, ...profile });
  const team = (await call(owner, 'POST', '', { name: 'Featherstonehaugh, Smith & Partners' })).body.team.id as string;
  const people = [];
  for (const [i, ownerName] of ['Bartholomew Featherstonehaugh-Cholmondeley', 'Ann Lee', 'Gone Gary'].entries()) {
    const who = await site.newOwner(work(team, i), { ownerName, timezone, ...profile });
    const { body } = await call(owner, 'POST', '/invites', {});
    await call(who, 'POST', '/join', { token: body.path.slice(6) });
    people.push(who);
  }
  await call(owner, 'DELETE', `/members/${encodeURIComponent(people[2].email)}`);
  const now = await site.saved(owner.cookie);
  await site.halo.call('POST', '/api/save', { cookie: owner.cookie, body: { ...now, ...work(team, 9) } });
  await call(owner, 'POST', '/invites', { email: 'someone.with.a.long.address@example-solicitors.com' });
  const { body } = await call(owner, 'POST', '/invites', {});
  return { owner, people, invitation: body.path as string };
}
