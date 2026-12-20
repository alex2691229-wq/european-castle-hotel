import type { VercelRequest, VercelResponse } from '@vercel/node';
import { v2 as cloudinary } from 'cloudinary';
import { nanoid } from 'nanoid';
import { authenticateAdminRequest } from './_core/admin-auth.js';

function requireCloudinarySetting(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} environment variable is not set`);
  }
  return value;
}

function configureCloudinary() {
  const cloudName = requireCloudinarySetting('CLOUDINARY_CLOUD_NAME');
  const apiKey = requireCloudinarySetting('CLOUDINARY_API_KEY');
  const apiSecret = requireCloudinarySetting('CLOUDINARY_API_SECRET');
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });
  return cloudName;
}

function uniquePublicId(): string {
  return `img_${Date.now()}_${nanoid(10)}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const auth = authenticateAdminRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({
      error: auth.status === 401 ? 'Unauthorized' : 'Forbidden',
      message: auth.message,
    });
  }

  try {
    if (req.method === 'GET') {
      configureCloudinary();
      return res.status(200).json({
        success: true,
        authenticated: true,
        message: '已通過管理員驗證，可進行圖片上傳',
      });
    }

    if (req.method === 'POST') {
      const { imageData } = req.body ?? {};

      if (!imageData) {
        return res.status(400).json({
          error: 'Missing image data',
          message: '缺少圖片數據'
        });
      }

      if (typeof imageData !== 'string' || !imageData.startsWith('data:image/')) {
        return res.status(400).json({
          error: 'Invalid image format',
          message: '無效的圖片格式，需要 base64 編碼的圖片'
        });
      }

      configureCloudinary();

      try {
        const uploadResult = await cloudinary.uploader.upload(imageData, {
          folder: 'european-castle-hotel/rooms',
          resource_type: 'image',
          public_id: uniquePublicId(),
          overwrite: false,
          unique_filename: true,
        });

        return res.status(200).json({
          success: true,
          imageUrl: uploadResult.secure_url,
          publicId: uploadResult.public_id,
          width: uploadResult.width,
          height: uploadResult.height,
          message: '圖片上傳成功'
        });
      } catch (uploadError) {
        console.error('[Upload] Cloudinary error:', uploadError instanceof Error ? uploadError.message : 'unknown error');
        throw uploadError;
      }
    }

    return res.status(405).json({
      error: 'Method not allowed',
      message: '只支持 GET 和 POST 請求'
    });
  } catch (error) {
    console.error('[Upload] Error:', error instanceof Error ? error.message : 'unknown error');
    return res.status(500).json({
      error: 'Upload failed',
      message: '圖片上傳失敗',
    });
  }
}
