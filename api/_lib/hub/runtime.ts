export const DEFAULT_APP_BASE_URL = 'https://european-castle-hotel.vercel.app';

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export function getAppBaseUrl(): string {
  const configured = (process.env.APP_BASE_URL || process.env.PUBLIC_SITE_URL || '').trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }
  if (!isProductionRuntime()) {
    const port = process.env.PORT || '3000';
    return `http://localhost:${port}`;
  }
  return DEFAULT_APP_BASE_URL;
}

export function hasLinePayCredentials(): boolean {
  return Boolean(process.env.LINE_PAY_CHANNEL_ID?.trim() && process.env.LINE_PAY_CHANNEL_SECRET?.trim());
}

export type CheckoutMode = 'line_pay' | 'line_confirm' | 'mock';

export function getCheckoutMode(): CheckoutMode {
  if (hasLinePayCredentials()) {
    const configured = (process.env.LINE_PAY_ENV || '').trim().toLowerCase();
    if (configured === 'mock' && !isProductionRuntime()) return 'mock';
    return 'line_pay';
  }
  if (isProductionRuntime()) return 'line_confirm';
  const configured = (process.env.LINE_PAY_ENV || '').trim().toLowerCase();
  if (configured === 'mock' || !configured) return 'mock';
  return 'line_confirm';
}
