import { Errors } from '../common/errors/app-error';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

const CURSOR_PATTERN = /^(\d{1,16})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export interface PageCursor {
  at: Date;
  id: string;
}

export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.getTime()}.${id}`).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): PageCursor | null {
  if (cursor === undefined) return null;
  const match = CURSOR_PATTERN.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  const at = match ? new Date(Number(match[1])) : null;
  if (!match || !at || Number.isNaN(at.getTime())) {
    throw Errors.invalid('invalid_cursor', 'Некоректний курсор сторінки. Оновіть список і спробуйте ще раз.');
  }
  return { at, id: match[2] };
}

export function keysetCondition<Where>(field: string, cursor: PageCursor | null): Where | undefined {
  if (!cursor) return undefined;
  return {
    OR: [{ [field]: { lt: cursor.at } }, { [field]: cursor.at, id: { lt: cursor.id } }],
  } as unknown as Where;
}

export function sliceKeysetPage<Row extends { id: string }>(
  rows: Row[],
  limit: number,
  keyOf: (row: Row) => Date,
): { rows: Row[]; nextCursor: string | null } {
  if (rows.length <= limit) return { rows, nextCursor: null };
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { rows: page, nextCursor: encodeCursor(keyOf(last), last.id) };
}
