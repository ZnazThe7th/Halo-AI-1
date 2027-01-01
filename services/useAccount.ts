/** The signed-in owner's data, kept in step with the server. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_BUSINESS } from '../constants';
import type { AccountData } from '../shared/merge';
import type { Appointment, BonusEntry, BusinessProfile, Client, ClientRating, Expense, TimeEntry } from '../types';
import { accountApi } from './apiService';
import { AccountSync, type SyncStatus } from './sync';

const REFRESH_MS = 30_000;

/** Older versions kept data on the device when the server was down. Used once, if the account is still empty. */
function legacyData(email: string): Partial<AccountData> | null {
  try { return JSON.parse(localStorage.getItem(`business_data_${email.replace(/[^a-zA-Z0-9]/g, '_')}`) ?? 'null'); } catch { return null; }
}

export function useAccount(email: string | null) {
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile>(DEFAULT_BUSINESS);
  const [clients, setClients] = useState<Client[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [ratings, setRatings] = useState<ClientRating[]>([]);
  const [bonusEntries, setBonusEntries] = useState<BonusEntry[]>([]);
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>([]);
  const [status, setStatus] = useState<SyncStatus>('loading');
  const sync = useRef<AccountSync | null>(null);
  /** Details typed at sign-up, used when the new account turns out to be empty. */
  const newProfile = useRef<Partial<BusinessProfile>>({});

  const setAll = useCallback((d: Partial<AccountData>) => {
    setBusinessProfile(d.businessProfile ?? DEFAULT_BUSINESS);
    setClients(d.clients ?? []);
    setAppointments(d.appointments ?? []);
    setExpenses(d.expenses ?? []);
    setRatings(d.ratings ?? []);
    setBonusEntries(d.bonusEntries ?? []);
    setTimeEntries(d.timeEntries ?? []);
  }, []);

  useEffect(() => {
    if (!email) return;
    const s = new AccountSync({
      api: accountApi, storage: localStorage, key: email, onStatus: setStatus,
      onData: (d) => {
        const old = !d.businessProfile && !d.appointments.length && !d.clients.length ? legacyData(email) : null;
        const latest = { ...d, ...old };
        setAll({ ...latest, businessProfile: latest.businessProfile ?? { ...DEFAULT_BUSINESS, email, ...newProfile.current } });
      },
    });
    sync.current = s;
    void s.load();

    const refresh = () => { if (document.visibilityState === 'visible') void s.refresh(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') void s.flush(); else refresh(); };
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      s.stop();
      sync.current = null;
      setStatus('loading');
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [email, setAll]);

  useEffect(() => {
    sync.current?.change({ businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries });
  }, [businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries]);

  return {
    businessProfile, setBusinessProfile, clients, setClients, appointments, setAppointments, expenses, setExpenses,
    ratings, setRatings, bonusEntries, setBonusEntries, timeEntries, setTimeEntries, setAll, status, newProfile, sync,
  };
}
