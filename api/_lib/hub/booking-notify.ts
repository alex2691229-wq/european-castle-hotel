import nodemailer from 'nodemailer';
import { sql } from 'drizzle-orm';
import { getDB } from '../db.js';
import { notificationLogs } from '../../../drizzle/schema.js';
import { dateFromDb, nightCount } from './dates.js';

export type NotifyChannel = 'line' | 'email';
export type NotifyStatus = 'sent' | 'skipped_missing_env' | 'failed' | 'simulated';

export type BookingNotifyPayload = {
  bookingId: number;
  confirmationCode: string;
  guestName: string;
  guestPhone: string;
  guestEmail?: string | null;
  roomName: string;
  roomTypeId: number;
  checkInDate: Date | string;
  checkOutDate: Date | string;
  quantity?: number | null;
  totalPrice: string | number;
  specialRequests?: string | null;
  arrivalTime?: string | null;
  statusLabel: string;
};

function money(value: string | number): string {
  return `NT$ ${Math.round(Number(value)).toLocaleString('zh-TW')}`;
}

export function formatGuestBookingNotice(booking: BookingNotifyPayload): string {
  const checkIn = dateFromDb(booking.checkInDate);
  const checkOut = dateFromDb(booking.checkOutDate);
  const nights = nightCount(checkIn, checkOut);
  return [
    `【歐堡訂房通知】${booking.statusLabel}`,
    `訂單編號：${booking.confirmationCode}`,
    `住客：${booking.guestName}`,
    `電話：${booking.guestPhone}`,
    `房型：${booking.roomName} × ${booking.quantity || 1} 間`,
    `入住／退房：${checkIn} → ${checkOut}（${nights} 晚）`,
    `預計到店：${booking.arrivalTime || '未填'}`,
    `金額：${money(booking.totalPrice)}`,
    `備註：${booking.specialRequests?.trim() || '無'}`,
  ].join('\n');
}

export function getNotifyEmail(): string {
  return (process.env.BOOKING_NOTIFY_EMAIL || 'castle6359577@gmail.com').trim();
}

export function getNotifyConfigStatus() {
  const lineToken = Boolean(process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim());
  const lineTarget = Boolean(
    process.env.LINE_NOTIFY_TARGET_ID?.trim() || process.env.LINE_COUNTER_GROUP_ID?.trim(),
  );
  const smtp = Boolean(
    process.env.SMTP_HOST?.trim()
    && process.env.SMTP_USER?.trim()
    && process.env.SMTP_PASS?.trim(),
  );
  const resend = Boolean(process.env.RESEND_API_KEY?.trim());
  return {
    LINE_CHANNEL_ACCESS_TOKEN: lineToken,
    LINE_NOTIFY_TARGET_ID: Boolean(process.env.LINE_NOTIFY_TARGET_ID?.trim()),
    LINE_COUNTER_GROUP_ID: Boolean(process.env.LINE_COUNTER_GROUP_ID?.trim()),
    lineReady: lineToken && lineTarget,
    SMTP_HOST: Boolean(process.env.SMTP_HOST?.trim()),
    SMTP_PORT: Boolean(process.env.SMTP_PORT?.trim()),
    SMTP_USER: Boolean(process.env.SMTP_USER?.trim()),
    SMTP_PASS: Boolean(process.env.SMTP_PASS?.trim()),
    SMTP_FROM: Boolean(process.env.SMTP_FROM?.trim()),
    RESEND_API_KEY: resend,
    RESEND_FROM: Boolean(process.env.RESEND_FROM?.trim()),
    BOOKING_NOTIFY_EMAIL: getNotifyEmail(),
    emailReady: smtp || resend,
    BLOB_READ_WRITE_TOKEN: Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim()),
    LINE_PAY_CHANNEL_ID: Boolean(process.env.LINE_PAY_CHANNEL_ID?.trim()),
    LINE_PAY_CHANNEL_SECRET: Boolean(process.env.LINE_PAY_CHANNEL_SECRET?.trim()),
    APP_BASE_URL: (process.env.APP_BASE_URL || process.env.PUBLIC_SITE_URL || 'https://european-castle-hotel.vercel.app').trim(),
  };
}

