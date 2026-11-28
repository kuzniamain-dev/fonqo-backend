import { generateReferralCode, maskName, normalizeReferralCode, REFERRAL_CODE_PATTERN } from './referral-code';

describe('normalizeReferralCode', () => {
  it.each([
    ['abc123xy', 'abc123xy'],
    ['  ABC123xy ', 'abc123xy'],
    ['olena-k', 'olena-k'],
    ['ab3', 'ab3'],
  ])('accepts %p as %p', (input, expected) => {
    expect(normalizeReferralCode(input)).toBe(expected);
  });

  it.each([undefined, null, 42, '', 'ab', '-abc', 'abc-', 'ab_c', 'abc def', 'код', 'a'.repeat(33), 'x'.repeat(200)])(
    'rejects %p',
    (input) => {
      expect(normalizeReferralCode(input)).toBeNull();
    },
  );
});

describe('generateReferralCode', () => {
  it('produces valid, unambiguous codes', () => {
    for (let index = 0; index < 200; index += 1) {
      const code = generateReferralCode();
      expect(code).toMatch(REFERRAL_CODE_PATTERN);
      expect(code).toHaveLength(8);
      expect(code).not.toMatch(/[ilo01]/);
    }
  });
});

describe('maskName', () => {
  it.each([
    ['Олексій Мороз', 'Олексій М.'],
    ['Софія', 'Софія'],
    ['  Марта   Анна  левченко ', 'Марта Л.'],
    ['Olena Kovalenko', 'Olena K.'],
    ['', ''],
  ])('masks %p as %p', (input, expected) => {
    expect(maskName(input)).toBe(expected);
  });
});
