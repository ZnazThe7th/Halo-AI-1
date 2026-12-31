import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getCurrentUser, logout as apiLogout } from './apiService';

/** The session itself is a cookie that scripts can't read. This only remembers whose device it is. */
const LAST_EMAIL = 'halo_last_email';

interface AuthState {
  loading: boolean;
  email: string | null;
  isAuthenticated: boolean;
  /** Call after the server has signed someone in. */
  signedIn: (email: string) => void;
  /** Call when the server says the session has ended. */
  sessionEnded: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState<string | null>(null);

  const signedIn = useCallback((address: string) => { localStorage.setItem(LAST_EMAIL, address); setEmail(address); }, []);
  const sessionEnded = useCallback(() => { localStorage.removeItem(LAST_EMAIL); setEmail(null); }, []);
  const logout = useCallback(async () => { await apiLogout(); sessionEnded(); }, [sessionEnded]);

  useEffect(() => {
    localStorage.removeItem('google_access_token'); // Left by earlier versions
    void getCurrentUser().then((r) => {
      if (r.data?.email) signedIn(r.data.email);
      else if (r.status === 401) sessionEnded();
      // The server can't be reached, so open the copy on this device. Nothing is sent without a real session.
      else setEmail(localStorage.getItem(LAST_EMAIL));
      setLoading(false);
    });
  }, [signedIn, sessionEnded]);

  const value = useMemo(() => ({ loading, email, isAuthenticated: !!email, signedIn, sessionEnded, logout }), [loading, email, signedIn, sessionEnded, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
