import { createServer } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.JWT_SECRET = "unit-test-jwt-secret";
process.env.NODE_ENV = "test";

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

describe("upload endpoint authentication", () => {
  const closers: Array<() => Promise<void>> = [];
  let baseUrl = "";

  beforeAll(async () => {
    const uploadModule = await import("../api/upload.js");
    const app = express();
    app.use(express.json({ limit: "2mb" }));
    app.all("/api/upload", (req, res) => uploadModule.default(req as any, res as any));
    const listener = await listen(app);
    baseUrl = listener.baseUrl;
    closers.push(listener.close);
  });

  afterAll(async () => {
    for (const close of closers) {
      await close();
    }
  });

  it("rejects unauthenticated GET without leaking Cloudinary config", async () => {
    const response = await fetch(`${baseUrl}/api/upload`);
    const text = await response.text();
    expect(response.status).toBe(401);
    expect(text).not.toContain("cloudName");
    expect(text).not.toContain("uploadPreset");
    expect(text).not.toContain("CLOUDINARY");
  });

  it("rejects unauthenticated POST", async () => {
    const response = await fetch(`${baseUrl}/api/upload`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageData: "data:image/png;base64,aaaa",
        filename: "overwrite-me.png",
      }),
    });
    const text = await response.text();
    expect(response.status).toBe(401);
    expect(text).toContain("Unauthorized");
  });
});
