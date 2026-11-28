import { isAllowedLink, parseTelegramHtml, TelegramHtmlError } from './telegram-html';

describe('parseTelegramHtml', () => {
  it('returns the visible text with entities decoded', () => {
    expect(parseTelegramHtml('<b>Привіт</b> &lt;світ&gt; &amp; &quot;усі&quot; &#128512;')).toBe(
      'Привіт <світ> & "усі" 😀',
    );
  });

  it.each([
    '<b>жирний</b>',
    '<i>курсив</i> <u>підкреслений</u> <s>закреслений</s>',
    '<tg-spoiler>спойлер</tg-spoiler>',
    '<b><i><u><s><tg-spoiler>усе разом</tg-spoiler></s></u></i></b>',
    '<a href="https://fonqo.shop/?a=1&amp;b=2">посилання</a>',
    '<a href="tg://user?id=1">згадка</a>',
    '<code>код</code>',
    '<pre>блок</pre>',
    '<pre><code class="language-python">print(1)</code></pre>',
    '<blockquote>цитата</blockquote>',
    '<blockquote expandable>згортана <b>цитата</b></blockquote>',
    '',
  ])('accepts %s', (html) => {
    expect(() => parseTelegramHtml(html)).not.toThrow();
  });

  it.each([
    ['unsupported tag', '<script>alert(1)</script>'],
    ['unsupported inline tag', '<div>текст</div>'],
    ['image tag', '<img src="https://example.com/a.png">'],
    ['event attribute', '<b onclick="x()">текст</b>'],
    ['style attribute', '<i style="color:red">текст</i>'],
    ['javascript link', '<a href="javascript:alert(1)">клік</a>'],
    ['data link', '<a href="data:text/html,x">клік</a>'],
    ['link without href', '<a>клік</a>'],
    ['link with extra attribute', '<a href="https://a.b" target="_blank">клік</a>'],
    ['unclosed tag', '<b>текст'],
    ['stray closing tag', 'текст</b>'],
    ['crossed tags', '<b><i>текст</b></i>'],
    ['tag nested in itself', '<b><b>текст</b></b>'],
    ['nested quote', '<blockquote><blockquote>x</blockquote></blockquote>'],
    ['tag inside code', '<code><b>x</b></code>'],
    ['non-code tag in pre', '<pre><b>x</b></pre>'],
    ['quote inside a mark', '<b><blockquote>x</blockquote></b>'],
    ['language on standalone code', '<code class="language-js">x</code>'],
    ['bad language class', '<pre><code class="evil">x</code></pre>'],
    ['bare ampersand', 'Том & Джері'],
    ['unknown named entity', 'a&nbsp;b'],
    ['bare closing bracket', '2 > 1'],
    ['bare opening bracket', '1 < 2'],
    ['out of range entity', '&#9999999;'],
  ])('rejects %s', (_name, html) => {
    expect(() => parseTelegramHtml(html)).toThrow(TelegramHtmlError);
  });
});

describe('isAllowedLink', () => {
  it.each(['https://fonqo.shop', 'http://example.com/a?b=1', 'tg://user?id=5'])('allows %s', (url) => {
    expect(isAllowedLink(url)).toBe(true);
  });

  it.each(['javascript:alert(1)', 'data:text/html,1', 'ftp://example.com', 'fonqo.shop', '', 'https://'])(
    'blocks %s',
    (url) => {
      expect(isAllowedLink(url)).toBe(false);
    },
  );
});
