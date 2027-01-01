/** Everything the browser asks Halo's server for. Always same-origin: Vite forwards /api in development. */
import type { AccountData } from '../shared/merge';
import type { Look } from '../shared/look';
import type { BookingRequest, PublicBusiness } from '../shared/booking';
import { getDeviceFingerprint } from './deviceFingerprint';
import type { SyncApi } from './sync';

/** `status` is 0 when the server could not be reached. */
export interface ApiResponse<T> { data?: T; error?: string; status: number }

const TIMEOUT_MS = 15_000; // The first request after a quiet period can be slow
const UNREACHABLE = "Halo can't be reached right now. Check your connection and try again.";

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<ApiResponse<T>> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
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
const toAccount = ({ businessProfile, clients, appointments, expenses, ratings, bonusEntries }: Loaded): AccountData =>
  ({ businessProfile, clients, appointments, expenses, ratings, bonusEntries });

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
export const book = (slug: string, booking: BookingRequest) => request<{ booked: boolean }>('POST', `/public/book/${encodeURIComponent(slug)}`, booking);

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

// ---- Save points ----

export interface SavePointMeta {
  id: string;
  label: string;
  snapshot_version: number;
  device_type: string;
  device_name: string;
  created_at: string;
}
export interface SavePointFull extends SavePointMeta { user_email: string; device_id: string | null; snapshot_json: any }

export const createSavePoint = (label: string, snapshot: unknown, snapshotVersion: number) =>
  request<SavePointMeta>('POST', '/savepoints', { label, snapshot, snapshotVersion }, { 'X-Device-Fingerprint': getDeviceFingerprint() });
export const listSavePoints = () => request<SavePointMeta[]>('GET', '/savepoints');
export const getSavePoint = (id: string) => request<SavePointFull>('GET', `/savepoints/${encodeURIComponent(id)}`);
export const deleteSavePoint = (id: string) => request<{ success: boolean }>('DELETE', `/savepoints/${encodeURIComponent(id)}`);
