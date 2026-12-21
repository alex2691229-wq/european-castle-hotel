import { router, publicProcedure, adminProcedure as sharedAdminProcedure } from '../_core/trpc.js';
import { z } from 'zod';
import * as db from './db.js';
import { TRPCError } from '@trpc/server';
import bcrypt from 'bcryptjs';
import { sign } from '../_core/jwt.js';
import { COOKIE_NAME } from '../_shared/const.js';
import {
  clearLoginFailures,
  getClientIp,
  isLoginRateLimited,
  loginRateLimitKey,
  recordLoginFailure,
} from '../_core/rate-limit.js';
import { nanoid } from 'nanoid';
import { v2 as cloudinary } from 'cloudinary';
import { ensureQuotaHubSchema } from './hub/schema-ensure.js';
import { createDirectBooking, confirmDirectPayment, cancelCheckoutByOrder, refundPaidBooking, adminCancelBooking, getPublicConfirmation } from './hub/booking-service.js';
import { quoteStay, getAvailabilityMatrix, upsertAvailabilityCells, expireStalePendingBookings, QuotaError } from './hub/quota-engine.js';
import { loadOubaoDefaultRoomTypes } from './hub/seed-defaults.js';
import { getLinePayMode } from './hub/line-pay.js';
import { formatQuotaNotice, listNotificationLogs, pushCounterNotification } from './hub/line-notify.js';
import { addDays, taipeiToday, taipeiTomorrow } from './hub/dates.js';
import { getDB } from './db.js';
import { roomTypes } from '../../drizzle/schema.js';
import { sql } from 'drizzle-orm';

const adminProcedure = sharedAdminProcedure;

const bookingCreateSchema = z.object({
  roomTypeId: z.coerce.number().int().positive(),
  guestName: z.string().trim().min(1).max(100),
  guestEmail: z.union([z.string().trim().email(), z.literal('')]).optional(),
  guestPhone: z.string().trim().min(8).max(30),
  checkInDate: z.string().min(1),
  checkOutDate: z.string().min(1),
  numberOfGuests: z.coerce.number().int().min(1).max(20).optional(),
  quantity: z.coerce.number().int().min(1).max(6).optional(),
  arrivalTime: z.string().trim().max(32).optional(),
  bookingMode: z.enum(['overnight', 'rest']).optional(),
  restHours: z.coerce.number().int().min(1).max(12).optional(),
  totalPrice: z.union([z.string(), z.number()]).optional(),
  specialRequests: z.string().max(2000).optional(),
});

function hubError(error: unknown, fallback: string): never {
  if (error instanceof QuotaError) {
    throw new TRPCError({ code: 'CONFLICT', message: error.message });
  }
  if (error instanceof TRPCError) throw error;
  console.error('[Hub]', error instanceof Error ? error.message : 'unknown error');
  throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: fallback });
}

async function readyHub() {
  await ensureQuotaHubSchema();
}

const bookingIdSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  bookingId: z.coerce.number().int().positive().optional(),
  lastFiveDigits: z.string().optional(),
  transferId: z.union([z.string(), z.number()]).optional(),
}).refine(value => Boolean(value.id || value.bookingId), {
  message: '缺少訂單編號',
});

function resolveBookingId(input: { id?: number; bookingId?: number }): number {
  return (input.id ?? input.bookingId) as number;
}

const GUEST_CONTACT_MESSAGE =
  '線上系統目前無法完成此操作。請透過官方 LINE @526vqbky（https://lin.ee/70Cez8f）或電話 06-635-9577 與櫃檯聯繫。';

function getSessionCookieOptions(req: any) {
  const isSecure = req.headers['x-forwarded-proto'] === 'https' || req.secure;
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax' as const,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
}

