import { isAllowedPictureUrl, sniffImageType } from './avatar-source';

const bytes = (...values: number[]) => Uint8Array.from(values);

describe('sniffImageType', () => {
  it('recognises JPEG, PNG and WebP by their signatures', () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0))).toBe('image/jpeg');
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    expect(sniffImageType(Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1'))).toBe('image/webp');
  });

  it.each([
    ['empty input', bytes()],
    ['an HTML document', Buffer.from('<html><script>alert(1)</script>')],
    ['an SVG image', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['a GIF image', Buffer.from('GIF89a')],
    ['a truncated PNG', bytes(0x89, 0x50, 0x4e)],
  ])('rejects %s', (_label, input) => {
    expect(sniffImageType(input)).toBeNull();
  });
});

describe('isAllowedPictureUrl', () => {
  it.each([
    'https://cdn4.telesco.pe/file/abc.jpg',
    'https://telesco.pe/file/abc.jpg',
    'https://t.me/i/userpic/320/abc.jpg',
    'https://cdn5.cdn-telegram.org/file.jpg',
    'https://core.telegram.org/x.png',
  ])('allows %s', (url) => {
    expect(isAllowedPictureUrl(url)).toBe(true);
  });

  it.each([
    'http://cdn4.telesco.pe/file/abc.jpg',
    'https://evil.example/telesco.pe/a.jpg',
    'https://telesco.pe.evil.example/a.jpg',
    'https://eviltelesco.pe/a.jpg',
    'https://user:pass@cdn4.telesco.pe/a.jpg',
    'https://cdn4.telesco.pe:8443/a.jpg',
    'https://127.0.0.1/a.jpg',
    'https://localhost/a.jpg',
    'file:///etc/passwd',
    'not a url',
    '',
  ])('rejects %s', (url) => {
    expect(isAllowedPictureUrl(url)).toBe(false);
  });
});
