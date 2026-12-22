import type { VercelRequest, VercelResponse } from '@vercel/node';
import { put } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { nanoid } from 'nanoid';
import { authenticateAdminRequest } from './_core/admin-auth.js';
import { applySecurityHeaders } from './_lib/hub/security-headers.js';
import {
  ALLOWED_IMAGE_MIME,
  MAX_IMAGE_BYTES,
  decodeImageDataUrl,
} from './_lib/hub/image-validate.js';

function blobToken(): string | null {
  return process.env.BLOB_READ_WRITE_TOKEN?.trim() || null;
}

function missingTokenResponse(res: VercelResponse) {
  return res.status(503).json({
    error: 'Upload unavailable',
    message: '尚未設定 BLOB_READ_WRITE_TOKEN，無法上傳照片。請在 Vercel 專案建立 Blob store。',
  });
}

function isHandleUploadBody(body: unknown): body is HandleUploadBody {
  return Boolean(body && typeof body === 'object' && 'type' in body && typeof (body as { type?: unknown }).type === 'string');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applySecurityHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    if (req.method === 'GET') {
      const auth = authenticateAdminRequest(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          error: auth.status === 401 ? 'Unauthorized' : 'Forbidden',
          message: auth.message,
        });
      }
      return res.status(200).json({
        success: true,
        authenticated: true,
        blobConfigured: Boolean(blobToken()),
        message: blobToken()
          ? '已通過管理員驗證，可進行圖片上傳'
          : '已通過管理員驗證，但尚未設定 BLOB_READ_WRITE_TOKEN',
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({
        error: 'Method not allowed',
        message: '只支持 GET 和 POST 請求',
      });
    }

    if (isHandleUploadBody(req.body) && (req.body as { type?: string }).type === 'blob.upload-completed') {
      if (!blobToken()) {
        return missingTokenResponse(res);
      }
    } else {
      const auth = authenticateAdminRequest(req);
      if (!auth.ok) {
        return res.status(auth.status).json({
          error: auth.status === 401 ? 'Unauthorized' : 'Forbidden',
          message: auth.message,
        });
      }
      if (!blobToken()) {
        return missingTokenResponse(res);
      }
    }

    if (isHandleUploadBody(req.body)) {
      const jsonResponse = await handleUpload({
        body: req.body,
        request: req,
        onBeforeGenerateToken: async () => {
          const auth = authenticateAdminRequest(req);
          if (!auth.ok) {
            throw new Error(auth.message);
          }
          return {
            allowedContentTypes: [...ALLOWED_IMAGE_MIME],
            maximumSizeInBytes: MAX_IMAGE_BYTES,
            addRandomSuffix: true,
            tokenPayload: JSON.stringify({ adminId: auth.user.id }),
          };
        },
        onUploadCompleted: async () => {
          // Client already receives the blob URL; persistence happens when the admin saves CMS fields.
        },
      });
      return res.status(200).json(jsonResponse);
    }

    const auth = authenticateAdminRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({
        error: auth.status === 401 ? 'Unauthorized' : 'Forbidden',
        message: auth.message,
      });
    }

    const { imageData, filename } = req.body ?? {};
    if (!imageData) {
      return res.status(400).json({
        error: 'Missing image data',
        message: '缺少圖片數據',
      });
    }

    let decoded;
    try {
      decoded = decodeImageDataUrl(String(imageData));
    } catch (error) {
      return res.status(400).json({
        error: 'Invalid image format',
        message: error instanceof Error ? error.message : '無效的圖片格式',
      });
    }

    const extension = decoded.mime === 'image/png' ? 'png' : decoded.mime === 'image/webp' ? 'webp' : 'jpg';
    const rawName = String(filename || 'upload').replace(/\.[a-zA-Z0-9]+$/, '');
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) || 'upload';
    const blob = await put(`oubao/${Date.now()}_${nanoid(8)}_${safeName}.${extension}`, decoded.buffer, {
      access: 'public',
      contentType: decoded.mime,
      token: blobToken() || undefined,
    });

    return res.status(200).json({
      success: true,
      imageUrl: blob.url,
      url: blob.url,
      message: '圖片上傳成功',
    });
  } catch (error) {
    console.error('[Upload] Error:', error instanceof Error ? error.message : 'unknown error');
    return res.status(500).json({
      error: 'Upload failed',
      message: error instanceof Error && error.message.includes('BLOB')
        ? '圖片上傳失敗，請確認 Vercel Blob 設定'
        : '圖片上傳失敗',
    });
  }
}
