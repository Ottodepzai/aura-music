export interface Profile {
  id: string;
  username: string;
}

let profile: Profile | null = null;
const sessionEvent = 'auramix.account-change';

export function setProfile(account: Profile): void {
  profile = account;
}

export function getProfile(): Profile | null {
  return profile;
}

export function profileKey(key: string): string {
  return profile && profile.id !== 'legacy' ? `${key}.${profile.id}` : key;
}

export const profileStorage = {
  getItem: (key: string) => window.localStorage.getItem(profileKey(key)),
  setItem: (key: string, value: string) => window.localStorage.setItem(profileKey(key), value),
  removeItem: (key: string) => window.localStorage.removeItem(profileKey(key)),
};

export function refreshAccountPage(): void {
  localStorage.setItem(sessionEvent, crypto.randomUUID?.() ?? String(Date.now()));
  location.reload();
}

export function bindAccountFetch(account: Profile): void {
  const nativeFetch = window.fetch.bind(window);
  window.addEventListener('storage', (event) => {
    if (event.key === sessionEvent) location.reload();
  });
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/api/account/')) return nativeFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-AuraMix-Account', account.id);
    const response = await nativeFetch(input, { ...init, headers });
    if (response.status === 401 || response.status === 409) {
      const state = await response.clone().json().catch(() => null);
      if (state?.error === 'sign_in_required' || state?.error === 'account_changed') location.reload();
    }
    return response;
  };
}
