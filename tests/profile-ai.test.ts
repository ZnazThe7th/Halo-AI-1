/** The AI buttons on a client's page keep to the choice to hide names. */
import { afterEach, expect, test, vi } from 'vitest';
import { generateClientSummary, generateFollowUpMessage } from '../services/aiService';

let sent = '';
const answer = (content: string) => vi.stubGlobal('fetch', async (_url: string, o: RequestInit) => { sent = String(o.body); return new Response(JSON.stringify({ message: { role: 'assistant', content } })); });
afterEach(() => vi.unstubAllGlobals());
const jane = { id: 'a', name: 'Jane Doe', email: 'jane@secret.com', phone: '555-0100', notes: ['Jane likes tea'], preferences: 'Mornings', lastVisit: null };

test('with names hidden, the client leaves as a code and comes back by name', async () => {
  answer('{"summary":"Client 1 likes tea.","keyTopics":["Tea"],"suggestedTalkingPoints":["Ask Client 1 about tea"]}');
  expect(await generateClientSummary(jane, true)).toMatchObject({ summary: 'Jane Doe likes tea.', suggestedTalkingPoints: ['Ask Jane Doe about tea'] });
  expect(sent).toMatch(/Client 1/);
  expect(sent).not.toMatch(/jane|doe|555-0100/i);
  answer('Hi Client 1, thanks for coming!');
  expect(await generateFollowUpMessage('Jane Doe', 'Piano', 'Jane did well', true)).toBe('Hi Jane Doe, thanks for coming!');
  expect(sent).not.toMatch(/jane|doe/i);
});

test('otherwise the name is sent, and never the email or phone number', async () => {
  answer('{"summary":"ok","keyTopics":[],"suggestedTalkingPoints":[]}');
  await generateClientSummary(jane);
  expect(sent).toMatch(/Jane Doe/);
  expect(sent).not.toMatch(/secret\.com|555-0100/);
});
