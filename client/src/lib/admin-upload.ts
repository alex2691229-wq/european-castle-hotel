export async function uploadAdminImage(file: File): Promise<string> {
  const imageData = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("讀取圖片失敗"));
    reader.readAsDataURL(file);
  });

  if (!imageData.startsWith("data:image/")) {
    throw new Error("無效的圖片格式");
  }

  const response = await fetch("/api/upload", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageData, filename: file.name }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.imageUrl) {
    throw new Error(payload?.message || "圖片上傳失敗，請確認已登入管理後台");
  }

  return payload.imageUrl as string;
}
