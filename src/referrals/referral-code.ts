import { randomInt } from 'node:crypto';

export const REFERRAL_CODE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;
export const REFERRAL_CODE_MAX_LENGTH = 32;

const GENERATED_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const GENERATED_LENGTH = 8;

export function normalizeReferralCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > REFERRAL_CODE_MAX_LENGTH * 2) return null;
  const code = value.trim().toLowerCase();
  return REFERRAL_CODE_PATTERN.test(code) ? code : null;
}

export function generateReferralCode(): string {
  let code = '';
  for (let index = 0; index < GENERATED_LENGTH; index += 1) {
    code += GENERATED_ALPHABET[randomInt(GENERATED_ALPHABET.length)];
  }
  return code;
}

export function maskName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const [first, ...rest] = words;
  const last = rest.at(-1);
  return last ? `${first} ${last.charAt(0).toLocaleUpperCase()}.` : first;
}
