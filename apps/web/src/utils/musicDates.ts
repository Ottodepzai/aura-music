import type { AppLanguage } from './i18n';

export function musicAgeLabel(date: string | undefined, language: AppLanguage): string {
  const elapsed = Date.now() - Date.parse(date ?? '');
  if (!Number.isFinite(elapsed)) return '';
  const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  if (elapsed < 3_600_000) return relative.format(-Math.floor(Math.max(0, elapsed) / 60_000), 'minute');
  if (elapsed < 86_400_000) return relative.format(-Math.floor(elapsed / 3_600_000), 'hour');
  return relative.format(-Math.floor(elapsed / 86_400_000), 'day');
}
