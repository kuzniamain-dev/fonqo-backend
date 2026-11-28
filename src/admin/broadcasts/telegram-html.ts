const PLAIN_TAGS = new Set(['b', 'i', 'u', 's', 'tg-spoiler']);
const NAMED_ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"' };
const ENTITY_PATTERN = /&(?:(lt|gt|amp|quot)|#(\d{1,7})|#x([0-9a-fA-F]{1,6}));/g;
const TAG_PATTERN = /^<(\/?)([a-z][a-z-]*)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>$/;
const ATTRIBUTE_PATTERN = /([a-z-]+)(?:="([^"]*)")?/g;
const LANGUAGE_CLASS_PATTERN = /^language-[A-Za-z0-9_+#.-]{1,32}$/;
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'tg:']);

export class TelegramHtmlError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'TelegramHtmlError';
  }
}

export function isAllowedLink(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!LINK_PROTOCOLS.has(parsed.protocol)) return false;
    return parsed.protocol === 'tg:' || parsed.hostname !== '';
  } catch {
    return false;
  }
}

function decodeEntities(raw: string): string {
  const unescaped = raw.replace(ENTITY_PATTERN, '');
  if (unescaped.includes('&')) throw new TelegramHtmlError('unescaped ampersand');
  return raw.replace(
    ENTITY_PATTERN,
    (_match, named: string | undefined, decimal: string | undefined, hex: string | undefined) => {
      if (named) return NAMED_ENTITIES[named];
      const codePoint = decimal ? Number(decimal) : Number.parseInt(hex as string, 16);
      if (codePoint > 0x10ffff) throw new TelegramHtmlError('invalid numeric entity');
      return String.fromCodePoint(codePoint);
    },
  );
}

function readAttributes(source: string): Map<string, string | null> {
  const attributes = new Map<string, string | null>();
  for (const match of source.matchAll(ATTRIBUTE_PATTERN)) {
    if (attributes.has(match[1])) throw new TelegramHtmlError('duplicate attribute');
    attributes.set(match[1], match[2] ?? null);
  }
  return attributes;
}

function checkAttributes(
  tag: string,
  attributes: Map<string, string | null>,
  parent: string | undefined,
): void {
  const names = [...attributes.keys()];
  if (tag === 'a') {
    const href = attributes.get('href');
    if (names.length !== 1 || !href) throw new TelegramHtmlError('link needs only href');
    if (!isAllowedLink(decodeEntities(href))) throw new TelegramHtmlError('link protocol is not allowed');
    return;
  }
  if (tag === 'code' && names.length > 0) {
    const value = attributes.get('class');
    if (names.length !== 1 || !value || parent !== 'pre' || !LANGUAGE_CLASS_PATTERN.test(value)) {
      throw new TelegramHtmlError('invalid code attributes');
    }
    return;
  }
  if (tag === 'blockquote' && names.length > 0) {
    if (names.length !== 1 || !attributes.has('expandable') || attributes.get('expandable') !== null) {
      throw new TelegramHtmlError('invalid blockquote attributes');
    }
    return;
  }
  if (names.length > 0) throw new TelegramHtmlError('unexpected attributes');
}

function checkNesting(tag: string, stack: string[]): void {
  const parent = stack.at(-1);
  if (parent === 'code') throw new TelegramHtmlError('code cannot contain tags');
  if (parent === 'pre' && tag !== 'code') throw new TelegramHtmlError('pre can only contain code');
  if ((tag === 'pre' || tag === 'blockquote') && stack.length > 0)
    throw new TelegramHtmlError('block tag must be at the top level');
  if (stack.includes(tag)) throw new TelegramHtmlError('tag cannot be nested in itself');
}

export function parseTelegramHtml(html: string): string {
  const stack: string[] = [];
  let text = '';
  let position = 0;

  while (position < html.length) {
    const open = html.indexOf('<', position);
    const chunk = open === -1 ? html.slice(position) : html.slice(position, open);
    if (chunk.includes('>')) throw new TelegramHtmlError('unescaped angle bracket');
    text += decodeEntities(chunk);
    if (open === -1) break;

    const close = html.indexOf('>', open);
    if (close === -1) throw new TelegramHtmlError('unterminated tag');
    const match = TAG_PATTERN.exec(html.slice(open, close + 1));
    if (!match) throw new TelegramHtmlError('malformed tag');
    const [, slash, tag, attributeSource] = match;
    if (!PLAIN_TAGS.has(tag) && !['a', 'code', 'pre', 'blockquote'].includes(tag)) {
      throw new TelegramHtmlError('unsupported tag');
    }

    if (slash) {
      if (attributeSource.trim() !== '' || stack.pop() !== tag) throw new TelegramHtmlError('unbalanced tag');
    } else {
      checkNesting(tag, stack);
      checkAttributes(tag, readAttributes(attributeSource), stack.at(-1));
      stack.push(tag);
    }
    position = close + 1;
  }

  if (stack.length > 0) throw new TelegramHtmlError('unclosed tag');
  return text;
}
