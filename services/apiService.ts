/** Everything the browser asks Halo's server for. Always same-origin: Vite forwards /api in development. */
import type { MyTeam, PersonMonth, Totals } from '../shared/team';
import type { AccountData } from '../shared/merge';
import type { Look } from '../shared/look';
import type { CalendarLinks } from '../shared/calendarLinks';
import type { BookingRequest, PublicBusiness } from '../shared/booking';
import type { TaskType } from '../types';
import type { SyncApi } from './sync';

/** `status` is 0 when the server could not be reached. */
export interface ApiResponse<T> { data?: T; error?: string; status: number }

const TIMEOUT_MS = 15_000; // The first request after a quiet period can be slow
const UNREACHABLE = "Halo can't be reached right now. Check your connection and try again.";

async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { status: 0, error: UNREACHABLE };
  }
  const json = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (response.ok) return { status: response.status, data: json as T };
  // A conflict carries the latest data as well as an error.
  return { status: response.status, data: json as T, error: (json as { error?: string } | undefined)?.error || 'Something went wrong. Please try again.' };
}

// ---- Sign-in ----

export const authenticateWithGoogle = (accessToken: string) => request<{ email: string }>('POST', '/auth/google', { accessToken });
export const signupWithEmail = (email: string, password: string) => request<{ email: string }>('POST', '/auth/signup', { email, password });
export const authenticateWithEmail = (email: string, password: string) => request<{ email: string }>('POST', '/auth/email', { email, password });
export const requestPasswordReset = (email: string) => request<{ message: string }>('POST', '/auth/reset/request', { email });
export const confirmPasswordReset = (email: string, code: string, password: string) => request<{ success: boolean }>('POST', '/auth/reset/confirm', { email, code, password });
export const getCurrentUser = () => request<{ email: string }>('GET', '/me');
export const logout = () => request<{ success: boolean }>('POST', '/logout');

// ---- Account data ----

type Loaded = AccountData & { revision: number };
const toAccount = ({ businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries }: Loaded): AccountData =>
  ({ businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries });

export const accountApi: SyncApi = {
  async load(after) {
    const r = await request<Loaded>('GET', after === undefined ? '/load' : `/load?after=${after}`);
    if (r.status === 204) return { kind: 'unchanged' };
    if (r.status === 401) return { kind: 'signed-out' };
    // Check the shape too: a hosting error page must never be mistaken for an empty account.
    if (r.error || !Number.isInteger(r.data?.revision)) return { kind: 'failed' };
    return { kind: 'ok', revision: r.data!.revision, data: toAccount(r.data!) };
  },
  async save(revision, account) {
    const r = await request<{ revision: number; current?: Loaded }>('POST', '/save', { revision, ...account });
    if (r.status === 401) return { kind: 'signed-out' };
    if (r.status === 409 && r.data?.current) return { kind: 'conflict', revision: r.data.current.revision, data: toAccount(r.data.current) };
    if (r.error || !Number.isInteger(r.data?.revision)) return { kind: 'failed' };
    return { kind: 'ok', revision: r.data!.revision };
  },
};

// ---- Look ----

export const getLook = () => request<{ look: Look | null }>('GET', '/look');
export const saveLook = (look: Look) => request<{ look: Look }>('PUT', '/look', look);

// ---- Customer links ----