async function writeNotifyLog(input: {
  eventType: string;
  bookingId?: number | null;
  roomTypeId?: number | null;
  payload: unknown;
  messageText: string;
  status: NotifyStatus;
  errorMessage?: string | null;
}) {
  try {
    const db = await getDB();
    await db.insert(notificationLogs).values({
      eventType: input.eventType,
      bookingId: input.bookingId ?? null,
      roomTypeId: input.roomTypeId ?? null,
      payload: JSON.stringify(input.payload),
      messageText: input.messageText,
      status: input.status,
      errorMessage: input.errorMessage ?? null,
    });
  } catch (error) {
    console.error('[Notify] Failed to write notification log:', error instanceof Error ? error.message : 'unknown error');
  }
}

async function pushLine(messageText: string): Promise<{ status: NotifyStatus; errorMessage?: string }> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
  const target = process.env.LINE_NOTIFY_TARGET_ID?.trim() || process.env.LINE_COUNTER_GROUP_ID?.trim();
  if (!token || !target) {
    return { status: 'skipped_missing_env', errorMessage: '缺少 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_NOTIFY_TARGET_ID' };
  }
  try {
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        to: target,
        messages: [{ type: 'text', text: messageText }],
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      return { status: 'failed', errorMessage: errorText.slice(0, 1000) };
    }
    return { status: 'sent' };
  } catch (error) {
    return { status: 'failed', errorMessage: error instanceof Error ? error.message : 'unknown error' };
  }
}

async function sendNotifyEmail(subject: string, text: string): Promise<{ status: NotifyStatus; errorMessage?: string }> {
  const to = getNotifyEmail();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const from = process.env.RESEND_FROM?.trim() || process.env.SMTP_FROM?.trim() || '歐堡訂房通知 <noreply@european-castle-hotel.vercel.app>';
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!response.ok) {
        const errorText = await response.text();
        return { status: 'failed', errorMessage: errorText.slice(0, 1000) };
      }
      return { status: 'sent' };
    } catch (error) {
      return { status: 'failed', errorMessage: error instanceof Error ? error.message : 'unknown error' };
    }
  }

  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) {
    return { status: 'skipped_missing_env', errorMessage: '缺少 SMTP 或 RESEND_API_KEY' };
  }

  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM?.trim() || user,
      to,
      subject,
      text,
    });
    return { status: 'sent' };
  } catch (error) {
    return { status: 'failed', errorMessage: error instanceof Error ? error.message : 'unknown error' };
  }
}

export async function dispatchBookingNotifications(booking: BookingNotifyPayload) {
  const messageText = formatGuestBookingNotice(booking);
  const subject = `【歐堡訂房】${booking.statusLabel} ${booking.confirmationCode}`;

  const line = await pushLine(messageText);
  await writeNotifyLog({
    eventType: `line_${booking.statusLabel}`,
    bookingId: booking.bookingId,
    roomTypeId: booking.roomTypeId,
    payload: { channel: 'line', ...line },
    messageText,
    status: line.status,
    errorMessage: line.errorMessage,
  });

  const email = await sendNotifyEmail(subject, messageText);
  await writeNotifyLog({
    eventType: `email_${booking.statusLabel}`,
    bookingId: booking.bookingId,
    roomTypeId: booking.roomTypeId,
    payload: { channel: 'email', to: getNotifyEmail(), ...email },
    messageText,
    status: email.status,
    errorMessage: email.errorMessage,
  });

  return { line, email, messageText };
}

export async function sendTestLinePush() {
  const messageText = `【歐堡測試】LINE 通知測試 ${new Date().toISOString()}`;
  const result = await pushLine(messageText);
  await writeNotifyLog({
    eventType: 'line_test',
    payload: result,
    messageText,
    status: result.status,
    errorMessage: result.errorMessage,
  });
  return result;
}

export async function sendTestEmail() {
  const messageText = `【歐堡測試】Email 通知測試 ${new Date().toISOString()}`;
  const result = await sendNotifyEmail('【歐堡測試】Email 通知', messageText);
  await writeNotifyLog({
    eventType: 'email_test',
    payload: { to: getNotifyEmail(), ...result },
    messageText,
    status: result.status,
    errorMessage: result.errorMessage,
  });
  return result;
}

export async function listNotifyLogs(limit = 50) {
  const db = await getDB();
  return db.select().from(notificationLogs).orderBy(sql`${notificationLogs.id} DESC`).limit(limit);
}
