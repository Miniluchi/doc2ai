import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { authApi, GOOGLE_TOKEN_EXPIRED_EVENT, SESSION_EXPIRED_EVENT } from '../services/api';
import { purgeLegacyCredentials } from '../services/legacyCredentials';
import type { SessionAccount } from '../types/api';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  account: SessionAccount | null;
  error: string | null;
  isSigningIn: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** Messages for the codes the backend puts in `/?auth_error=` after a failed sign-in. */
export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  not_owner:
    'This Google account is not the owner of this Doc2AI instance. Sign in with the account set in OWNER_EMAIL.',
  access_denied: 'Google sign-in was cancelled.',
  invalid_state: 'The sign-in request could not be verified. Please try again.',
  missing_code: 'Google did not return an authorization code. Please try again.',
  no_refresh_token: 'Google did not grant offline access. Please try again.',
  identity_unavailable: 'Your Google account could not be identified. Please try again.',
  server_error: 'Sign-in failed on the server. Check the backend logs.',
};

/** Reads `?auth_error=`, then removes it from the address bar. */
function takeAuthErrorFromUrl(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('auth_error');
  if (!code) return null;

  url.searchParams.delete('auth_error');
  window.history.replaceState({}, '', url.toString());
  return AUTH_ERROR_MESSAGES[code] ?? 'Sign-in failed. Please try again.';
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Source of truth for "who is signed in". The browser cannot read the session
 * cookie (HttpOnly), so the state comes from GET /api/auth/session, and any 401
 * seen later by the API client sends the user back to the login screen.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [account, setAccount] = useState<SessionAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    purgeLegacyCredentials();

    const urlError = takeAuthErrorFromUrl();
    if (urlError) setError(urlError);

    let cancelled = false;
    authApi
      .getSession()
      .then((session) => {
        if (cancelled) return;
        setAccount(session);
        setStatus(session ? 'authenticated' : 'unauthenticated');
      })
      .catch(() => {
        if (!cancelled) setStatus('unauthenticated');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const signOutLocally = (message: string) => () => {
      setAccount(null);
      setStatus('unauthenticated');
      setError(message);
    };
    const onSessionExpired = signOutLocally('Your session has expired, please sign in again.');
    const onGoogleExpired = signOutLocally(
      'Google access has expired or was revoked, please sign in again.',
    );

    window.addEventListener(SESSION_EXPIRED_EVENT, onSessionExpired);
    window.addEventListener(GOOGLE_TOKEN_EXPIRED_EVENT, onGoogleExpired);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onSessionExpired);
      window.removeEventListener(GOOGLE_TOKEN_EXPIRED_EVENT, onGoogleExpired);
    };
  }, []);

  const signIn = useCallback(async () => {
    setIsSigningIn(true);
    setError(null);
    try {
      window.location.assign(await authApi.getGoogleAuthUrl());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setAccount(null);
      setStatus('unauthenticated');
    }
  }, []);

  const value = useMemo(
    () => ({ status, account, error, isSigningIn, signIn, signOut }),
    [status, account, error, isSigningIn, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return context;
}
