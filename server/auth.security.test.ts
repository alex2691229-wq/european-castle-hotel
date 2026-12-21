import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = "unit-test-jwt-secret";
process.env.NODE_ENV = "test";

const serverState = vi.hoisted(() => ({
  users: [] as Array<Record<string, unknown>>,
}));

const apiState = vi.hoisted(() => ({
  users: [] as Array<Record<string, unknown>>,
}));

vi.mock("./db", () => ({
  getUserByUsername: async (username: string) =>
    serverState.users.find(user => user.username === username) ?? null,
  updateUserLastSignedIn: async () => {},
  getAllUsers: async () => serverState.users,
  getDb: async () => null,
}));

vi.mock("../api/_lib/db.js", () => ({
  getUserByUsername: async (username: string) =>
    apiState.users.find(user => user.username === username) ?? null,
  getDB: async () => {
    throw new Error("DATABASE_URL environment variable is not set");
  },
  ensureDB: async () => {
    throw new Error("DATABASE_URL environment variable is not set");
  },
  getAllRoomTypes: async () => [],
}));

const password = randomBytes(18).toString("base64url");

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

function cookieHeader(setCookie: string | null): string {
  if (!setCookie) return "";
  return setCookie.split(";")[0];
}

async function trpc(baseUrl: string, path: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}/api/trpc/${path}`, init);
  const text = await response.text();
  return { status: response.status, text, setCookie: response.headers.get("set-cookie") };
}

describe("admin session checks", () => {
  const closers: Array<() => Promise<void>> = [];
  let serverBase = "";
  let apiBase = "";

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 4);
    const admin = {
      id: 1,
      username: "admin",
      name: "管理員",
      role: "admin",
      passwordHash,
      status: "active",
    };
    serverState.users = [admin];
    apiState.users = [admin];

    const { appRouter } = await import("./routers");
    const { createContext } = await import("./_core/context");
    const serverApp = express();
    serverApp.use(express.json());
    serverApp.use(cookieParser());
    serverApp.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
    const serverListener = await listen(serverApp);
    serverBase = serverListener.baseUrl;
    closers.push(serverListener.close);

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

  async function expectAdminRejected(baseUrl: string) {
    const response = await trpc(baseUrl, "auth.listAdmins");
    expect(response.status).toBe(401);
    expect(response.text).toContain("UNAUTHORIZED");
  }

  async function expectLoginThenAdmin(baseUrl: string) {
    const login = await trpc(baseUrl, "auth.login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { username: "admin", password } }),
    });
    expect(login.status).toBe(200);
    expect(login.text).toContain("success");
    expect(login.setCookie).toBeTruthy();

    const authed = await trpc(baseUrl, "auth.listAdmins", {
      headers: { cookie: cookieHeader(login.setCookie) },
    });
    expect(authed.status).toBe(200);
    expect(authed.text).not.toContain("UNAUTHORIZED");
    expect(authed.text).not.toContain("FORBIDDEN");
  }

  it("rejects server admin procedures without a session", async () => {
    await expectAdminRejected(serverBase);
  });

  it("lets a seeded server admin log in and call an admin procedure", async () => {
    await expectLoginThenAdmin(serverBase);
  });

  it("rejects api admin procedures without a session", async () => {
    await expectAdminRejected(apiBase);
  });

  it("lets a seeded api admin log in and call an admin procedure", async () => {
    await expectLoginThenAdmin(apiBase);
  });

  it("returns FORBIDDEN when a non-admin session calls a server admin procedure", async () => {
    const { sign } = await import("./_core/jwt");
    const token = sign({ id: 2, username: "staff", name: "Staff", role: "user" });
    const response = await trpc(serverBase, "auth.listAdmins", {
      headers: { cookie: `app_session_id=${token}` },
    });
    expect(response.status).toBe(403);
    expect(response.text).toContain("FORBIDDEN");
  });
});
