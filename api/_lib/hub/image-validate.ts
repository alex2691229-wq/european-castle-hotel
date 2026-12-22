export const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME)[number];

export function detectImageMime(buffer: Buffer): AllowedImageMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8
    && buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
    && buffer[4] === 0x0d
    && buffer[5] === 0x0a
    && buffer[6] === 0x1a
    && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function decodeImageDataUrl(imageData: string): { buffer: Buffer; mime: AllowedImageMime } {
  if (typeof imageData !== 'string' || !imageData.startsWith('data:image/')) {
    throw new Error('無效的圖片格式');
  }
  const match = imageData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('無效的圖片格式');
  }
  const declared = match[1].toLowerCase();
  if (declared === 'image/svg+xml' || declared === 'image/svg' || declared.includes('html')) {
    throw new Error('僅接受 JPEG、PNG、WebP 圖片');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    throw new Error('圖片內容是空的');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('圖片超過 8MB 上限');
  }
  const mime = detectImageMime(buffer);
  if (!mime) {
    throw new Error('僅接受 JPEG、PNG、WebP 圖片');
  }
  return { buffer, mime };
}

export function isAllowedImageUrl(url: string): boolean {
  const value = url.trim();
  if (!value) return false;
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('..')) return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.public.blob.vercel-storage.com')
      || host.endsWith('.blob.vercel-storage.com')
      || host === 'res.cloudinary.com'
      || host.endsWith('.cloudinary.com')
      || host === 'european-castle-hotel.vercel.app'
    );
  } catch {
    return false;
  }
}

export function isLegacyPlaceholderUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    return host === 'placehold.co' || host.endsWith('.placehold.co') || host === 'via.placeholder.com';
  } catch {
    return false;
  }
}

export function parseAndValidateImageList(images: unknown, options?: { allowUrls?: string[] }): string {
  let list: unknown = images;
  if (typeof images === 'string') {
    const trimmed = images.trim();
    if (!trimmed) return JSON.stringify([]);
    if (trimmed.startsWith('[')) {
      list = JSON.parse(trimmed);
    } else {
      list = [trimmed];
    }
  }
  if (!Array.isArray(list)) {
    throw new Error('房型照片必須是網址陣列');
  }
  const urls = list.map(item => String(item || '').trim()).filter(Boolean);
  const allowedExisting = new Set((options?.allowUrls || []).map(item => item.trim()).filter(Boolean));
  for (const url of urls) {
    if (!isAllowedImageUrl(url) && !allowedExisting.has(url) && !isLegacyPlaceholderUrl(url)) {
      throw new Error('房型照片網址僅允許 https 或站內路徑');
    }
  }
  return JSON.stringify(urls);
}