export const createBookingLink = () =>
  request<{ slug: string; path: string }>('POST', '/booking-link', { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
export const requestRating = (appointmentId: string) =>
  request<{ path: string; emailed: boolean }>('POST', `/appointments/${encodeURIComponent(appointmentId)}/rating-request`);

export const getPublicBusiness = (slug: string) => request<PublicBusiness>('GET', `/public/book/${encodeURIComponent(slug)}`);
export const getSlots = (slug: string, serviceId: string, date: string) =>
  request<{ slots: string[] }>('GET', `/public/book/${encodeURIComponent(slug)}/slots?${new URLSearchParams({ serviceId, date })}`);
export const getOpenDays = (slug: string, serviceId: string, from: string) =>
  request<{ days: string[] }>('GET', `/public/book/${encodeURIComponent(slug)}/days?${new URLSearchParams({ serviceId, from })}`);
export const book = (slug: string, booking: BookingRequest) => request<{ booked: boolean; id: string }>('POST', `/public/book/${encodeURIComponent(slug)}`, booking);

export interface VisitToRate { business: string; service: string; date: string; time: string; staff: { id: string; name: string }[] }
export interface RatingInput { businessRating: number; staffId?: string; staffRating?: number; comment?: string }
export const getVisitToRate = (token: string) => request<VisitToRate>('GET', `/public/rate/${encodeURIComponent(token)}`);
export const submitRating = (token: string, rating: RatingInput) => request<{ success: boolean }>('POST', `/public/rate/${encodeURIComponent(token)}`, rating);

// ---- AI ----

export interface AiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
}
export const askAi = (messages: AiMessage[], options: { tools?: boolean; json?: boolean } = {}) =>
  request<{ message: AiMessage }>('POST', '/ai/chat', { messages, ...options });

/** When the owner is busy in their other calendars, in milliseconds. */
export const getBusyTimes = () => request<{ checked: boolean; busy: [number, number][] }>('GET', '/calendar/busy');

// ---- Daily copies ----

export interface DailyCopy { id: string; label: string; createdAt: string }
export const listCopies = () => request<DailyCopy[]>('GET', '/copies');
/** Keeps a copy of what is saved right now, before something that can't be undone. */
export const makeCopy = () => request<{ success: boolean }>('POST', '/copies');
export const restoreDailyCopy = (id: string) => request<{ success: boolean }>('POST', `/copies/${encodeURIComponent(id)}/restore`);

// ---- Shared team ----

export interface TeamInvite { id: string; email: string | null; expiresAt: string }
/** Members are sent the month and totals, or no totals while too few people have earned something. Owners are sent people too. */
export interface TeamPage { month: string; totals: Totals | null; people?: PersonMonth[]; invites?: TeamInvite[] }
type TeamReply = Promise<ApiResponse<{ team: MyTeam }>>;
type Done = Promise<ApiResponse<{ success: boolean }>>;

/** What the Team page needs. The demo has its own. */
export interface TeamSource {
  month(month: string): Promise<ApiResponse<TeamPage>>;
  update(change: { name?: string; tasks?: TaskType[]; roundUp?: boolean }): TeamReply;
  invite(email?: string): Promise<ApiResponse<{ id: string; path: string; emailed: boolean }>>;
  cancelInvite(id: string): Done;
  remove(email: string): Done;
  leave(): Done;
  close(): Done;
}

export const teamApi = {
  get: () => request<{ team: MyTeam | null }>('GET', '/team'),
  start: (name: string): TeamReply => request('POST', '/team', { name }),
  invitation: (token: string) => request<{ team: string; owner: string }>('GET', `/public/join/${encodeURIComponent(token)}`),
  join: (token: string): TeamReply => request('POST', '/team/join', { token }),
  month: (month: string) => request<TeamPage>('GET', `/team/month?month=${month}`),
  update: (change: object) => request<{ team: MyTeam }>('PUT', '/team', change),
  invite: (email?: string) => request<{ id: string; path: string; emailed: boolean }>('POST', '/team/invites', { email }),
  cancelInvite: (id: string) => request<{ success: boolean }>('DELETE', `/team/invites/${encodeURIComponent(id)}`),
  remove: (email: string) => request<{ success: boolean }>('DELETE', `/team/members/${encodeURIComponent(email)}`),
  leave: () => request<{ success: boolean }>('POST', '/team/leave'),
  close: () => request<{ success: boolean }>('DELETE', '/team'),
} satisfies TeamSource & Record<string, unknown>;

// ---- Claude ----

export interface ClaudeConnection { address: string; connected: { since: string; lastUsed: string } | null }
export const claudeApi = {
  get: () => request<ClaudeConnection>('GET', '/claude'),
  /** `search` is the part of the address that Claude filled in. */
  check: (search: string) => request<{ ok: true }>('GET', `/claude/request${search}`),
  answer: (asked: Record<string, string>, allow: boolean) => request<{ redirect: string }>('POST', '/claude/approve', { request: asked, allow, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  disconnect: () => request<{ success: boolean }>('DELETE', '/claude'),
};

// ---- Calendar links ----

type CalendarReply = Promise<ApiResponse<CalendarLinks>>;
const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** What Settings needs. Every answer is how things are afterwards. The demo has its own. */
export interface CalendarApi {
  get(): CalendarReply;
  makeLink(replace?: boolean): CalendarReply;
  endLink(): CalendarReply;
  connect(link: string): CalendarReply;
  check(id: string): CalendarReply;
  disconnect(id: string): CalendarReply;
}
export const calendarApi: CalendarApi = {
  get: () => request('GET', '/calendar'),
  makeLink: (replace) => request('POST', '/calendar/link', { replace, timezone: timezone() }),
  endLink: () => request('DELETE', '/calendar/link'),
  connect: (link) => request('POST', '/calendar/sources', { link, timezone: timezone() }),
  check: (id) => request('POST', `/calendar/sources/${encodeURIComponent(id)}/check`, {}),
  disconnect: (id) => request('DELETE', `/calendar/sources/${encodeURIComponent(id)}`),
};
/** Files a phone or computer opens in its own calendar. */
export const visitFile = (id: string, date: string) => `/api/calendar/visits/${encodeURIComponent(id)}/${date}?${new URLSearchParams({ zone: timezone() })}`;
export const bookedFile = (slug: string, id: string) => `/api/public/book/${encodeURIComponent(slug)}/visits/${encodeURIComponent(id)}`;
