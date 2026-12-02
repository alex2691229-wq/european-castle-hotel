// @ts-nocheck
import jwt from 'jsonwebtoken';
import { ENV } from './env.js';

export interface JWTPayload {
  id: number;
  username?: string | null;
  name?: string | null;
  role: string;
}

function requireJwtSecret(): string {
  const secret = ENV.cookieSecret;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is not set');
  }
  return secret;
}

export function sign(payload: JWTPayload): string {
  return jwt.sign(payload, requireJwtSecret(), {
    expiresIn: "7d",
  });
}

export function verify(token: string): JWTPayload {
  return jwt.verify(token, requireJwtSecret()) as JWTPayload;
}
