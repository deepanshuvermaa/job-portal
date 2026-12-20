import { describe, expect, it } from 'vitest';
import { sizedImageUrl } from './imageUrl';

const PHOTO = 'https://res.cloudinary.com/localjobs/image/upload/v1712345678/workers/abc123.jpg';

describe('sizedImageUrl', () => {
  it('asks Cloudinary for twice the display size, in an automatic format and quality', () => {
    expect(sizedImageUrl(PHOTO, 56)).toBe('https://res.cloudinary.com/localjobs/image/upload/f_auto,q_auto,c_limit,w_112/v1712345678/workers/abc123.jpg');
  });

  it('keeps the photo path and any transformation that was already there, after the size', () => {
    const withCrop = 'https://res.cloudinary.com/localjobs/image/upload/c_fill,g_face/v1/workers/a.png';
    expect(sizedImageUrl(withCrop, 80)).toBe('https://res.cloudinary.com/localjobs/image/upload/f_auto,q_auto,c_limit,w_160/c_fill,g_face/v1/workers/a.png');
  });

  it('leaves every other URL unchanged', () => {
    for (const url of [
      'https://example.com/photo.jpg',
      'data:image/png;base64,AAAA',
      'blob:https://localjobs.in/1234',
      'https://res.cloudinary.com/localjobs/video/upload/v1/intro.mp4',
      'https://res.cloudinary.com/localjobs/image/authenticated/s--Ab12Cd34--/v1/kyc/front.jpg',
      'https://res.cloudinary.com/localjobs/image/upload/s--Ab12Cd34--/v1/workers/a.jpg',
      'http://res.cloudinary.com/localjobs/image/upload/v1/workers/a.jpg',
    ]) {
      expect(sizedImageUrl(url, 56)).toBe(url);
    }
  });

  it('gives undefined for a missing photo', () => {
    expect(sizedImageUrl(null, 56)).toBeUndefined();
    expect(sizedImageUrl(undefined, 56)).toBeUndefined();
    expect(sizedImageUrl('', 56)).toBeUndefined();
  });
});
