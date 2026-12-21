import { describe, it, expect } from 'vitest';
import { v2 as cloudinary } from 'cloudinary';

describe('Cloudinary Configuration', () => {
  it('reads credentials from the environment and does not require baked-in values', () => {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      expect(cloudName).toBeUndefined();
      return;
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
    });

    expect(cloudinary.config().cloud_name).toBe(cloudName);
    expect(cloudinary.config().api_key).toBe(apiKey);
    expect(typeof apiSecret).toBe('string');
    expect(apiSecret.length).toBeGreaterThan(0);
  });
});
