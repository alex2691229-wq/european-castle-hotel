import { router, publicProcedure, adminProcedure as sharedAdminProcedure } from '../_core/trpc.js';
import { z } from 'zod';
import * as db from './db.js';
import { TRPCError } from '@trpc/server';
import bcrypt from 'bcryptjs';
import { sign } from '../_core/jwt.js';
import { COOKIE_NAME } from '../_shared/const.js';
import {
  getClientIp,
  loginRateLimitKey,
} from '../_core/rate-limit.js';
import {
  assertBookingRateLimit,
  clearLoginFailuresDb,
  isLoginRateLimitedDb,
  recordLoginFailureDb,
} from './hub/rate-limit-db.js';
import { nanoid } from 'nanoid';
import { ensureQuotaHubSchema } from './hub/schema-ensure.js';
import { createDirectBooking, confirmDirectPayment, cancelCheckoutByOrder, refundPaidBooking, adminCancelBooking, getPublicConfirmation, adminConfirmBooking, adminMarkPaid, adminDeleteBooking, adminUpdateBookingStatus, adminCheckInBooking, adminCompleteCheckout } from './hub/booking-service.js';
import { quoteStay, getAvailabilityMatrix, upsertAvailabilityCells, expireStalePendingBookings, QuotaError } from './hub/quota-engine.js';
import { loadOubaoDefaultRoomTypes } from './hub/seed-defaults.js';
import { getCheckoutMode } from './hub/runtime.js';
import { formatQuotaNotice, listNotificationLogs, pushCounterNotification } from './hub/line-notify.js';
import { dispatchBookingNotifications, getNotifyConfigStatus, sendTestEmail, sendTestLinePush } from './hub/booking-notify.js';
import { parseAndValidateImageList, isLegacyPlaceholderUrl } from './hub/image-validate.js';
import { addDays, dateFromDb, taipeiToday, taipeiTomorrow } from './hub/dates.js';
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
        if (await isLoginRateLimitedDb(rateKey)) {
          throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: '登入嘗試次數過多，請稍後再試' });
        }

        try {
          console.log('[Auth] Checking login attempt');
          
          const user = await db.getUserByUsername(input.username);
          
          if (!user) {
            await recordLoginFailureDb(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }
          
          if (user.role !== 'admin') {
            await recordLoginFailureDb(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }
          
          if (!user.passwordHash) {
            await recordLoginFailureDb(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }
          
          const passwordMatch = await bcrypt.compare(input.password, user.passwordHash);
          
          if (!passwordMatch) {
            await recordLoginFailureDb(rateKey);
            throw new TRPCError({ code: 'UNAUTHORIZED', message: '用戶名或密碼錯誤' });
          }

          await clearLoginFailuresDb(rateKey);
          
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
          if (error instanceof TRPCError) {
            throw error;
          }
          console.error('[Auth] Login error:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '登入失敗' });
        }
      }),

    changePassword: adminProcedure
      .input(z.object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(10).max(128),
      }))
      .mutation(async ({ input, ctx }) => {
        const userId = ctx.user?.id;
        if (!userId) {
          throw new TRPCError({ code: 'UNAUTHORIZED', message: '請先登入' });
        }
        const user = await db.getUserById(userId);
        if (!user?.passwordHash) {
          throw new TRPCError({ code: 'UNAUTHORIZED', message: '找不到管理員帳號' });
        }
        const matches = await bcrypt.compare(input.currentPassword, user.passwordHash);
        if (!matches) {
          throw new TRPCError({ code: 'UNAUTHORIZED', message: '目前密碼不正確' });
        }
        const passwordHash = await bcrypt.hash(input.newPassword, 12);
        await db.updateUserPassword(userId, passwordHash);
        return { success: true };
      }),
  }),

  roomTypes: router({
    list: publicProcedure
      .input(z.void().optional())
      .query(async () => {
        await readyHub();
        const rooms = await db.getAllRoomTypes();
        return rooms
          .filter(room => room.isAvailable !== false && room.isActive !== false)
          .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || a.id - b.id);
      }),

    listAdmin: adminProcedure
      .input(z.void().optional())
      .query(async () => {
        await readyHub();
        const rooms = await db.getAllRoomTypes();
        return rooms.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || a.id - b.id);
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
      .input(z.object({
        name: z.string().trim().min(1, '請輸入房型名稱'),
        description: z.string().optional(),
        capacity: z.coerce.number().int().min(1).optional(),
        price: z.coerce.number().positive('請輸入有效平日價格'),
        weekendPrice: z.union([z.string(), z.number()]).optional(),
        amenities: z.union([z.string(), z.array(z.string())]).optional(),
        maxSalesQuantity: z.coerce.number().int().min(0).max(50).optional(),
        images: z.union([z.string(), z.array(z.string())]).optional(),
        isAvailable: z.boolean().optional(),
        isActive: z.boolean().optional(),
        displayOrder: z.coerce.number().int().optional(),
      }))
      .mutation(async ({ input }) => {
        console.log('[RoomTypes] Creating:', input?.name);
        try {
          await readyHub();
          const images = input.images !== undefined ? parseAndValidateImageList(input.images) : JSON.stringify([]);
          const amenities = Array.isArray(input.amenities) ? JSON.stringify(input.amenities) : (input.amenities || '');
          if (!input.price || input.price <= 0) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: '請輸入有效平日價格' });
          }
          const id = await db.createRoomType({
            name: input.name,
            description: input?.description || '',
            capacity: input?.capacity || 2,
            price: String(input.price),
            weekendPrice: input.weekendPrice !== undefined ? String(input.weekendPrice) : null,
            amenities,
            maxSalesQuantity: input.maxSalesQuantity ?? 10,
            images,
            isAvailable: input.isAvailable ?? true,
            isActive: input.isActive ?? true,
            displayOrder: input.displayOrder ?? 0,
          });
          const saved = await db.getRoomTypeById(Number(id));
          return { id, success: true, room: saved };
        } catch (error) {
          console.error('[RoomTypes] Create error:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: error instanceof Error ? error.message : 'Create failed' });
        }
      }),

    update: adminProcedure
      .input(z.object({
        id: z.number(),
        name: z.string().optional(),
        description: z.string().optional(),
        capacity: z.coerce.number().optional(),
        price: z.union([z.string(), z.number()]).optional(),
        weekendPrice: z.union([z.string(), z.number()]).optional(),
        amenities: z.union([z.string(), z.array(z.string())]).optional(),
        maxSalesQuantity: z.coerce.number().int().min(0).max(50).optional(),
        images: z.union([z.string(), z.array(z.string())]).optional(),
        isAvailable: z.boolean().optional(),
        isActive: z.boolean().optional(),
        displayOrder: z.coerce.number().int().optional(),
      }))
      .mutation(async ({ input }) => {
        console.log('[RoomTypes] Updating:', input?.id);
        try {
          await readyHub();
          const patch: Record<string, unknown> = {};
          if (input.name !== undefined) patch.name = input.name;
          if (input.description !== undefined) patch.description = input.description;
          if (input.capacity !== undefined) patch.capacity = input.capacity;
          if (input.price !== undefined) patch.price = String(input.price);
          if (input.weekendPrice !== undefined) patch.weekendPrice = String(input.weekendPrice);
          if (input.amenities !== undefined) {
            patch.amenities = Array.isArray(input.amenities) ? JSON.stringify(input.amenities) : input.amenities;
          }
          if (input.maxSalesQuantity !== undefined) patch.maxSalesQuantity = input.maxSalesQuantity;
          if (input.images !== undefined) patch.images = parseAndValidateImageList(input.images);
          if (input.isAvailable !== undefined) patch.isAvailable = input.isAvailable;
          if (input.isActive !== undefined) patch.isActive = input.isActive;
          if (input.displayOrder !== undefined) patch.displayOrder = input.displayOrder;
          await db.updateRoomType(input.id, patch);
          const saved = await db.getRoomTypeById(input.id);
          return { success: true, room: saved };
        } catch (error) {
          console.error('[RoomTypes] Update error:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: error instanceof Error ? error.message : 'Update failed' });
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
          const items = await db.getAllNews();
          return items.filter(item => item.isPublished !== false && (item as { isPublished?: boolean | number }).isPublished !== 0);
        } catch (error) {
          console.error('[News] Error fetching news:', error);
          return [];
        }
      }),

    listAdmin: adminProcedure
      .input(z.void().optional())
      .query(async () => {
        return db.getAllNews();
      }),

    getById: publicProcedure
      .input(z.object({
        id: z.number(),
      }))
      .query(async ({ input, ctx }) => {
        const item = await db.getNewsById(input.id);
        if (!item) {
          throw new TRPCError({ code: 'NOT_FOUND', message: '找不到此則消息' });
        }
        const unpublished = item.isPublished === false || (item as { isPublished?: boolean | number }).isPublished === 0;
        if (unpublished && ctx.user?.role !== 'admin') {
          throw new TRPCError({ code: 'NOT_FOUND', message: '找不到此則消息' });
        }
        return item;
      }),

    create: adminProcedure
      .input(z.object({
        title: z.string().trim().min(1, '請輸入消息標題'),
        content: z.string().trim().min(1, '請輸入消息內容'),
        type: z.string(),
        image: z.string().optional(),
        isPublished: z.boolean().optional(),
      }))
      .mutation(async ({ input }) => {
        console.log('[News] Creating news:', input.title);
        try {
          const newsId = await db.createNews({
            title: input.title,
            content: input.content,
            type: input.type as any,
            coverImage: input.image,
            isPublished: input.isPublished ?? true,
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
        isPublished: z.boolean().optional(),
      }))
      .mutation(async ({ input }) => {
        console.log('[News] Updating news:', input.id);
        try {
          await db.updateNews(input.id, {
            title: input.title,
            content: input.content,
            type: input.type as any,
            coverImage: input.image,
            ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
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
        const items = await db.getAllFacilities();
        const seen = new Set<string>();
        return items.filter(item => {
          if (item.isActive === false || (item as { isActive?: boolean | number }).isActive === 0) return false;
          const key = String(item.name || '').trim();
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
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
            heroTitle: '歐堡商務汽車旅館',
            heroSubtitle: '台南新營・私人車庫／露天停車・線上即時訂房',
            announcementBar: '',
            lineOfficialUrl: 'https://lin.ee/70Cez8f',
          };
        } catch (error) {
          console.error('[HomeConfig] Error:', error);
          return { title: 'Default', carouselImages: JSON.stringify([]) };
        }
      }),

    update: adminProcedure
      .input(z.object({
        carouselImages: z.string().optional(),
        vipGarageImage: z.string().optional(),
        deluxeRoomImage: z.string().optional(),
        facilitiesImage: z.string().optional(),
        heroTitle: z.string().max(200).optional(),
        heroSubtitle: z.string().max(500).optional(),
        announcementBar: z.string().max(500).optional(),
        lineOfficialUrl: z.string().max(500).optional(),
      }))
      .mutation(async ({ input }) => {
        await readyHub();
        const existing = await db.getHomeConfig();
        const existingUrls: string[] = [];
        try {
          const parsed = existing?.carouselImages ? JSON.parse(existing.carouselImages) : [];
          if (Array.isArray(parsed)) existingUrls.push(...parsed.map(item => String(item || '')));
        } catch {
          // Ignore malformed legacy carousel JSON; replacement uploads still validate.
        }
        for (const url of [existing?.vipGarageImage, existing?.deluxeRoomImage, existing?.facilitiesImage]) {
          if (url) existingUrls.push(url);
        }
        const allowUrls = existingUrls.filter(url => url && (isLegacyPlaceholderUrl(url) || url.startsWith('http')));
        if (input.carouselImages) {
          parseAndValidateImageList(input.carouselImages, { allowUrls });
        }
        for (const url of [input.vipGarageImage, input.deluxeRoomImage, input.facilitiesImage]) {
          if (url) parseAndValidateImageList([url], { allowUrls });
        }
        await db.updateHomeConfig(input);
        const saved = await db.getHomeConfig();
        return { success: true, config: saved };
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
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '訂單資料暫時無法載入' });
        }
      }),

    create: publicProcedure
      .input(bookingCreateSchema)
      .mutation(async ({ input, ctx }) => {
        try {
          await readyHub();
          try {
            await assertBookingRateLimit(getClientIp(ctx.req), input.guestPhone);
          } catch (error) {
            if (error instanceof Error && error.message === 'RATE_LIMITED') {
              throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: '訂房次數過多，請稍後再試或改以 LINE 聯繫櫃檯' });
            }
            throw error;
          }
          const pendingSamePhone = await db.getBookingsByPhone(input.guestPhone);
          const openHolds = pendingSamePhone.filter(item => item.status === 'pending_payment' || item.status === 'pending_confirmation' || item.status === 'pending');
          if (openHolds.length >= 2) {
            throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: '此電話已有待確認訂單，請先完成或取消後再訂' });
          }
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
      .query(() => {
        const mode = getCheckoutMode();
        return {
          mode,
          mock: mode === 'mock',
          linePay: mode === 'line_pay',
          lineConfirm: mode === 'line_confirm',
        };
      }),

    confirmLinePay: publicProcedure
      .input(z.object({
        orderId: z.string().optional(),
        transactionId: z.string().optional(),
        checkoutToken: z.string().optional(),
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
      .input(z.object({
        orderId: z.string().min(1),
        checkoutToken: z.string().min(8),
      }))
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await cancelCheckoutByOrder(input.orderId, input.checkoutToken);
        } catch (error) {
          hubError(error, '取消付款失敗');
        }
      }),

    getConfirmation: publicProcedure
      .input(z.object({
        orderId: z.string().optional(),
        transactionId: z.string().optional(),
        checkoutToken: z.string().optional(),
      }))
      .query(async ({ input }) => {
        await readyHub();
        return await getPublicConfirmation(input.orderId, input.transactionId, input.checkoutToken);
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

    confirmBooking: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await adminConfirmBooking(resolveBookingId(input));
        } catch (error) {
          hubError(error, '確認訂房失敗');
        }
      }),

    deleteBooking: adminProcedure
      .input(z.any())
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await adminDeleteBooking(Number(input?.id));
        } catch (error) {
          hubError(error, '刪除預訂失敗');
        }
      }),

    markCheckedIn: adminProcedure
      .input(z.any())
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await adminCheckInBooking(Number(input?.id));
        } catch (error) {
          hubError(error, '辦理入住失敗');
        }
      }),

    completeCheckout: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await adminCompleteCheckout(resolveBookingId(input));
        } catch (error) {
          hubError(error, '完成退房失敗');
        }
      }),

    updateStatus: adminProcedure
      .input(z.any())
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await adminUpdateBookingStatus(Number(input?.id), String(input?.status || ''));
        } catch (error) {
          hubError(error, '更新預訂狀態失敗');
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
        try {
          await readyHub();
          return await adminMarkPaid(resolveBookingId(input));
        } catch (error) {
          hubError(error, '確認轉賬失敗');
        }
      }),

    markPaid: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          return await adminMarkPaid(resolveBookingId(input));
        } catch (error) {
          hubError(error, '標記已付款失敗');
        }
      }),

    sendEmail: adminProcedure
      .input(bookingIdSchema)
      .mutation(async ({ input }) => {
        try {
          await readyHub();
          const booking = await db.getBookingById(resolveBookingId(input));
          if (!booking) throw new TRPCError({ code: 'NOT_FOUND', message: '找不到此訂單' });
          const room = await db.getRoomTypeById(booking.roomTypeId);
          const result = await dispatchBookingNotifications({
            bookingId: booking.id,
            confirmationCode: booking.confirmationCode || `OB${String(booking.id).padStart(6, '0')}`,
            guestName: booking.guestName,
            guestPhone: booking.guestPhone,
            guestEmail: booking.guestEmail,
            roomName: room?.name || `房型 #${booking.roomTypeId}`,
            roomTypeId: booking.roomTypeId,
            checkInDate: booking.checkInDate,
            checkOutDate: booking.checkOutDate,
            quantity: booking.quantity,
            totalPrice: booking.totalPrice,
            specialRequests: booking.specialRequests,
            arrivalTime: booking.arrivalTime,
            statusLabel: '補寄通知',
          });
          return { success: true, ...result };
        } catch (error) {
          hubError(error, '寄送通知失敗');
        }
      }),

    reconciliationReport: adminProcedure
      .input(z.object({
        startDate: z.string().optional(),
        endDate: z.string().optional(),
      }).optional())
      .query(async ({ input }) => {
        await readyHub();
        const startDate = input?.startDate || '';
        const endDate = input?.endDate || '';
        const all = await db.getAllBookings();
        const bookingsInRange = all.filter(booking => {
          const checkIn = booking.checkInDate ? dateFromDb(booking.checkInDate) : '';
          if (startDate && checkIn < startDate) return false;
          if (endDate && checkIn > endDate) return false;
          return true;
        });
        const paidStatuses = new Set(['paid', 'confirmed', 'checked_in', 'completed', 'cash_on_site']);
        const stats = {
          total: bookingsInRange.length,
          pending: 0,
          confirmed: 0,
          pending_payment: 0,
          paid: 0,
          completed: 0,
          cancelled: 0,
          paidAmount: 0,
          unpaidAmount: 0,
          totalAmount: 0,
        };
        for (const booking of bookingsInRange) {
          const amount = Number(booking.totalPrice || 0);
          const status = String(booking.status || '');
          if (status !== 'cancelled' && status !== 'refunded' && status !== 'expired') {
            stats.totalAmount += amount;
          }
          if (status === 'pending' || status === 'pending_confirmation') stats.pending += 1;
          else if (status === 'confirmed') stats.confirmed += 1;
          else if (status === 'pending_payment') stats.pending_payment += 1;
          else if (status === 'paid') stats.paid += 1;
          else if (status === 'completed' || status === 'checked_in') stats.completed += 1;
          else if (status === 'cancelled' || status === 'refunded' || status === 'expired') stats.cancelled += 1;
          if (paidStatuses.has(status) || booking.paymentStatus === 'paid') stats.paidAmount += amount;
          else if (status !== 'cancelled' && status !== 'refunded' && status !== 'expired') stats.unpaidAmount += amount;
        }
        return { bookings: bookingsInRange, stats };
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
        const matrix = await getAvailabilityMatrix(input.startDate, endDate);
        const rooms = await db.getAllRoomTypes();
        const dates = Array.from({ length: days }, (_, index) => addDays(input.startDate, index));
        return {
          startDate: input.startDate,
          endDate,
          rooms: rooms
            .slice()
            .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || a.id - b.id)
            .map(room => {
              const row = matrix.find(item => item.roomTypeId === room.id);
              return {
                roomTypeId: room.id,
                roomName: room.name,
                defaultQuota: room.maxSalesQuantity,
                weekdayPrice: Number(room.price),
                weekendPrice: Number(room.weekendPrice ?? room.price),
                images: room.images,
                isActive: room.isActive !== false && (room as { isActive?: boolean | number }).isActive !== 0,
                isAvailable: room.isAvailable !== false && (room as { isAvailable?: boolean | number }).isAvailable !== 0,
                dates: dates.map(date => {
                  const cell = row?.dates.find(item => item.date === date);
                  const maxSalesQuantity = cell?.maxSalesQuantity ?? room.maxSalesQuantity;
                  const bookedQuantity = cell?.bookedQuantity ?? 0;
                  const isAvailable = cell?.isAvailable ?? true;
                  return {
                    date,
                    isAvailable,
                    maxSalesQuantity,
                    bookedQuantity,
                    remaining: isAvailable ? Math.max(0, maxSalesQuantity - bookedQuantity) : 0,
                    weekdayPrice: cell?.weekdayPrice ?? null,
                    weekendPrice: cell?.weekendPrice ?? null,
                    isHolidayOverride: cell?.isHolidayOverride ?? null,
                    reason: cell?.reason ?? null,
                  };
                }),
              };
            }),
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
        const rooms = (await dbConn.select().from(roomTypes))
          .filter(room => room.isActive !== false && (room as { isActive?: boolean | number }).isActive !== 0)
          .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || a.id - b.id);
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

    config: adminProcedure
      .input(z.void().optional())
      .query(() => getNotifyConfigStatus()),

    testLine: adminProcedure
      .input(z.void().optional())
      .mutation(async () => {
        await readyHub();
        return sendTestLinePush();
      }),

    testEmail: adminProcedure
      .input(z.void().optional())
      .mutation(async () => {
        await readyHub();
        return sendTestEmail();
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
        const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
        if (!token) {
          throw new TRPCError({ code: 'PRECONDITION_FAILED', message: '尚未設定 BLOB_READ_WRITE_TOKEN，無法上傳照片' });
        }
        try {
          const { put } = await import('@vercel/blob');
          const { decodeImageDataUrl } = await import('./hub/image-validate.js');
          const decoded = decodeImageDataUrl(input.data);
          const extension = decoded.mime === 'image/png' ? 'png' : decoded.mime === 'image/webp' ? 'webp' : 'jpg';
          const blob = await put(`oubao/${Date.now()}_${nanoid(8)}.${extension}`, decoded.buffer, {
            access: 'public',
            contentType: decoded.mime,
            token,
          });
          return {
            success: true,
            url: blob.url,
            filename: input.filename,
          };
        } catch (error) {
          console.error('[Upload] tRPC upload failed:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: error instanceof Error ? error.message : '圖片上傳失敗',
          });
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;
