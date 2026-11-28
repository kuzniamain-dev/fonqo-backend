import { randomToken, safeEqual, sha256Hex } from './crypto';

describe('crypto helpers', () => {
  it('hashes deterministically and never returns the input', () => {
    expect(sha256Hex('token')).toBe(sha256Hex('token'));
    expect(sha256Hex('token')).not.toContain('token');
    expect(sha256Hex('token')).toHaveLength(64);
  });

  it('generates url-safe, unique tokens of the expected size', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => randomToken(24)));
    expect(tokens.size).toBe(200);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it('compares strings in a length-safe way', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
