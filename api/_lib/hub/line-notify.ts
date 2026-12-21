import { sql } from 'drizzle-orm';
import { getDB } from '../db.js';
import { notificationLogs } from '../../../drizzle/schema.js';
import { dateFromDb, nightCount } from './dates.js';

export type CounterEventType = 'booking_paid' | 'booking_cancelled' | 'booking_refunded' | 'quick_close' | 'quick_reopen' | 'close_all_today';

type BookingNotice = {
  id: number;
  confirmationCode?: string | null;
  guestName: string;
  guestPhone: string;
  specialRequests?: string | null;
  checkInDate: Date | string;
  checkOutDate: Date | string;
  arrivalTime?: string | null;
  quantity?: number | null;
  totalPrice: string | number;
  roomName: string;
};

function money(value: string | number): string {
  return `NT$ ${Math.round(Number(value)).toLocaleString('zh-TW')}`;
}

export function formatBookingNotice(statusLabel: string, booking: BookingNotice): string {
  const checkIn = dateFromDb(booking.checkInDate);
  const checkOut = dateFromDb(booking.checkOutDate);
  const nights = nightCount(checkIn, checkOut);
  const code = booking.confirmationCode || `OB-${booking.id}`;
  return [
    `【歐堡櫃檯通知】${statusLabel}`,
    `訂單編號：${code}`,
    `入住／退房：${checkIn} → ${checkOut}（${nights} 晚）`,
    `預計到店：${booking.arrivalTime || '未填'}`,
    `房型：${booking.roomName} × ${booking.quantity || 1} 間`,
    `實收金額：${money(booking.totalPrice)}`,
    `住客：${booking.guestName}`,
    `電話：${booking.guestPhone}`,
    `備註：${booking.specialRequests?.trim() || '無'}`,
    '請立即登錄靈知系統留房',
  ].join('\n');
}

export function formatQuotaNotice(statusLabel: string, roomName: string, date: string, reason?: string | null): string {
  return [
    `【歐堡櫃檯通知】${statusLabel}`,
    `日期：${date}`,
    `房型：${roomName}`,
    `原因：${reason || '現場調整'}`,
    '請立即登錄靈知系統留房',
  ].join('\n');
}

function flexMessage(title: string, body: string) {
  return {
    type: 'flex',
    altText: title,
    contents: {
      type: 'bubble',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0B162C',
        contents: [
          { type: 'text', text: '歐堡商務汽車旅館', color: '#C8A464', weight: 'bold', size: 'sm' },
          { type: 'text', text: title, color: '#FFFFFF', weight: 'bold', size: 'md', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        contents: body.split('\n').map(line => ({
          type: 'text',
          text: line,
          wrap: true,
          size: 'sm',
          margin: 'sm',
        })),
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          { type: 'text', text: '請立即登錄靈知系統留房', color: '#C8A464', weight: 'bold', size: 'sm', wrap: true },
        ],
      },
    },
  };
}

async function writeLog(input: {
  eventType: CounterEventType;
  bookingId?: number | null;
  roomTypeId?: number | null;
  targetDate?: string | null;
  payload: unknown;
  messageText: string;
  status: 'sent' | 'simulated' | 'failed';
  errorMessage?: string | null;
}) {
  const db = await getDB();
  await db.insert(notificationLogs).values({
    eventType: input.eventType,
    bookingId: input.bookingId ?? null,
    roomTypeId: input.roomTypeId ?? null,
    targetDate: input.targetDate ?? null,
    payload: JSON.stringify(input.payload),
    messageText: input.messageText,
    status: input.status,
    errorMessage: input.errorMessage ?? null,
  });
}

export async function pushCounterNotification(input: {
  eventType: CounterEventType;
  title: string;
  messageText: string;
  bookingId?: number | null;
  roomTypeId?: number | null;
  targetDate?: string | null;
}) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
  const groupId = process.env.LINE_COUNTER_GROUP_ID?.trim();
  const payload = {
    to: groupId || '(unset)',
    messages: [
      { type: 'text', text: input.messageText },
      flexMessage(input.title, input.messageText),
    ],
  };

  if (!token || !groupId) {
    await writeLog({
      ...input,
      payload,
      status: 'simulated',
    });
    return { status: 'simulated' as const };
  }

  try {
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const errorText = await response.text();
      await writeLog({
        ...input,
        payload,
        status: 'failed',
        errorMessage: errorText.slice(0, 1000),
      });
      return { status: 'failed' as const };
    }
    await writeLog({
      ...input,
      payload,
      status: 'sent',
    });
    return { status: 'sent' as const };
  } catch (error) {
    await writeLog({
      ...input,
      payload,
      status: 'failed',
      errorMessage: error instanceof Error ? error.message : 'unknown error',
    });
    return { status: 'failed' as const };
  }
}

export async function listNotificationLogs(limit = 50) {
  const db = await getDB();
  const result = await db.select().from(notificationLogs).orderBy(sql`${notificationLogs.id} DESC`).limit(limit);
  return result;
}
