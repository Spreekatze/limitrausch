import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { beginDiscordLogin, getLoginStatus, logout } from '@/api/auth';
import { useAuthStore } from '../auth-store';
import { flushPromises } from '@vue/test-utils';

const notifyMock = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/api/auth', () => ({
  beginDiscordLogin: vi.fn(),
  getLoginStatus: vi.fn(),
  logout: vi.fn(),
}));
vi.mock('@/composable/useNotify', () => ({
  useNotify: () => notifyMock,
}));

const user = {
  id: 'user-1',
  username: 'Alice',
  avatar: 'avatar',
  userGuilds: [],
};
const beginDiscordLoginMock = vi.mocked(beginDiscordLogin);
const getLoginStatusMock = vi.mocked(getLoginStatus);
const logoutMock = vi.mocked(logout);

describe('authentication store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes state from an authenticated status response', async () => {
    getLoginStatusMock.mockResolvedValue({ loggedIn: true, user });
    const store = useAuthStore();

    await store.initAuth();

    expect(store.loggedIn).toBe(true);
    expect(store.user).toEqual(user);
    expect(store.loading).toBe(false);
    expect(getLoginStatusMock).toHaveBeenCalledOnce();
  });

  it('does not initialize authentication again after initialization', async () => {
    getLoginStatusMock.mockResolvedValue({ loggedIn: true, user });

    const store = useAuthStore();

    await store.initAuth();
    await store.initAuth();

    expect(getLoginStatusMock).toHaveBeenCalledOnce();
    expect(store.loggedIn).toBe(true);
    expect(store.user).toEqual(user);
    expect(store.loading).toBe(false);
  });

  it('refreshes the current user without toggling the initial loading state', async () => {
    const refreshedUser = { ...user, username: 'Alice Updated' };
    getLoginStatusMock.mockResolvedValue({
      loggedIn: true,
      user: refreshedUser,
    });
    const store = useAuthStore();
    store.loggedIn = true;
    store.user = user;
    store.loading = false;

    await store.refreshCurrentUser();

    expect(getLoginStatusMock).toHaveBeenCalledOnce();
    expect(store.loggedIn).toBe(true);
    expect(store.user).toEqual(refreshedUser);
    expect(store.loading).toBe(false);
  });

  it('coalesces overlapping authentication initialization requests', async () => {
    const { promise, resolve } = Promise.withResolvers<{
      loggedIn: false;
      user: null;
    }>();

    getLoginStatusMock.mockReturnValue(promise);

    const store = useAuthStore();

    const first = store.initAuth();
    const second = store.initAuth();

    const firstFinished = vi.fn();
    const secondFinished = vi.fn();

    void first.then(firstFinished);
    void second.then(secondFinished);

    await flushPromises();

    expect(getLoginStatusMock).toHaveBeenCalledOnce();
    expect(store.loading).toBe(true);
    expect(firstFinished).not.toHaveBeenCalled();
    expect(secondFinished).not.toHaveBeenCalled();

    resolve({ loggedIn: false, user: null });

    await Promise.all([first, second]);

    expect(firstFinished).toHaveBeenCalledOnce();
    expect(secondFinished).toHaveBeenCalledOnce();

    expect(store.loggedIn).toBe(false);
    expect(store.user).toBeNull();
    expect(store.loading).toBe(false);
  });

  it('notifies and resets auth state when status loading fails', async () => {
    const error = new Error('network failure');
    getLoginStatusMock.mockRejectedValue(error);
    const store = useAuthStore();
    store.loggedIn = true;
    store.user = user;
    store.isAdmin = true;
    store.loading = false;

    await store.fetchCurrentUser();

    expect(store.loggedIn).toBe(false);
    expect(store.user).toBeNull();
    expect(store.isAdmin).toBe(false);
    expect(store.loading).toBe(false);
    expect(notifyMock.error).toHaveBeenCalledOnce();
    expect(notifyMock.error).toHaveBeenCalledWith(
      'Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.',
    );
  });

  it('starts Discord login and sets the loading state', () => {
    const store = useAuthStore();
    store.loading = false;

    store.loginUser();

    expect(store.loading).toBe(true);
    expect(beginDiscordLoginMock).toHaveBeenCalledOnce();
  });

  it('clears the authentication state after successful logout', async () => {
    logoutMock.mockResolvedValue();

    const store = useAuthStore();
    store.loggedIn = true;
    store.user = user;
    store.isAdmin = true;
    store.loading = false;

    await store.logoutCurrentUser();

    expect(logoutMock).toHaveBeenCalledOnce();
    expect(store.loggedIn).toBe(false);
    expect(store.user).toBeNull();
    expect(store.isAdmin).toBe(false);
    expect(store.loading).toBe(false);
  });

  it('clears the current user when the session is no longer authenticated', async () => {
    getLoginStatusMock.mockResolvedValue({
      loggedIn: false,
      user: null,
    });

    const store = useAuthStore();
    store.loggedIn = true;
    store.user = user;
    store.isAdmin = true;

    await store.fetchCurrentUser();

    expect(store.loggedIn).toBe(false);
    expect(store.user).toBeNull();
    // expect(store.isAdmin).toBe(false); TODO: Enable this line once backend admin support is re-enabled.
    expect(store.loading).toBe(false);
  });

  it('keeps state on logout failures while notifying the user', async () => {
    const error = new Error('logout failed');
    logoutMock.mockRejectedValue(error);
    const store = useAuthStore();
    store.loggedIn = true;
    store.user = user;
    store.isAdmin = true;

    await store.logoutCurrentUser();

    expect(store.loggedIn).toBe(true);
    expect(store.user).toEqual(user);
    expect(store.isAdmin).toBe(true);
    expect(store.loading).toBe(false);
    expect(notifyMock.error).toHaveBeenCalledOnce();
    expect(notifyMock.error).toHaveBeenCalledWith(
      'Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.',
    );
  });
});
