
import { BusinessProfile } from './types';

/**
 * Convert a Date to a YYYY-MM-DD string in LOCAL time (not UTC).
 * Using toISOString().split('T')[0] is WRONG because toISOString
 * converts to UTC first, which shifts the date forward in US evening hours.
 */
export const toLocalDateStr = (date: Date = new Date()): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatTime = (time24: string): string => {
  if (!time24) return '';
  const [hours, minutes] = time24.split(':');
  const h = parseInt(hours, 10);
  const m = parseInt(minutes, 10);
  if (isNaN(h) || isNaN(m)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${m.toString().padStart(2, '0')} ${suffix}`;
};

/** $75, or $42.50 when there are cents. */
export const formatMoney = (amount: number): string =>
  `$${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

const dateFormat = (options: Intl.DateTimeFormatOptions) => (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', options);
/** Tuesday, January 5 */
export const longDate = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' });
/** Tue, Jan 5 */
export const shortDate = dateFormat({ weekday: 'short', month: 'short', day: 'numeric' });

export const DEFAULT_BUSINESS: BusinessProfile = {
  name: "",
  ownerName: "",
  email: "",
  category: "",
  taxRate: 0,
  monthlyRevenueGoal: 0,
  themePreference: 'dark',
  calendarNotificationsEnabled: false,
  workingHours: { start: "09:00", end: "18:00" },
  services: [],
};