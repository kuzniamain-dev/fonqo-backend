import { AppError } from '../common/errors/app-error';
import { escapeLike } from './admin-users.service';
import { decodeCursor, encodeCursor, keysetCondition, sliceKeysetPage } from './pagination';

const ID = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('cursor pagination helpers', () => {
  it('round-trips a cursor', () => {
    const at = new Date('2026-10-31T12:34:56.789Z');
    const decoded = decodeCursor(encodeCursor(at, ID));
    expect(decoded?.at.toISOString()).toBe(at.toISOString());
    expect(decoded?.id).toBe(ID);
  });

  it('treats a missing cursor as the first page', () => {
    expect(decodeCursor(undefined)).toBeNull();
    expect(keysetCondition('createdAt', null)).toBeUndefined();
  });

  it.each([
    '',
    'not-a-cursor',
    Buffer.from('123.not-a-uuid').toString('base64url'),
    Buffer.from(`abc.${ID}`).toString('base64url'),
  ])('rejects the malformed cursor %p', (cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(AppError);
    try {
      decodeCursor(cursor);
    } catch (error) {
      expect(error).toMatchObject({ code: 'invalid_cursor', status: 422 });
    }
  });

  it('builds a keyset condition on the sort field then the id', () => {
    const at = new Date('2026-10-31T00:00:00.000Z');
    expect(keysetCondition('createdAt', { at, id: ID })).toEqual({
      OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: ID } }],
    });
  });

  it('slices one extra row into a next cursor', () => {
    const rows = [1, 2, 3].map((n) => ({
      id: `0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5${n}`,
      at: new Date(1_000 * n),
    }));
    const page = sliceKeysetPage(rows, 2, (row) => row.at);
    expect(page.rows).toHaveLength(2);
    expect(decodeCursor(page.nextCursor ?? undefined)).toEqual({ at: rows[1].at, id: rows[1].id });
    expect(sliceKeysetPage(rows.slice(0, 2), 2, (row) => row.at).nextCursor).toBeNull();
  });
});

describe('escapeLike', () => {
  it('escapes percent, underscore and backslash', () => {
    expect(escapeLike('50%_off\\now')).toBe('50\\%\\_off\\\\now');
    expect(escapeLike('plain')).toBe('plain');
  });
});
