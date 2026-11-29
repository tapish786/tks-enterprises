'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadCurrentUser, signOut, type AuthUser } from '@/lib/auth-client';

type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'unavailable'; message: string };

interface AuthContextValue {
  state: AuthState;
  hasPermission(permission: string): boolean;
  refresh(): void;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const requestId = useRef(0);
  const mounted = useRef(false);

  const restoreSession = useCallback(async (showLoading = false) => {
    const currentRequest = ++requestId.current;
    if (showLoading) setState({ status: 'loading' });
    try {
      const user = await loadCurrentUser();
      if (mounted.current && currentRequest === requestId.current) setState({ status: 'authenticated', user });
    } catch (error) {
      if (mounted.current && currentRequest === requestId.current) {
        setState({
          status: 'unavailable',
          message: error instanceof Error ? error.message : 'Unable to verify your session.',
        });
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      const currentRequest = ++requestId.current;
      try {
        const user = await loadCurrentUser();
        if (active && currentRequest === requestId.current) setState({ status: 'authenticated', user });
      } catch (error) {
        if (active && currentRequest === requestId.current) {
          setState({
            status: 'unavailable',
            message: error instanceof Error ? error.message : 'Unable to verify your session.',
          });
        }
      }
    });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const revalidateWhenVisible = () => {
      if (document.visibilityState === 'visible') void restoreSession();
    };
    window.addEventListener('focus', revalidateWhenVisible);
    document.addEventListener('visibilitychange', revalidateWhenVisible);
    return () => {
      window.removeEventListener('focus', revalidateWhenVisible);
      document.removeEventListener('visibilitychange', revalidateWhenVisible);
    };
  }, [restoreSession]);

  const refresh = useCallback(() => void restoreSession(true), [restoreSession]);
  const logOut = useCallback(async () => {
    await signOut();
    requestId.current++;
    setState({ status: 'unavailable', message: 'You have signed out.' });
  }, []);
  const hasPermission = useCallback(
    (permission: string) => state.status === 'authenticated' && state.user.permissions.includes(permission),
    [state],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ state, hasPermission, refresh, signOut: logOut }),
    [state, hasPermission, refresh, logOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
