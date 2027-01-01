import type { BookingSource } from '../components/BookingForm';
import { book, bookedFile, getOpenDays, getPublicBusiness, getSlots } from './apiService';

/** The booking page backed by Halo's server, which checks availability again before accepting. */
export const onlineBooking = (slug: string): BookingSource => ({
  getBusiness: () => getPublicBusiness(slug),
  getSlots: async (serviceId, date) => { const r = await getSlots(slug, serviceId, date); return { data: r.data?.slots, error: r.error }; },
  getOpenDays: async (serviceId, from) => { const r = await getOpenDays(slug, serviceId, from); return { data: r.data?.days, error: r.error }; },
  book: (request) => book(slug, request),
  file: (id) => bookedFile(slug, id),
});
