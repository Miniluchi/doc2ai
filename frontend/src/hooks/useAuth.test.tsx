import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

const authApiStub = {
  getSession: vi.fn(),
  getGoogleAuthUrl: vi.fn(),
  logout: vi.fn(),
};

vi.mock('../services/api', () => ({
  authApi: authApiStub,
  GOOGLE_TOKEN_EXPIRED_EVENT: 'google-auth-expired',
  SESSION_EXPIRED_EVENT: 'doc2ai-session-expired',
}));

async function renderAuth() {
  const { AuthProvider, useAuth } = await import('./useAuth');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>{children}</AuthProvider>
  );
  return renderHook(() => useAuth(), { wrapper });
}

beforeEach(() => {
  Object.values(authApiStub).forEach((m) => m.mockReset());
  localStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AuthProvider / useAuth', () => {
  it('is authenticated when the backend recognises the session', async () => {
    authApiStub.getSession.mockResolvedValue({ email: 'owner@example.com', name: 'Owner' });

    const { result } = await renderAuth();

    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    expect(result.current.account?.email).toBe('owner@example.com');
  });

  it('is unauthenticated without a session', async () => {
    authApiStub.getSession.mockResolvedValue(null);

    const { result } = await renderAuth();

    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    expect(result.current.account).toBeNull();
  });

  it('purges the Google tokens left in localStorage by older versions', async () => {
    authApiStub.getSession.mockResolvedValue(null);
    localStorage.setItem('doc2ai_google_credentials', '{"refreshToken":"old"}');
    localStorage.setItem('google_auth_data', '{"refresh_token":"old"}');

    await renderAuth();

    expect(localStorage.getItem('doc2ai_google_credentials')).toBeNull();
    expect(localStorage.getItem('google_auth_data')).toBeNull();
  });

  it('explains ?auth_error and strips it from the URL', async () => {
    authApiStub.getSession.mockResolvedValue(null);
    window.history.replaceState({}, '', '/?auth_error=not_owner');

    const { result } = await renderAuth();

    await waitFor(() => expect(result.current.error).toContain('OWNER_EMAIL'));
    expect(window.location.search).not.toContain('auth_error');
  });

  it('falls back to the login screen when the API reports an expired session', async () => {
    authApiStub.getSession.mockResolvedValue({ email: 'owner@example.com', name: null });
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe('authenticated'));

    act(() => {
      window.dispatchEvent(new CustomEvent('doc2ai-session-expired'));
    });

    expect(result.current.status).toBe('unauthenticated');
    expect(result.current.error).toMatch(/expired/);
  });

  it('signIn redirects to the URL provided by the backend', async () => {
    authApiStub.getSession.mockResolvedValue(null);
    authApiStub.getGoogleAuthUrl.mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth');
    const assign = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      href: 'http://localhost/',
      assign,
    } as Location);

    const { result } = await renderAuth();
    await act(async () => {
      await result.current.signIn();
    });

    expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth');
  });

  it('signOut revokes the session on the server', async () => {
    authApiStub.getSession.mockResolvedValue({ email: 'owner@example.com', name: null });
    authApiStub.logout.mockResolvedValue(undefined);
    const { result } = await renderAuth();
    await waitFor(() => expect(result.current.status).toBe('authenticated'));

    await act(async () => {
      await result.current.signOut();
    });

    expect(authApiStub.logout).toHaveBeenCalled();
    expect(result.current.status).toBe('unauthenticated');
  });
});
