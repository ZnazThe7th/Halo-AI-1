/** What customers can reach without an account: booking and rating. */
import { randomBytes, randomUUID } from 'node:crypto';
import type { Express, Request } from 'express';
import type { Appointment, BusinessProfile, Client, ClientRating } from '../types.js';
import { availableSlots, zonedNow } from '../shared/scheduling.js';
import { currentEmail, ip, type AuthDeps } from './auth.js';
import { sha256, type Account, type Db } from './db.js';
import { ratingEmail } from './email.js';
import { HttpError, isEmail, route, text } from './http.js';

const MAX_PEOPLE = 20;
const MAX_NAME = 100;
const MAX_PHONE = 40;
const MAX_COMMENT = 1000;
const NO_BUSINESS = 'This booking page does not exist.';
const NO_LINK = 'This rating link is not valid.';

interface RatingRequest { user_email: string; appointment_id: string; used: boolean }

const isTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
};
const slugify = (name: string) =>
  name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f']/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'book';

function appUrl(req: Request): string {
  const fixed = process.env.PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return (fixed || `http://${req.headers.host}`).replace(/\/$/, '');
}

function readPeople(value: unknown, allowGroup: boolean) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PEOPLE) throw new HttpError(400, 'Tell us who is coming.');
  if (value.length > 1 && !allowGroup) throw new HttpError(400, 'This service is for one person.');
  return value.map((p, i) => {
    const person = { name: text(p?.name, MAX_NAME), email: text(p?.email, 254).toLowerCase(), phone: text(p?.phone, MAX_PHONE) };
    if (!person.name || person.name.length > MAX_NAME) throw new HttpError(400, 'Enter a name for each person.');
    if (person.phone.length > MAX_PHONE) throw new HttpError(400, 'Check the phone number.');
    if ((i === 0 || person.email) && !isEmail(person.email)) throw new HttpError(400, 'Enter a valid email address.');
    return person;
  });
}

function openBusiness(account: Account | null): Account & { businessProfile: BusinessProfile } {
  if (!account?.businessProfile) throw new HttpError(404, NO_BUSINESS);
  return account as Account & { businessProfile: BusinessProfile };
}

async function bookingSlug(db: Db, email: string, name: string): Promise<string> {
  const base = slugify(name);
  for (let i = 0; i < 6; i++) {
    const current = await db.one<{ booking_slug: string | null }>('user_data', 'booking_slug', { email });
    if (current?.booking_slug) return current.booking_slug;
    const slug = i === 0 ? base : `${base}-${randomBytes(3).toString('hex')}`;
    const { data, error } = await db.client.from('user_data').update({ booking_slug: slug }).eq('email', email).select('booking_slug');
    if (!error && data.length) return slug;
    if (error && error.code !== '23505') throw error;
  }
  throw new HttpError(503, 'Could not create your link. Please try again.');
}

