const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_EDGE = 1600;
const MAX_BYTES = 8 * 1024 * 1024;

async function compressImage(file: File): Promise<File> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error("僅接受 JPEG、PNG、WebP 圖片");
  }
  if (file.size > MAX_BYTES) {
    throw new Error("圖片超過 8MB 上限");
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const mime = file.type === "image/png" ? "image/png" : file.type === "image/webp" ? "image/webp" : "image/jpeg";
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.86));
  if (!blob) return file;
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  return new File([blob], file.name.replace(/\.[^.]+$/, `.${ext}`), { type: mime });
}

export async function uploadAdminImage(file: File): Promise<string> {
  const compressed = await compressImage(file);
  const status = await fetch("/api/upload", { credentials: "include" });
  const statusPayload = await status.json().catch(() => ({}));
  if (!status.ok) {
    throw new Error(statusPayload?.message || "請先登入管理後台再上傳照片");
  }
  if (statusPayload?.blobConfigured === false) {
    throw new Error("尚未設定 BLOB_READ_WRITE_TOKEN，無法上傳照片。請在 Vercel 專案建立 Blob store。");
  }

  try {
    const { upload } = await import("@vercel/blob/client");
    const baseName = compressed.name.replace(/\.[^.]+$/, "") || "upload";
    const blob = await upload(`oubao/${Date.now()}-${baseName}`, compressed, {
      access: "public",
      handleUploadUrl: "/api/upload",
      contentType: compressed.type,
    });
    if (!blob?.url) {
      throw new Error("上傳成功但未取得圖片網址");
    }
    return blob.url;
  } catch (error) {
    const imageData = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("讀取圖片失敗"));
      reader.readAsDataURL(compressed);
    });
    const response = await fetch("/api/upload", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageData, filename: compressed.name }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !(payload?.imageUrl || payload?.url)) {
      throw new Error(payload?.message || (error instanceof Error ? error.message : "圖片上傳失敗"));
    }
    return (payload.imageUrl || payload.url) as string;
  }
}
