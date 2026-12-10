import { profileStorage } from '../storage/profile';
export type AppLanguage = 'vi' | 'en';

export function getInitialLanguage(): AppLanguage {
  if (typeof window !== 'undefined') {
    const saved = profileStorage.getItem('auramix.language');
    if (saved === 'vi' || saved === 'en') return saved;
    const navLang = (window.navigator?.language || '').toLowerCase();
    if (navLang.startsWith('en')) return 'en';
  }
  return 'vi';
}

/** Instant bilingual string selector (Tiếng Việt / English) */
export function tx(lang: AppLanguage, vi: string, en: string): string {
  return lang === 'vi' ? vi : en;
}

export const MOOD_CHIP_LABELS: Record<string, { vi: string; en: string }> = {
  Relax: { vi: 'Thư giãn', en: 'Relax' },
  Sleep: { vi: 'Ngủ ngon', en: 'Sleep' },
  Energize: { vi: 'Năng lượng', en: 'Energize' },
  Sad: { vi: 'Tâm trạng', en: 'Sad' },
  Romance: { vi: 'Lãng mạn', en: 'Romance' },
  'Feel Good': { vi: 'Yêu đời', en: 'Feel Good' },
  Workout: { vi: 'Tập luyện', en: 'Workout' },
  Party: { vi: 'Tiệc tùng', en: 'Party' },
  Commute: { vi: 'Di chuyển', en: 'Commute' },
  Focus: { vi: 'Tập trung', en: 'Focus' },
};