export const appRouter = router({
  auth: router({
    me: publicProcedure
      .input(z.void().optional())
      .query(opts => opts.ctx.user),
    
    logout: publicProcedure
      .input(z.void().optional())
      .mutation(({ ctx }) => {
        const cookieString = `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
        ctx.res.setHeader('Set-Cookie', cookieString);
        return { success: true } as const;
      }),
    
    listAdmins: adminProcedure
      .input(z.void().optional())
      .query(async () => {
        console.log('[Auth] Fetching admin list...');
        try {
          return [];
        } catch (error) {
          console.error('[Auth] Error fetching admins:', error);
          return [];
        }
      }),
    
    createAdmin: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { id: 1, success: true };
      }),
    
    updateAdmin: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { id: 1, success: true };
      }),
    
    deleteAdmin: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),
    
    login: publicProcedure
      .input(z.object({
        username: z.string(),
        password: z.string(),
      }))
      .mutation(async ({ input, ctx }) => {
        const rateKey = loginRateLimitKey(getClientIp(ctx.req), input.username);
        if (isLoginRateLimited(rateKey)) {
          throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: '登入嘗試次數過多，請稍後再試' });
        }

        try {
          console.log('[Auth] Checking login attempt');
          
          const user = await db.getUserByUsername(input.username);
          
          if (!user) {
            recordLoginFailure(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }
          
          if (user.role !== 'admin') {
            recordLoginFailure(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }
          
          if (!user.passwordHash) {
            recordLoginFailure(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }
          
          const passwordMatch = await bcrypt.compare(input.password, user.passwordHash);
          
          if (!passwordMatch) {
            recordLoginFailure(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }

          clearLoginFailures(rateKey);
          
          const token = sign({
            id: user.id,
            username: user.username,
            name: user.name,
            role: user.role,
          });
          
          const forwarded = ctx.req.headers['x-forwarded-proto'];
          const proto = Array.isArray(forwarded) ? forwarded[0] : forwarded;
          const isSecure = proto === 'https' || ctx.req.secure === true;
          const cookieString = `${COOKIE_NAME}=${token}; Path=/; HttpOnly; ${isSecure ? 'Secure; ' : ''}SameSite=Strict; Max-Age=604800`;
          ctx.res.setHeader('Set-Cookie', cookieString);
          
          console.log('[Auth] Login successful');
          return {
            success: true,
            user: {
              id: user.id,
              username: user.username,
              name: user.name,
              role: user.role,
            },
          };
        } catch (error) {
          console.error('[Auth] Login error:', error);
          if (error instanceof TRPCError) {
            throw error;
          }
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '登入失敗' });
        }
      }),
  }),

  roomTypes: router({
    list: publicProcedure
      .input(z.void().optional())
      .query(async () => {
        return await db.getAllRoomTypes();
      }),
    
    getById: publicProcedure
      .input(z.object({
        id: z.number(),
      }))
      .query(async ({ input }) => {
        console.log('[RoomTypes] Fetching room by ID:', input.id);
        const room = await db.getRoomTypeById(input.id);
        if (!room) {
          console.log('[RoomTypes] Room not found:', input.id);
          throw new TRPCError({ code: 'NOT_FOUND', message: '房型不存在' });
        }
        console.log('[RoomTypes] Room found:', room.name);
        return room;
      }),

    create: adminProcedure
      .input(z.object({ name: z.string(), description: z.string().optional(), capacity: z.coerce.number().optional(), price: z.coerce.number().optional() }))
      .mutation(async ({ input }) => {
        console.log('[RoomTypes] Creating:', input?.name);
        try {
          const id = await db.createRoomType({
            name: input?.name || 'Room',
            description: input?.description || '',
            capacity: input?.capacity || 2,
            price: String(input?.price || 0),
          });
          return { id, success: true };
        } catch (error) {
          console.error('[RoomTypes] Create error:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Create failed' });
        }
      }),

    update: adminProcedure
      .input(z.object({ id: z.number(), name: z.string().optional(), description: z.string().optional(), capacity: z.coerce.number().optional(), price: z.coerce.number().optional() }))
      .mutation(async ({ input }) => {
        console.log('[RoomTypes] Updating:', input?.id);
        try {
          await db.updateRoomType(input?.id, {
            name: input?.name,
            description: input?.description,
            capacity: input?.capacity,
            price: input?.price ? String(input.price) : undefined,
          });
          return { success: true };
        } catch (error) {
          console.error('[RoomTypes] Update error:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Update failed' });
        }
      }),

    delete: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        console.log('[RoomTypes] Deleting ID:', input.id);
        await db.deleteRoomType(input.id);
        return { success: true };
      }),
  }),

  news: router({
    list: publicProcedure
      .input(z.void().optional())
      .query(async () => {
        console.log('[News] Fetching all news');
        try {
          return await db.getAllNews();
        } catch (error) {
          console.error('[News] Error fetching news:', error);
          return [];
        }
      }),

    getById: publicProcedure
      .input(z.object({
        id: z.number(),
      }))
      .query(async ({ input }) => {
        console.log('[News] Fetching news by ID:', input.id);
        return {
          id: input.id,
          title: '新聞標題',
          content: '新聞內容',
          type: 'announcement' as const,
          publishDate: new Date(),
        };
      }),

    create: adminProcedure
      .input(z.object({
        title: z.string(),
        content: z.string(),
        type: z.string(),
        image: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        console.log('[News] Creating news:', input.title);
        try {
          const newsId = await db.createNews({
            title: input.title,
            content: input.content,
            type: input.type as any,
            coverImage: input.image,
          });
          console.log('[News] News created with ID:', newsId);
          return {
            id: newsId,
            ...input,
            createdAt: new Date(),
          };
        } catch (error) {
          console.error('[News] Error creating news:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Create failed' });
        }
      }),

    update: adminProcedure
      .input(z.object({
        id: z.number(),
        title: z.string(),
        content: z.string(),
        type: z.string(),
        image: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        console.log('[News] Updating news:', input.id);
        try {
          await db.updateNews(input.id, {
            title: input.title,
            content: input.content,
            type: input.type as any,
            coverImage: input.image,
          });
          console.log('[News] News updated successfully');
          return {
            ...input,
            updatedAt: new Date(),
          };
        } catch (error) {
          console.error('[News] Error updating news:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Update failed' });
        }
      }),

    delete: adminProcedure
      .input(z.object({
        id: z.number(),
      }))
      .mutation(async ({ input }) => {
        console.log('[News] Deleting news:', input.id);
        try {
          await db.deleteNews(input.id);
          console.log('[News] News deleted successfully');
          return { success: true, id: input.id };
        } catch (error) {
          console.error('[News] Error deleting news:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Delete failed' });
        }
      }),
  }),

  facilities: router({
    list: publicProcedure
      .input(z.void().optional())
      .query(async () => {
        return await db.getAllFacilities();
      }),
  }),

  featuredServices: router({
    list: publicProcedure
      .input(z.void().optional())
      .query(async () => {
        return [];
      }),

    create: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),

    update: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),

    delete: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),
  }),

  homeConfig: router({
    get: publicProcedure
      .input(z.void().optional())
      .query(async () => {
        console.log('[HomeConfig] Fetching from DB');
        try {
          const config = await db.getHomeConfig();
          if (config) {
            console.log('[HomeConfig] Found in DB');
            return config;
          }
          console.log('[HomeConfig] Not in DB, returning defaults');
          return {
            title: 'Default',
            carouselImages: JSON.stringify([]),
            deluxeRoomImage: '',
            vipGarageImage: '',
            facilitiesImage: '',
          };
        } catch (error) {
          console.error('[HomeConfig] Error:', error);
          return { title: 'Default', carouselImages: JSON.stringify([]) };
        }
      }),

    update: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),
  }),

  bookings: router({
    list: adminProcedure
      .input(z.void().optional())
      .query(async () => {
        console.log('[Bookings] Fetching bookings...');
        try {
          await readyHub();
          await expireStalePendingBookings();
          const bookingsList = await db.getAllBookings();
          console.log('[Bookings] Retrieved', bookingsList.length, 'bookings');
          return bookingsList;
        } catch (error) {
          console.error('[Bookings] Error fetching bookings:', error);
          return [];
        }
      }),

    create: publicProcedure
      .input(bookingCreateSchema)
      .mutation(async ({ input, ctx }) => {
        try {
          await readyHub();
          return await createDirectBooking({
            roomTypeId: input.roomTypeId,
            guestName: input.guestName,
            guestEmail: input.guestEmail || undefined,
            guestPhone: input.guestPhone,
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
            numberOfGuests: input.numberOfGuests,
            quantity: input.quantity,
            arrivalTime: input.arrivalTime,
            specialRequests: input.specialRequests,
            bookingMode: input.bookingMode || 'overnight',
            restHours: input.restHours,
            req: ctx.req,
          });
        } catch (error) {
          hubError(error, '訂房資料寫入失敗，訂單尚未成立。請稍後再試，或透過官方 LINE / 電話與櫃檯聯繫。');
        }
      }),

    quote: publicProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        checkInDate: z.string().min(1),
        checkOutDate: z.string().min(1),
        quantity: z.coerce.number().int().min(1).max(6).optional(),
      }))
      .query(async ({ input }) => {
        try {
          await readyHub();
          return await quoteStay(input.roomTypeId, input.checkInDate, input.checkOutDate, input.quantity || 1);
        } catch (error) {
          hubError(error, '無法計算房價與剩餘配額');
        }
      }),

    paymentMode: publicProcedure
      .input(z.void().optional())
      .query(() => ({
        mode: getLinePayMode(),
        mock: getLinePayMode() === 'mock',
      })),

    confirmLinePay: publicProcedure
      .input(z.object({
        orderId: z.string().optional(),
        transactionId: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await confirmDirectPayment(input);
        } catch (error) {
          hubError(error, '付款確認失敗');
        }
      }),

    cancelCheckout: publicProcedure
      .input(z.object({ orderId: z.string().min(1) }))
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await cancelCheckoutByOrder(input.orderId);
        } catch (error) {
          hubError(error, '取消付款失敗');
        }
      }),

    getConfirmation: publicProcedure
      .input(z.object({
        orderId: z.string().optional(),
        transactionId: z.string().optional(),
      }))
      .query(async ({ input }) => {
        await readyHub();
        return await getPublicConfirmation(input.orderId, input.transactionId);
      }),

    refund: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await refundPaidBooking(resolveBookingId(input));
        } catch (error) {
          hubError(error, '退款並釋放配額失敗');
        }
      }),

    getById: adminProcedure
      .input(z.object({ id: z.coerce.number().int().positive() }))
      .query(async ({ input }) => {
        console.log('[Bookings] Admin fetching booking by ID:', input.id);
        try {
          const booking = await db.getBookingById(input.id);
          if (!booking) {
            throw new TRPCError({ code: 'NOT_FOUND', message: '找不到此訂單' });
          }
          return booking;
        } catch (error) {
          if (error instanceof TRPCError) throw error;
          console.error('[Bookings] Error getting booking:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '查詢訂單失敗' });
        }
      }),

    getByPhone: adminProcedure
      .input(z.object({ phone: z.string().trim().min(8).max(30) }))
      .query(async ({ input }) => {
        console.log('[Bookings] Admin fetching bookings by phone');
        try {
          const bookings = await db.getBookingsByPhone(input.phone);
          return bookings || [];
        } catch (error) {
          console.error('[Bookings] Error getting bookings by phone:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '查詢訂單失敗' });
        }
      }),

    confirmBooking: publicProcedure
      .input(z.any())
      .mutation(async () => {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: GUEST_CONTACT_MESSAGE });
      }),

    deleteBooking: adminProcedure
      .input(z.any())
      .mutation(async ({ input }) => {
        console.log('[Bookings] Deleting booking:', input?.id);
        try {
          await db.deleteBooking(input?.id);
          console.log('[Bookings] Booking deleted successfully');
          return { success: true, id: input?.id };
        } catch (error) {
          console.error('[Bookings] Error deleting booking:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '刪除預訂失敗' });
        }
      }),

    markCheckedIn: adminProcedure
      .input(z.any())
      .mutation(async ({ input }) => {
        console.log('[Bookings] Marking checked in:', input?.id);
        try {
          await db.updateBooking(input?.id, { status: 'completed' });
          console.log('[Bookings] Booking marked as checked in');
          return { success: true, id: input?.id };
        } catch (error) {
          console.error('[Bookings] Error marking checked in:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '更新預訂狀態失敗' });
        }
      }),

    updateStatus: adminProcedure
      .input(z.any())
      .mutation(async ({ input }) => {
        console.log('[Bookings] Updating status:', input?.status);
        try {
          await db.updateBooking(input?.id, { status: input?.status });
          console.log('[Bookings] Status updated successfully');
          return { success: true };
        } catch (error) {
          console.error('[Bookings] Error updating status:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '更新預訂狀態失敗' });
        }
      }),

    cancel: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        const bookingId = resolveBookingId(input);
        try {
          await readyHub();
          return await adminCancelBooking(bookingId);
        } catch (error) {
          hubError(error, '取消預訂失敗');
        }
      }),

    selectPaymentMethod: publicProcedure
      .input(z.any())
      .mutation(async () => {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: GUEST_CONTACT_MESSAGE });
      }),

    confirmBankTransfer: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        const bookingId = resolveBookingId(input);
        console.log('[Bookings] Admin confirming bank transfer for booking:', bookingId);
        try {
          await db.updateBooking(bookingId, { status: 'paid' });
          console.log('[Bookings] Bank transfer confirmed');
          return { success: true };
        } catch (error) {
          console.error('[Bookings] Error confirming transfer:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '確認轉賬失敗' });
        }
      }),

    sendEmail: publicProcedure
      .input(z.any())
      .mutation(async () => {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: '系統目前無法寄送確認信。請透過官方 LINE 或電話與櫃檯聯繫。' });
      }),

    reconciliationReport: adminProcedure
      .input(z.any())
      .query(async () => {
        return [];
      }),
  }),

  roomAvailability: router({
    checkAvailability: publicProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive().optional(),
        checkInDate: z.string().optional(),
        checkOutDate: z.string().optional(),
        quantity: z.coerce.number().int().min(1).max(6).optional(),
      }).optional())
      .query(async ({ input }) => {
        if (!input?.roomTypeId || !input.checkInDate || !input.checkOutDate) {
          return { available: false, remaining: 0, bookable: false };
        }
        try {
          await readyHub();
          const quote = await quoteStay(input.roomTypeId, input.checkInDate, input.checkOutDate, input.quantity || 1);
          return {
            available: quote.bookable,
            guaranteed: quote.bookable,
            remaining: quote.remaining,
            bookable: quote.bookable,
            total: quote.total,
            nightly: quote.nightly,
            message: quote.bookable ? `剩餘 ${quote.remaining} 間` : '所選日期線上配額不足或已關房',
          };
        } catch (error) {
          console.error('[Availability] check failed:', error instanceof Error ? error.message : 'unknown error');
          return {
            available: false,
            guaranteed: false,
            remaining: 0,
            bookable: false,
            message: '目前無法確認線上配額，請稍後再試或與櫃檯聯繫。',
          };
        }
      }),

    quoteStay: publicProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        checkInDate: z.string(),
        checkOutDate: z.string(),
        quantity: z.coerce.number().int().min(1).max(6).optional(),
      }))
      .query(async ({ input }) => {
        await readyHub();
        return quoteStay(input.roomTypeId, input.checkInDate, input.checkOutDate, input.quantity || 1);
      }),

    getUnavailableDates: publicProcedure
      .input(z.object({ roomTypeId: z.coerce.number().int().positive() }))
      .query(async ({ input }) => {
        await readyHub();
        await expireStalePendingBookings();
        const start = taipeiToday();
        const end = addDays(start, 90);
        const matrix = await getAvailabilityMatrix(start, end);
        const room = matrix.find(item => item.roomTypeId === input.roomTypeId);
        return (room?.dates || [])
          .filter(cell => !cell.isAvailable || cell.remaining <= 0)
          .map(cell => cell.date);
      }),

    getByRoomAndDateRange: publicProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        startDate: z.union([z.date(), z.string()]),
        endDate: z.union([z.date(), z.string()]),
      }))
      .query(async ({ input }) => {
        await readyHub();
        const start = typeof input.startDate === 'string' ? input.startDate.slice(0, 10) : input.startDate.toISOString().slice(0, 10);
        const end = typeof input.endDate === 'string' ? input.endDate.slice(0, 10) : input.endDate.toISOString().slice(0, 10);
        const matrix = await getAvailabilityMatrix(start, end);
        return matrix.find(item => item.roomTypeId === input.roomTypeId)?.dates || [];
      }),

    getCalendar: adminProcedure
      .input(z.object({
        startDate: z.string(),
        days: z.coerce.number().int().min(7).max(42).optional(),
      }))
      .query(async ({ input }) => {
        await readyHub();
        const days = input.days || 7;
        const endDate = addDays(input.startDate, days - 1);
        return {
          startDate: input.startDate,
          endDate,
          rooms: await getAvailabilityMatrix(input.startDate, endDate),
        };
      }),

    getQuickClose: adminProcedure
      .input(z.void().optional())
      .query(async () => {
        await readyHub();
        const today = taipeiToday();
        const tomorrow = taipeiTomorrow();
        const matrix = await getAvailabilityMatrix(today, tomorrow);
        const dbConn = await getDB();
        const rooms = await dbConn.select().from(roomTypes);
        return {
          today,
          tomorrow,
          rooms: rooms.map(room => {
            const row = matrix.find(item => item.roomTypeId === room.id);
            const todayCell = row?.dates.find(cell => cell.date === today);
            const tomorrowCell = row?.dates.find(cell => cell.date === tomorrow);
            return {
              roomTypeId: room.id,
              roomName: room.name,
              today: {
                remaining: todayCell?.remaining ?? room.maxSalesQuantity,
                maxSalesQuantity: todayCell?.maxSalesQuantity ?? room.maxSalesQuantity,
                isAvailable: todayCell?.isAvailable ?? true,
              },
              tomorrow: {
                remaining: tomorrowCell?.remaining ?? room.maxSalesQuantity,
                maxSalesQuantity: tomorrowCell?.maxSalesQuantity ?? room.maxSalesQuantity,
                isAvailable: tomorrowCell?.isAvailable ?? true,
              },
            };
          }),
        };
      }),

    batchUpdate: adminProcedure
      .input(z.object({
        roomTypeIds: z.array(z.coerce.number().int().positive()).min(1),
        dates: z.array(z.string()).min(1),
        maxSalesQuantity: z.coerce.number().int().min(0).max(50).optional(),
        weekdayPrice: z.coerce.number().min(0).optional(),
        weekendPrice: z.coerce.number().min(0).optional(),
        isHolidayOverride: z.boolean().nullable().optional(),
        isAvailable: z.boolean().optional(),
        reason: z.string().max(200).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        await readyHub();
        await upsertAvailabilityCells({
          ...input,
          updatedBy: ctx.user?.username || 'admin',
        });
        return { success: true };
      }),

    setAvailability: adminProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        dates: z.array(z.union([z.date(), z.string()])),
        isAvailable: z.boolean(),
        reason: z.string().optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        await readyHub();
        await upsertAvailabilityCells({
          roomTypeIds: [input.roomTypeId],
          dates: input.dates.map(value => typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10)),
          isAvailable: input.isAvailable,
          reason: input.reason,
          updatedBy: ctx.user?.username || 'admin',
        });
        return { success: true };
      }),

    updateDynamicPrice: adminProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        date: z.union([z.date(), z.string()]),
        weekdayPrice: z.coerce.number().positive().optional(),
        weekendPrice: z.coerce.number().positive().optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        await readyHub();
        const date = typeof input.date === 'string' ? input.date.slice(0, 10) : input.date.toISOString().slice(0, 10);
        await upsertAvailabilityCells({
          roomTypeIds: [input.roomTypeId],
          dates: [date],
          weekdayPrice: input.weekdayPrice,
          weekendPrice: input.weekendPrice,
          updatedBy: ctx.user?.username || 'admin',
        });
        return { success: true };
      }),

    updateMaxSalesQuantity: adminProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        date: z.union([z.date(), z.string()]),
        maxSalesQuantity: z.coerce.number().int().min(0).max(50),
      }))
      .mutation(async ({ input, ctx }) => {
        await readyHub();
        const date = typeof input.date === 'string' ? input.date.slice(0, 10) : input.date.toISOString().slice(0, 10);
        await upsertAvailabilityCells({
          roomTypeIds: [input.roomTypeId],
          dates: [date],
          maxSalesQuantity: input.maxSalesQuantity,
          updatedBy: ctx.user?.username || 'admin',
        });
        return { success: true };
      }),

    quickToggle: adminProcedure
      .input(z.object({
        roomTypeId: z.coerce.number().int().positive(),
        date: z.string(),
        close: z.boolean(),
      }))
      .mutation(async ({ input, ctx }) => {
        await readyHub();
        const dbConn = await getDB();
        const rooms = await dbConn.select().from(roomTypes).where(sql`${roomTypes.id} = ${input.roomTypeId}`);
        const room = rooms[0];
        if (!room) throw new TRPCError({ code: 'NOT_FOUND', message: '房型不存在' });
        await upsertAvailabilityCells({
          roomTypeIds: [input.roomTypeId],
          dates: [input.date],
          isAvailable: !input.close,
          reason: input.close ? '現場滿房' : '恢復開房',
          updatedBy: ctx.user?.username || 'counter',
        });
        await pushCounterNotification({
          eventType: input.close ? 'quick_close' : 'quick_reopen',
          title: '櫃檯開關房',
          roomTypeId: input.roomTypeId,
          targetDate: input.date,
          messageText: formatQuotaNotice('櫃檯開關房', room.name, input.date, input.close ? '現場滿房' : '恢復開房'),
        });
        return { success: true };
      }),

    closeAllToday: adminProcedure
      .input(z.object({ confirm: z.literal(true) }))
      .mutation(async ({ ctx }) => {
        await readyHub();
        const today = taipeiToday();
        const dbConn = await getDB();
        const rooms = await dbConn.select().from(roomTypes);
        await upsertAvailabilityCells({
          roomTypeIds: rooms.map(room => room.id),
          dates: [today],
          isAvailable: false,
          reason: '現場滿房',
          updatedBy: ctx.user?.username || 'counter',
        });
        await pushCounterNotification({
          eventType: 'close_all_today',
          title: '櫃檯開關房',
          targetDate: today,
          messageText: formatQuotaNotice('櫃檯開關房', '全館', today, '全館今日一鍵滿房'),
        });
        return { success: true, date: today };
      }),
  }),

  roomDefaults: router({
    loadOubaoDefaults: adminProcedure
      .input(z.void().optional())
      .mutation(async () => {
        await readyHub();
        return loadOubaoDefaultRoomTypes();
      }),
  }),

  notifications: router({
    list: adminProcedure
      .input(z.object({ limit: z.coerce.number().int().min(1).max(200).optional() }).optional())
      .query(async ({ input }) => {
        await readyHub();
        return listNotificationLogs(input?.limit || 50);
      }),
  }),

  chat: router({
    ask: publicProcedure
      .input(z.object({
        message: z.string().optional(),
        history: z.any().optional(),
      }).optional())
      .mutation(async () => {
        return {
          response: '目前線上客服尚未串接即時回覆。請透過官方 LINE @526vqbky（https://lin.ee/70Cez8f）或電話 06-635-9577 與櫃檯聯繫，我們會盡快協助您確認房況與訂房。',
          reply: '目前線上客服尚未串接即時回覆。請透過官方 LINE @526vqbky（https://lin.ee/70Cez8f）或電話 06-635-9577 與櫃檯聯繫，我們會盡快協助您確認房況與訂房。',
        };
      }),
  }),

  ai: router({
    chat: publicProcedure
      .input(z.any())
      .mutation(async () => {
        return {
          response: '目前線上客服尚未串接即時回覆。請透過官方 LINE @526vqbky（https://lin.ee/70Cez8f）或電話 06-635-9577 與櫃檯聯繫。',
          reply: '目前線上客服尚未串接即時回覆。請透過官方 LINE @526vqbky（https://lin.ee/70Cez8f）或電話 06-635-9577 與櫃檯聯繫。',
        };
      }),
  }),

  contact: router({
    send: publicProcedure
      .input(z.object({
        name: z.string().optional(),
        email: z.string().optional(),
        phone: z.string().optional(),
        subject: z.string().optional(),
        message: z.string().optional(),
      }).optional())
      .mutation(async () => {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: '線上留言目前無法送達櫃檯。請改用官方 LINE @526vqbky 或電話 06-635-9577 聯繫我們。',
        });
      }),
  }),

  upload: router({
    image: adminProcedure
      .input(z.object({
        filename: z.string(),
        data: z.string(),
      }))
      .mutation(async ({ input }) => {
        if (!input.data.startsWith('data:image/')) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '無效的圖片格式' });
        }

        const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
        const apiKey = process.env.CLOUDINARY_API_KEY;
        const apiSecret = process.env.CLOUDINARY_API_SECRET;
        if (!cloudName || !apiKey || !apiSecret) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '圖片上傳服務尚未設定完成' });
        }

        cloudinary.config({
          cloud_name: cloudName,
          api_key: apiKey,
          api_secret: apiSecret,
        });

        try {
          const uploadResult = await cloudinary.uploader.upload(input.data, {
            folder: 'european-castle-hotel/rooms',
            resource_type: 'image',
            public_id: `img_${Date.now()}_${nanoid(10)}`,
            overwrite: false,
            unique_filename: true,
          });

          return {
            success: true,
            url: uploadResult.secure_url,
            filename: input.filename,
          };
        } catch (error) {
          console.error('[Upload] tRPC upload failed:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '圖片上傳失敗' });
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;
