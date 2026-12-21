export const SECURITY_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com https://res.cloudinary.com https://*.cloudinary.com",
    "connect-src 'self' https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com https://vercel.com https://*.vercel-storage.com",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
  ].join('; '),
};

export function applySecurityHeaders(res: { setHeader: (name: string, value: string) => void }): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
}

export function corsOrigin(): string {
  const configured = (process.env.APP_BASE_URL || process.env.PUBLIC_SITE_URL || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  if (process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production') {
    return 'https://european-castle-hotel.vercel.app';
  }
  return '*';
}
