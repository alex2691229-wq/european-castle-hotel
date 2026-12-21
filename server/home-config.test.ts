import { describe, expect, it } from 'vitest';
import { parseAndValidateImageList } from '../api/_lib/hub/image-validate.js';

describe('home_config image persistence validation', () => {
  it('keeps blob and site-relative hero images', () => {
    const json = parseAndValidateImageList([
      'https://abc.public.blob.vercel-storage.com/oubao/hero.jpg',
      '/hotel_exterior_night.webp',
    ]);
    const parsed = JSON.parse(json);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toContain('public.blob.vercel-storage.com');
  });
});