export function publicRoutes(app: Express, deps: AuthDeps): void {
  const { db, now, sendMail } = deps;
  const bySlug = async (slug: string) => openBusiness(await db().account({ booking_slug: slug }));

  // ---- Booking ----

  app.post('/api/booking-link', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const account = await db().account({ email });
    if (!account?.businessProfile?.name) throw new HttpError(400, 'Add your business name in Settings first.');
    const timezone = req.body?.timezone;
    if (!account.businessProfile.timezone && isTimeZone(timezone)) {
      await db().updateAccount(() => db().account({ email }), (a) => ({ ...a, businessProfile: { ...a.businessProfile!, timezone } }));
    }
    const slug = await bookingSlug(db(), email, account.businessProfile.name);
    res.json({ slug, path: `/book/${slug}` });
  }));

  app.get('/api/public/book/:slug', route(async (req, res) => {
    const { businessProfile: b } = await bySlug(req.params.slug);
    const timezone = b.timezone || 'UTC';
    res.json({
      name: b.name, category: b.category, timezone, today: zonedNow(now(), timezone).date,
      services: b.services.map(({ id, name, durationMin, price, description, pricePerPerson }) => ({ id, name, durationMin, price, description, pricePerPerson: !!pricePerPerson })),
    });
  }));

  app.get('/api/public/book/:slug/slots', route(async (req, res) => {
    const { businessProfile: business, appointments } = await bySlug(req.params.slug);
    const service = business.services.find((s) => s.id === req.query.serviceId);
    if (!service) throw new HttpError(400, 'Choose a service.');
    res.json({ slots: availableSlots({ business, appointments, service, date: String(req.query.date ?? ''), now: now() }) });
  }));

  app.post('/api/public/book/:slug', route(async (req, res) => {
    const { serviceId, date, time } = req.body ?? {};
    await db().limit('book', ip(req), 10, 60 * 60);
    const appointmentId = randomUUID();

    await db().updateAccount(() => db().account({ booking_slug: req.params.slug }), (found) => {
      const account = openBusiness(found);
      const business = account.businessProfile;
      const service = business.services.find((s) => s.id === serviceId);
      if (!service) throw new HttpError(400, 'Choose a service.');
      const people = readPeople(req.body?.people, !!service.pricePerPerson);
      if (!availableSlots({ business, appointments: account.appointments, service, date: String(date), now: now() }).includes(time)) {
        throw new HttpError(409, 'That time was just taken or is no longer available. Please pick another.');
      }

      const clients = [...account.clients];
      const ids = people.map((p) => {
        const known = p.email && clients.find((c) => c.email?.toLowerCase().trim() === p.email);
        if (known) return known.id;
        const added: Client = { id: randomUUID(), ...p, notes: [], preferences: '', lastVisit: null };
        clients.push(added);
        return added.id;
      });
      const appointment: Appointment = {
        id: appointmentId, clientId: ids[0], clientName: people[0].name, clientIds: ids, clientNames: people.map((p) => p.name),
        serviceId: service.id, date, time, status: 'CONFIRMED' as Appointment['status'], source: 'ONLINE', createdAt: now().toISOString(),
        ...(service.pricePerPerson ? { numberOfPeople: people.length } : {}),
      };
      return { ...account, clients, appointments: [...account.appointments, appointment] };
    });
    res.status(201).json({ booked: true, date, time });
  }));

  // ---- Rating ----

  app.post('/api/appointments/:id/rating-request', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    await db().limit('rating-request', email, 60, 60 * 60);
    const account = await db().account({ email });
    const appt = account?.appointments.find((a) => a.id === req.params.id);
    if (!account?.businessProfile || !appt) throw new HttpError(404, 'Appointment not found.');
    if (appt.status !== 'COMPLETED') throw new HttpError(400, 'Complete the appointment first.');

    const token = randomBytes(24).toString('base64url');
    const { error } = await db().client.from('rating_requests').insert({ token_hash: sha256(token), user_email: email, appointment_id: appt.id });
    if (error) throw error;
    const path = `/rate/${token}`;

    const client = account.clients.find((c) => c.id === appt.clientId);
    let emailed = false;
    if (sendMail && client?.email && isEmail(client.email)) {
      const service = account.businessProfile.services.find((s) => s.id === appt.serviceId)?.name ?? 'appointment';
      emailed = await sendMail({ to: client.email, ...ratingEmail({ client: client.name, business: account.businessProfile.name, service, date: appt.date, link: appUrl(req) + path }) })
        .then(() => true, (e) => { console.error('Rating email failed:', e); return false; });
    }
    res.json({ path, emailed });
  }));

  const ratingRequest = async (token: string) => {
    const r = await db().one<RatingRequest>('rating_requests', 'user_email,appointment_id,used', { token_hash: sha256(token) });
    if (!r) throw new HttpError(404, NO_LINK);
    if (r.used) throw new HttpError(410, 'This visit has already been rated. Thank you!');
    return r;
  };
  const visit = (account: Account | null, id: string) => {
    const appt = account?.appointments.find((a) => a.id === id);
    if (!account?.businessProfile || !appt) throw new HttpError(404, NO_LINK);
    return { business: account.businessProfile, appt };
  };

  app.get('/api/public/rate/:token', route(async (req, res) => {
    const r = await ratingRequest(req.params.token);
    const { business, appt } = visit(await db().account({ email: r.user_email }), r.appointment_id);
    res.json({
      business: business.name, service: business.services.find((s) => s.id === appt.serviceId)?.name ?? 'Appointment', date: appt.date, time: appt.time,
      staff: (business.staff ?? []).map(({ id, name }) => ({ id, name })),
    });
  }));

  app.post('/api/public/rate/:token', route(async (req, res) => {
    const token_hash = sha256(req.params.token);
    const r = await ratingRequest(req.params.token);
    const { businessRating, staffRating, staffId } = req.body ?? {};
    const comment = text(req.body?.comment, MAX_COMMENT);
    const stars = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 5;
    const { business } = visit(await db().account({ email: r.user_email }), r.appointment_id);
    if (!stars(businessRating)) throw new HttpError(400, 'Choose from 1 to 5 stars.');
    if ((staffId || staffRating) && !(stars(staffRating) && business.staff?.some((s) => s.id === staffId))) throw new HttpError(400, 'Choose a team member and a rating for them.');
    if (comment.length > MAX_COMMENT) throw new HttpError(400, `Keep your comment under ${MAX_COMMENT} characters.`);

    // Claim the link first so pressing the button twice can't rate twice.
    const claim = async (used: boolean) => {
      const { data, error } = await db().client.from('rating_requests').update({ used }).eq('token_hash', token_hash).eq('used', !used).select('token_hash');
      if (error) throw error;
      return data.length === 1;
    };
    if (!await claim(true)) throw new HttpError(410, 'This visit has already been rated. Thank you!');
    try {
      await db().updateAccount(() => db().account({ email: r.user_email }), (account) => {
        const { appt } = visit(account, r.appointment_id);
        const rating: ClientRating = {
          id: randomUUID(), appointmentId: appt.id, clientId: appt.clientId, businessRating, date: now().toISOString(),
          ...(staffId ? { staffId, staffRating } : {}), ...(comment ? { comment } : {}),
        };
        return {
          ...account,
          ratings: [...account.ratings.filter((x) => x.appointmentId !== appt.id), rating],
          appointments: account.appointments.map((a) => (a.id === appt.id ? { ...a, rating } : a)),
        };
      });
    } catch (e) { await claim(false); throw e; }
    res.status(201).json({ success: true });
  }));
}
