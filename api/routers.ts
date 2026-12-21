import { router, publicProcedure, adminProcedure as sharedAdminProcedure } from './_core/trpc.js';
import { z } from 'zod';
import * as db from './db.js';
import { TRPCError } from '@trpc/server';
import bcrypt from 'bcryptjs';
import { sign } from './_core/jwt.js';
import { COOKIE_NAME } from './_shared/const.js';
import {
  clearLoginFailures,
  getClientIp,
  isLoginRateLimited,
  loginRateLimitKey,
  recordLoginFailure,
} from './_core/rate-limit.js';
import { nanoid } from 'nanoid';
import { v2 as cloudinary } from 'cloudinary';

const adminProcedure = sharedAdminProcedure;

const bookingCreateSchema = z.object({
  roomTypeId: z.coerce.number().int().positive(),
  guestName: z.string().trim().min(1).max(100),
  guestEmail: z.union([z.string().trim().email(), z.literal('')]).optional(),
  guestPhone: z.string().trim().min(8).max(30),
  checkInDate: z.string().min(1),
  checkOutDate: z.string().min(1),
  numberOfGuests: z.coerce.number().int().min(1).max(20).optional(),
  totalPrice: z.union([z.string(), z.number()]).optional(),
  specialRequests: z.string().max(2000).optional(),
});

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
      .mutation(async ({ input }) => {
        console.log('[Bookings] Creating booking request', {
          roomTypeId: input.roomTypeId,
          hasEmail: Boolean(input.guestEmail),
        });

        const checkInDate = new Date(input.checkInDate);
        const checkOutDate = new Date(input.checkOutDate);

        if (isNaN(checkInDate.getTime()) || isNaN(checkOutDate.getTime())) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '入住或退房日期格式不正確' });
        }

        if (checkOutDate <= checkInDate) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '退房日期必須晚於入住日期' });
        }

        try {
          const bookingId = await db.createBooking({
            roomTypeId: input.roomTypeId,
            guestName: input.guestName,
            guestEmail: input.guestEmail || undefined,
            guestPhone: input.guestPhone,
            checkInDate: checkInDate,
            checkOutDate: checkOutDate,
            numberOfGuests: input.numberOfGuests || 2,
            totalPrice: String(input.totalPrice ?? 0),
            specialRequests: input.specialRequests || undefined,
            status: 'pending',
          });

          console.log('[Bookings] Booking request stored with ID:', bookingId);

          return {
            id: bookingId,
            status: 'pending',
            roomTypeId: input.roomTypeId,
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
            totalPrice: String(input.totalPrice ?? 0),
            createdAt: new Date(),
            confirmed: false,
            paid: false,
            message: '已收到訂房需求，但尚未完成確認或付款。請透過官方 LINE 或電話與櫃檯確認。',
          };
        } catch (error) {
          console.error('[Bookings] Error creating booking:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: '訂房資料寫入失敗，訂單尚未成立。請稍後再試，或透過官方 LINE / 電話與櫃檯聯繫。',
          });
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
        console.log('[Bookings] Admin cancelling booking:', bookingId);
        try {
          await db.updateBooking(bookingId, { status: 'cancelled' });
          console.log('[Bookings] Booking cancelled successfully');
          return { success: true, id: bookingId };
        } catch (error) {
          console.error('[Bookings] Error cancelling booking:', error instanceof Error ? error.message : 'unknown error');
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: '取消預訂失敗' });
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
      }).optional())
      .query(async () => {
        return {
          available: false,
          guaranteed: false,
          message: '線上系統目前無法即時確認空房，請透過官方 LINE 或電話向櫃檯確認房況。',
        };
      }),

    getUnavailableDates: publicProcedure
      .input(z.any())
      .query(async () => {
        return [];
      }),

    getByRoomAndDateRange: publicProcedure
      .input(z.any())
      .query(async () => {
        return [];
      }),

    setAvailability: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),

    updateDynamicPrice: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
      }),

    updateMaxSalesQuantity: adminProcedure
      .input(z.any())
      .mutation(async () => {
        return { success: true };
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
