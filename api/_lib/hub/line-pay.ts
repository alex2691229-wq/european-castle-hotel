import { createHmac, randomUUID } from 'node:crypto';
import { getCheckoutMode, isProductionRuntime } from './runtime.js';

export type LinePayMode = 'sandbox' | 'production' | 'mock';

export type LinePayRequestResult = {
  mode: LinePayMode;
  transactionId: string;
  paymentUrl: string;
  raw: unknown;
};

function envMode(): LinePayMode {
  if (getCheckoutMode() !== 'line_pay') return 'mock';
  const configured = (process.env.LINE_PAY_ENV || '').trim().toLowerCase();
  if (configured === 'production') return 'production';
  return 'sandbox';
}

export function getLinePayMode(): LinePayMode {
  return envMode();
}

export function isLinePayMockMode(): boolean {
  return getCheckoutMode() === 'mock';
}

function apiBase(mode: LinePayMode): string {
  return mode === 'production'
    ? 'https://api-pay.line.me'
    : 'https://sandbox-api-pay.line.me';
}

export function signLinePayRequest(channelSecret: string, uri: string, body: string, nonce: string): string {
  return createHmac('sha256', channelSecret)
    .update(`${channelSecret}${uri}${body}${nonce}`)
    .digest('base64');
}

async function linePayFetch(uri: string, payload: Record<string, unknown>) {
  const mode = getLinePayMode();
  if (mode === 'mock') {
    throw new Error('LINE Pay mock mode does not call the remote API');
  }
  const channelId = process.env.LINE_PAY_CHANNEL_ID?.trim();
  const channelSecret = process.env.LINE_PAY_CHANNEL_SECRET?.trim();
  if (!channelId || !channelSecret) {
    throw new Error('LINE Pay credentials are not configured');
  }

  const body = JSON.stringify(payload);
  const nonce = randomUUID();
  const authorization = signLinePayRequest(channelSecret, uri, body, nonce);
  const response = await fetch(`${apiBase(mode)}${uri}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-LINE-ChannelId': channelId,
      'X-LINE-Authorization-Nonce': nonce,
      'X-LINE-Authorization': authorization,
    },
    body,
  });
  const json = await response.json() as {
    returnCode?: string;
    returnMessage?: string;
    info?: Record<string, unknown>;
  };
  if (!response.ok || json.returnCode !== '0000') {
    throw new Error(json.returnMessage || `LINE Pay request failed (${json.returnCode || response.status})`);
  }
  return json;
}

export async function requestLinePayPayment(input: {
  orderId: string;
  amount: number;
  productName: string;
  confirmUrl: string;
  cancelUrl: string;
  mockCheckoutUrl: string;
}): Promise<LinePayRequestResult> {
  const mode = getLinePayMode();
  if (mode === 'mock') {
    if (isProductionRuntime()) {
      throw new Error('正式環境禁止模擬付款');
    }
    const transactionId = `MOCK${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const joiner = input.mockCheckoutUrl.includes('?') ? '&' : '?';
    const paymentUrl = `${input.mockCheckoutUrl}${joiner}orderId=${encodeURIComponent(input.orderId)}&transactionId=${encodeURIComponent(transactionId)}`;
    return {
      mode,
      transactionId,
      paymentUrl,
      raw: { mock: true, orderId: input.orderId, transactionId },
    };
  }

  const json = await linePayFetch('/v3/payments/request', {
    amount: input.amount,
    currency: 'TWD',
    orderId: input.orderId,
    packages: [
      {
        id: input.orderId,
        amount: input.amount,
        name: '歐堡商務汽車旅館',
        products: [
          {
            name: input.productName,
            quantity: 1,
            price: input.amount,
          },
        ],
      },
    ],
    redirectUrls: {
      confirmUrl: input.confirmUrl,
      cancelUrl: input.cancelUrl,
    },
  });

  const info = json.info || {};
  const transactionId = String(info.transactionId || '');
  const paymentUrlInfo = (info.paymentUrl || {}) as { web?: string; app?: string };
  const paymentUrl = paymentUrlInfo.web || paymentUrlInfo.app || '';
  if (!transactionId || !paymentUrl) {
    throw new Error('LINE Pay 未回傳付款網址');
  }
  return { mode, transactionId, paymentUrl, raw: json };
}

function assertMockTransactionAllowed(transactionId: string) {
  if (!transactionId.startsWith('MOCK')) return;
  if (isProductionRuntime() || !isLinePayMockMode()) {
    throw new Error('正式或 sandbox 模式不接受 MOCK 交易編號');
  }
}

export async function confirmLinePayPayment(transactionId: string, amount: number) {
  assertMockTransactionAllowed(transactionId);
  if (isLinePayMockMode()) {
    if (isProductionRuntime()) {
      throw new Error('正式環境禁止模擬付款確認');
    }
    return { mock: true, transactionId, amount, returnCode: '0000' };
  }
  return linePayFetch(`/v3/payments/${encodeURIComponent(transactionId)}/confirm`, {
    amount,
    currency: 'TWD',
  });
}

export async function refundLinePayPayment(transactionId: string, amount: number) {
  assertMockTransactionAllowed(transactionId);
  if (isLinePayMockMode()) {
    if (isProductionRuntime()) {
      throw new Error('正式環境禁止模擬退款');
    }
    return { mock: true, transactionId, refundAmount: amount, returnCode: '0000' };
  }
  return linePayFetch(`/v3/payments/${encodeURIComponent(transactionId)}/refund`, {
    refundAmount: amount,
  });
}
