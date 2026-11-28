import { LOGIN_LINK_TTL_MINUTES } from '../auth/telegram-login.service';
import { DEFAULT_LOCALE, type Locale } from '../common/i18n/locale';
import type { DeviceInfo } from '../common/util/device';
import type { InlineKeyboardButton } from './telegram-api.service';
import { BOT_COPY, type BotCopy } from './telegram.copy';

export function isTelegramButtonUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (host.endsWith('.local') || host.endsWith('.localhost')) return false;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes('.');
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;');
}

export function copyFor(locale: Locale | null | undefined): BotCopy {
  return BOT_COPY[locale ?? DEFAULT_LOCALE];
}

function homePath(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? '/' : `/${locale}`;
}

export function loginLinkUrl(appUrl: string, locale: Locale, token: string): string {
  return `${appUrl}${homePath(locale)}#login=${token}`;
}

export function openSiteUrl(appUrl: string, locale: Locale): string {
  return `${appUrl}${homePath(locale)}?login=telegram`;
}

function link(url: string, text: string): string {
  return `<a href="${escapeAttribute(url)}">${escapeHtml(text)}</a>`;
}

function withSiteLink(text: string, appUrl: string, url: string, label: string): string {
  return isTelegramButtonUrl(appUrl) ? text : `${text}\n\n${link(url, label)}`;
}

function siteKeyboard(appUrl: string, url: string, label: string): InlineKeyboardButton[][] | undefined {
  return isTelegramButtonUrl(appUrl) ? [[{ text: label, url }]] : undefined;
}

export function deviceLabel(device: DeviceInfo, copy: BotCopy): string {
  if (!device.browser && !device.system) return copy.unknownDevice;
  return `${device.browser ?? copy.unknownBrowser}, ${device.system ?? copy.unknownSystem}`;
}

export function legalUrl(appUrl: string, locale: Locale, document: 'terms' | 'privacy'): string {
  const prefix = locale === DEFAULT_LOCALE ? '' : `/${locale}`;
  return `${appUrl}${prefix}/legal/${document}`;
}

function legalConsent(kind: 'confirm' | 'visit', locale: Locale, appUrl: string): string {
  const copy = copyFor(locale);
  const terms = link(legalUrl(appUrl, locale, 'terms'), copy.termsName);
  const privacy = link(legalUrl(appUrl, locale, 'privacy'), copy.privacyName);
  return kind === 'confirm' ? copy.confirmConsent(terms, privacy) : copy.visitConsent(terms, privacy);
}

function siteLoginText(lead: string | null, locale: Locale, appUrl: string, token: string, isNewUser: boolean): string {
  const copy = copyFor(locale);
  const hint = copy.siteLoginHint(copy.openSite, LOGIN_LINK_TTL_MINUTES);
  const parts = [lead ? `${lead} ${hint}` : hint, ...(isNewUser ? ['', legalConsent('visit', locale, appUrl)] : [])];
  return withSiteLink(parts.join('\n'), appUrl, loginLinkUrl(appUrl, locale, token), copy.openSite);
}

export const messages = {
  greeting: (locale: Locale, appUrl: string, token: string, isNewUser = false) =>
    siteLoginText(copyFor(locale).greetingLead, locale, appUrl, token, isNewUser),
  help: (locale: Locale, appUrl: string, token: string, isNewUser = false) =>
    siteLoginText(null, locale, appUrl, token, isNewUser),
  loginPrompt: (locale: Locale, device: DeviceInfo, isNewUser = false, appUrl = '') => {
    const copy = copyFor(locale);
    return [
      `<b>${copy.loginTitle}</b>`,
      '',
      copy.loginBody(escapeHtml(deviceLabel(device, copy))),
      ...(isNewUser && appUrl ? ['', legalConsent('confirm', locale, appUrl)] : []),
    ].join('\n');
  },
  confirmed: (locale: Locale, appUrl: string) => {
    const copy = copyFor(locale);
    return withSiteLink(copy.confirmed, appUrl, openSiteUrl(appUrl, locale), copy.openSite);
  },
  cancelled: (locale: Locale) => copyFor(locale).cancelled,
  expired: (locale: Locale) => copyFor(locale).expired,
  invalid: (locale: Locale) => copyFor(locale).invalid,
  alreadyUsed: (locale: Locale) => copyFor(locale).alreadyUsed,
};

export function loginKeyboard(locale: Locale, loginId: string): InlineKeyboardButton[][] {
  const copy = copyFor(locale);
  return [
    [{ text: copy.confirmButton, callback_data: `lc:${loginId}:y` }],
    [{ text: copy.cancelButton, callback_data: `lc:${loginId}:n` }],
  ];
}

export function openSiteKeyboard(locale: Locale, appUrl: string): InlineKeyboardButton[][] | undefined {
  return siteKeyboard(appUrl, openSiteUrl(appUrl, locale), copyFor(locale).openSite);
}

export function loginLinkKeyboard(locale: Locale, appUrl: string, token: string): InlineKeyboardButton[][] | undefined {
  return siteKeyboard(appUrl, loginLinkUrl(appUrl, locale, token), copyFor(locale).openSite);
}
