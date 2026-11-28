import { resolveLocale, toLocale } from './locale';

describe('toLocale', () => {
  it.each([
    ['uk', 'uk'],
    ['de-AT', 'de'],
    ['pt_BR', null],
    ['NB', 'no'],
    ['nn', 'no'],
    ['sv', 'sv'],
    ['', null],
    [undefined, null],
    [42, null],
  ])('maps %p to %p', (input, expected) => {
    expect(toLocale(input)).toBe(expected);
  });
});

describe('resolveLocale', () => {
  it('takes the first supported candidate and falls back to English', () => {
    expect(resolveLocale(null, 'pl', 'fr')).toBe('fr');
    expect(resolveLocale('xx', undefined)).toBe('en');
  });
});
