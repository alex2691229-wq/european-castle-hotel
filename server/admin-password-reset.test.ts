import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  inserted: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
  ensureCalls: 0,
}));

vi.mock("../api/_lib/db.js", () => ({
  ensureDB: async () => {
    state.ensureCalls += 1;
    return {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => state.rows,
                };
              },
            };
          },
        };
      },
      insert() {
        return {
          values: async (values: Record<string, unknown>) => {
            state.inserted = values;
          },
        };
      },
      update() {
        return {
          set(values: Record<string, unknown>) {
            return {
              where: async () => {
                state.updated = values;
              },
            };
          },
        };
      },
    };
  },
}));

const password = "rotation-test-password";

describe("admin password rotation", () => {
  const logs: string[] = [];
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    state.rows = [];
    state.inserted = null;
    state.updated = null;
    state.ensureCalls = 0;
    logs.length = 0;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PASSWORD_RESET;
    delete process.env.ADMIN_USERNAME;
    logSpy = vi.spyOn(console, "log").mockImplementation((message?: unknown) => {
      logs.push(String(message));
    });
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it("leaves an existing admin password unchanged unless reset is opted in", async () => {
    state.rows = [{ id: 1, username: "admin" }];
    process.env.ADMIN_PASSWORD = password;
    const { seedAdminAccount } = await import("../api/_lib/seed-admin.ts");

    await seedAdminAccount();

    expect(state.updated).toBeNull();
    expect(state.inserted).toBeNull();
  });

  it("replaces the existing hash when ADMIN_PASSWORD_RESET=true and does not log the password", async () => {
    state.rows = [{ id: 1, username: "admin" }];
    process.env.ADMIN_PASSWORD = password;
    process.env.ADMIN_PASSWORD_RESET = "true";
    const bcrypt = await import("bcryptjs");
    const { seedAdminAccount } = await import("../api/_lib/seed-admin.ts");

    await seedAdminAccount();

    expect(state.inserted).toBeNull();
    expect(state.updated).toBeTruthy();
    expect(await bcrypt.compare(password, String(state.updated?.passwordHash))).toBe(true);
    expect(logs.some(line => line.includes("Unset ADMIN_PASSWORD_RESET"))).toBe(true);
    expect(logs.some(line => line.includes(password))).toBe(false);
  });

  it("refuses to reset when ADMIN_PASSWORD is missing", async () => {
    state.rows = [{ id: 1, username: "admin" }];
    process.env.ADMIN_PASSWORD_RESET = "true";
    const { seedAdminAccount } = await import("../api/_lib/seed-admin.ts");

    await expect(seedAdminAccount()).rejects.toThrow("ADMIN_PASSWORD environment variable is not set");
    expect(state.updated).toBeNull();
  });

  it("does not rotate or read the database from the HTTP handler", async () => {
    const { default: handler } = await import("../api/_lib/seed-admin.ts");
    let captured: { code?: number; body?: unknown } = {};
    const res = {
      status(code: number) {
        return {
          json(body: unknown) {
            captured = { code, body };
          },
        };
      },
    };

    handler({}, res);

    expect(captured).toEqual({ code: 404, body: { error: "Not found" } });
    expect(state.ensureCalls).toBe(0);
  });
});
