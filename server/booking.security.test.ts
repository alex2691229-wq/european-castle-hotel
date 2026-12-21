import { createServer } from "node:http";
import express from "express";
import cookieParser from "cookie-parser";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "unit-test-jwt-secret";
process.env.NODE_ENV = "test";

const apiState = vi.hoisted(() => ({
  createBookingImpl: async () => 101 as number,
}));

vi.mock("../api/_lib/db.js", () => ({
  getUserByUsername: async () => null,
  getDB: async () => {
    throw new Error("DATABASE_URL environment variable is not set");
  },
  ensureDB: async () => {
    throw new Error("DATABASE_URL environment variable is not set");
  },
  getAllRoomTypes: async () => [],
  createBooking: async () => apiState.createBookingImpl(),
  getBookingById: async () => ({ id: 1, guestName: "測試" }),
  getBookingsByPhone: async () => [],
  updateBooking: async () => {},
}));

async function listen(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind the test server");
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

async function trpc(baseUrl: string, path: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}/api/trpc/${path}`, init);
  const text = await response.text();
  return { status: response.status, text };
}

const validBooking = {
  roomTypeId: 1,
  guestName: "王小明",
  guestPhone: "0912345678",
  guestEmail: "guest@example.com",
  checkInDate: "2026-12-24",
  checkOutDate: "2026-12-25",
  numberOfGuests: 2,
  totalPrice: "2200",
};

describe("booking security guards", () => {
  const closers: Array<() => Promise<void>> = [];
  let apiBase = "";

  beforeAll(async () => {
    const apiRouterModule = await import("../api/_lib/routers.js");
    const apiContextModule = await import("../api/_core/context.js");
    const apiApp = express();
    apiApp.use(express.json());
    apiApp.use(cookieParser());
    apiApp.use(
      "/api/trpc",
      createExpressMiddleware({
        router: apiRouterModule.appRouter,
        createContext: apiContextModule.createContext,
      })
    );
    const apiListener = await listen(apiApp);
    apiBase = apiListener.baseUrl;
    closers.push(apiListener.close);
  }, 30000);

  afterAll(async () => {
    for (const close of closers) {
      await close();
    }
  });

  beforeEach(async () => {
    apiState.createBookingImpl = async () => 101;
    const { resetLoginRateLimitForTests } = await import("../api/_core/rate-limit.js");
    resetLoginRateLimitForTests();
  });

  it("throws when bookings.create cannot write to the database", async () => {
    apiState.createBookingImpl = async () => {
      throw new Error("database unavailable");
    };

    const response = await trpc(apiBase, "bookings.create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: validBooking }),
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.text).not.toContain("BOOKING-");
    expect(response.text).toContain("訂房資料寫入失敗");
  });

  it("rejects unauthenticated confirmBankTransfer, cancel, getById, and getByPhone", async () => {
    const confirm = await trpc(apiBase, "bookings.confirmBankTransfer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { id: 1 } }),
    });
    expect(confirm.status).toBe(401);
    expect(confirm.text).toContain("UNAUTHORIZED");

    const cancel = await trpc(apiBase, "bookings.cancel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { id: 1 } }),
    });
    expect(cancel.status).toBe(401);
    expect(cancel.text).toContain("UNAUTHORIZED");

    const byId = await trpc(apiBase, "bookings.getById?input=" + encodeURIComponent(JSON.stringify({ json: { id: 1 } })));
    expect(byId.status).toBe(401);
    expect(byId.text).toContain("UNAUTHORIZED");

    const byPhone = await trpc(
      apiBase,
      "bookings.getByPhone?input=" + encodeURIComponent(JSON.stringify({ json: { phone: "0912345678" } }))
    );
    expect(byPhone.status).toBe(401);
    expect(byPhone.text).toContain("UNAUTHORIZED");
  });

  it("does not report a room as guaranteed available", async () => {
    const response = await trpc(
      apiBase,
      "roomAvailability.checkAvailability?input=" +
        encodeURIComponent(JSON.stringify({ json: { roomTypeId: 1, checkInDate: "2026-12-24", checkOutDate: "2026-12-25" } }))
    );
    expect(response.status).toBe(200);
    expect(response.text).toContain('"guaranteed":false');
    expect(response.text).not.toContain('"available":true');
  });

  it("rejects cancelCheckout without a checkout token", async () => {
    const response = await trpc(apiBase, "bookings.cancelCheckout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { orderId: "OB123" } }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.text).not.toContain('"success":true');
  });

  it("rate limits repeated failed admin logins", async () => {
    for (let i = 0; i < 5; i += 1) {
      const failed = await trpc(apiBase, "auth.login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: { username: "admin", password: "wrong-password" } }),
      });
      expect(failed.status).toBe(401);
    }

    const blocked = await trpc(apiBase, "auth.login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { username: "admin", password: "wrong-password" } }),
    });
    expect(blocked.status).toBe(429);
    expect(blocked.text).toContain("TOO_MANY_REQUESTS");
  });
});
