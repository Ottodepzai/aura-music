import { profileStorage } from '../storage/profile';

const STORAGE_KEY = 'auramix.recentSearches';
const MAX_ITEMS = 8;

export function getRecentSearches(): string[] {
  try {
    const raw = profileStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
  } catch {
    return [];
  }
}

export function addRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed || /^https?:\/\/|^spotify:|^music\.youtube\.com/i.test(trimmed)) return getRecentSearches();
  const next = [trimmed, ...getRecentSearches().filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, MAX_ITEMS);
  try {
    profileStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

export function removeRecentSearch(query: string): string[] {
  const next = getRecentSearches().filter((item) => item.toLowerCase() !== query.trim().toLowerCase());
  try {
    profileStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

export function clearRecentSearches(): string[] {
  try {
    profileStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
  return [];
}
