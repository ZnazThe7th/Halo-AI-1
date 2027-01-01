import { expect, test } from 'vitest';
import { mergeAccount } from '../shared/merge';
import { account, studio } from './support/halo';

const c = (id: string, name = id) => ({ id, name }) as any;
const merge = (base: any[], local: any[], remote: any[]) =>
  mergeAccount(account({ clients: base }) as any, account({ clients: local }) as any, account({ clients: remote }) as any).clients.map((x) => x.name);

test('keeps additions from both sides', () => { expect(merge([c('a')], [c('a'), c('b')], [c('a'), c('z')])).toEqual(['a', 'z', 'b']); });
test('keeps each side\'s edits to different records', () => {
  expect(merge([c('a'), c('b')], [c('a', 'A'), c('b')], [c('a'), c('b', 'B')])).toEqual(['A', 'B']);
});
test('the person editing now wins a clash', () => { expect(merge([c('a')], [c('a', 'mine')], [c('a', 'theirs')])).toEqual(['mine']); });
test('deletions stick', () => {
  expect(merge([c('a'), c('b')], [c('b')], [c('a'), c('b')])).toEqual(['b']);
  expect(merge([c('a'), c('b')], [c('a'), c('b')], [c('b')])).toEqual(['b']);
});
test('an edit survives a deletion made elsewhere', () => { expect(merge([c('a')], [c('a', 'edited')], [])).toEqual(['edited']); });
test('profile fields merge one by one', () => {
  const r = mergeAccount(
    account() as any,
    account({ businessProfile: studio({ taxRate: 20 }) }) as any,
    account({ businessProfile: studio({ name: 'New Name' }) }) as any,
  );
  expect(r.businessProfile).toMatchObject({ taxRate: 20, name: 'New Name' });
});
test('tasks started on two devices are both kept', () => {
  const e = (id: string) => ({ id, task: id }) as any;
  const r = mergeAccount(account() as any, account({ timeEntries: [e('phone')] }) as any, account({ timeEntries: [e('desk')] }) as any);
  expect(r.timeEntries.map((x) => x.id)).toEqual(['desk', 'phone']);
});
