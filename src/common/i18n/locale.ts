export const SUPPORTED_LOCALES = ['en', 'sv', 'de', 'fr', 'it', 'es', 'no', 'da', 'nl', 'uk'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

const ALIASES: Record<string, Locale> = { nb: 'no', nn: 'no' };

export function toLocale(value: unknown): Locale | null {
  if (typeof value !== 'string') return null;
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  if (!base) return null;
  if ((SUPPORTED_LOCALES as readonly string[]).includes(base)) return base as Locale;
  return ALIASES[base] ?? null;
}

export function resolveLocale(...candidates: unknown[]): Locale {
  for (const candidate of candidates) {
    const locale = toLocale(candidate);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}
