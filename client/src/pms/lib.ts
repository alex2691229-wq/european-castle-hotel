export const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"] as const;

export const AMENITY_CHIPS = [
  "免費 WiFi",
  "獨立車庫",
  "浴缸",
  "淋浴",
  "冷氣",
  "電視",
  "冰箱",
  "熱水",
  "吹風機",
  "盥洗用品",
  "禁菸",
  "可加床",
] as const;

export type BookingBucket = "all" | "pending" | "confirmed" | "checked_in" | "completed" | "cancelled";

export type PmsSection = "dashboard" | "calendar" | "bookings" | "rooms" | "content" | "settings";

export function taipeiToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
}

export function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function weekdayIndex(dateStr: string): number {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 4, 0, 0)).getUTCDay();
}

export function weekdayLabel(dateStr: string): string {
  return WEEKDAYS[weekdayIndex(dateStr)];
}

export function isWeekendNight(dateStr: string): boolean {
  const day = weekdayIndex(dateStr);
  return day === 5 || day === 6;
}

export function formatDateLabel(dateStr: string): string {
  const [, month, day] = dateStr.split("-");
  return `${Number(month)}/${Number(day)}`;
}

export function toDateStr(value: string | Date | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
    }
    return value.slice(0, 10);
  }
  return value.toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
}

export function nightCount(checkIn: string, checkOut: string): number {
  const start = toDateStr(checkIn);
  const end = toDateStr(checkOut);
  if (!start || !end || end <= start) return 0;
  let count = 0;
  let cursor = start;
  while (cursor < end) {
    count += 1;
    cursor = addDays(cursor, 1);
  }
  return count;
}

export function money(value: string | number | null | undefined): string {
  return `NT$ ${Math.round(Number(value || 0)).toLocaleString("zh-TW")}`;
}

export function parseJsonList(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(item => String(item || "").trim()).filter(Boolean);
  const text = String(raw).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(item => String(item || "").trim()).filter(Boolean);
  } catch {
    return text.split(/[,，]/).map(item => item.trim()).filter(Boolean);
  }
  return [];
}

export function isTruthyFlag(value: unknown): boolean {
  return value !== false && value !== 0 && value !== "0" && value !== "false";
}

export function isLegacyPlaceholderUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "placehold.co" || host.endsWith(".placehold.co") || host === "via.placeholder.com";
  } catch {
    return false;
  }
}

export function bookingBucket(status: string | null | undefined): Exclude<BookingBucket, "all"> {
  const value = String(status || "");
  if (value === "pending" || value === "pending_confirmation" || value === "pending_payment") return "pending";
  if (value === "confirmed" || value === "paid" || value === "cash_on_site") return "confirmed";
  if (value === "checked_in") return "checked_in";
  if (value === "completed") return "completed";
  return "cancelled";
}

export function bookingStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "pending":
    case "pending_confirmation":
      return "待確認";
    case "pending_payment":
      return "待確認";
    case "confirmed":
      return "已確認";
    case "paid":
      return "已確認";
    case "cash_on_site":
      return "已確認";
    case "checked_in":
      return "已入住";
    case "completed":
      return "已完成";
    case "cancelled":
      return "已取消";
    case "refunded":
      return "已退款";
    case "expired":
      return "已逾期";
    default:
      return status || "未知";
  }
}

export function bookingStatusTone(status: string | null | undefined): string {
  const bucket = bookingBucket(status);
  if (bucket === "pending") return "bg-amber-50 text-amber-700 ring-amber-200";
  if (bucket === "confirmed") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (bucket === "checked_in") return "bg-sky-50 text-sky-700 ring-sky-200";
  if (bucket === "completed") return "bg-slate-100 text-slate-600 ring-slate-200";
  return "bg-rose-50 text-rose-700 ring-rose-200";
}

export function confirmationCode(booking: { id: number; confirmationCode?: string | null }): string {
  return booking.confirmationCode || `OB${String(booking.id).padStart(6, "0")}`;
}

export function cellTone(remaining: number, open: boolean): "closed" | "full" | "low" | "open" {
  if (!open) return "closed";
  if (remaining <= 0) return "full";
  if (remaining <= 1) return "low";
  return "open";
}

export function effectiveNightlyRate(
  room: { weekdayPrice: number; weekendPrice: number },
  cell: { weekdayPrice?: number | null; weekendPrice?: number | null; isHolidayOverride?: boolean | number | null },
  dateStr: string,
): number {
  const override = cell.isHolidayOverride;
  const useWeekend = override === true || override === 1
    ? true
    : override === false || override === 0
      ? false
      : isWeekendNight(dateStr);
  if (useWeekend) return Number(cell.weekendPrice ?? room.weekendPrice ?? room.weekdayPrice);
  return Number(cell.weekdayPrice ?? room.weekdayPrice);
}

export function datesInRange(start: string, end: string, weekdays?: number[]): string[] {
  if (!start || !end || end < start) return [];
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    if (!weekdays || weekdays.length === 0 || weekdays.includes(weekdayIndex(cursor))) {
      dates.push(cursor);
    }
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function sectionFromPath(path: string): PmsSection {
  if (path.startsWith("/admin/availability") || path.startsWith("/admin/calendar")) return "calendar";
  if (path.startsWith("/admin/quick-close")) return "dashboard";
  if (path.startsWith("/admin/bookings")) return "bookings";
  if (path.startsWith("/admin/rooms")) return "rooms";
  if (path.startsWith("/admin/content")) return "content";
  if (path.startsWith("/admin/settings")) return "settings";
  return "dashboard";
}

export function pathForSection(section: PmsSection): string {
  if (section === "calendar") return "/admin/availability";
  if (section === "bookings") return "/admin/bookings";
  if (section === "rooms") return "/admin/rooms";
  if (section === "content") return "/admin/content";
  if (section === "settings") return "/admin/settings";
  return "/admin";
}

export function lineConfirmMessage(input: {
  guestName: string;
  confirmationCode: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  quantity: number;
  totalPrice: string | number;
  arrivalTime?: string | null;
}): string {
  return [
    `您好，${input.guestName}，這裡是歐堡商務汽車旅館。`,
    `已為您確認訂房，資料如下：`,
    `訂單編號：${input.confirmationCode}`,
    `入住日期：${input.checkIn}`,
    `退房日期：${input.checkOut}（共 ${input.nights} 晚）`,
    `房型：${input.roomName} × ${input.quantity} 間`,
    `預計到店：${input.arrivalTime || "未填"}`,
    `金額：${money(input.totalPrice)}`,
    `入住時間為 18:00 以後，退房時間為翌日 12:00 以前。`,
    `如需調整，歡迎直接回覆此訊息，或來電 06-635-9577。`,
    `期待您的蒞臨。`,
  ].join("\n");
}

const NOTIFY_STATUS_LABELS: Record<string, string> = {
  sent: "已發送",
  failed: "發送失敗",
  skipped_missing_env: "尚未設定環境變數",
  simulated: "模擬模式",
  pending: "待發送",
};

const NOTIFY_EVENT_LABELS: Record<string, string> = {
  booking_created: "新訂單通知",
  booking_confirmed: "訂單已確認",
  booking_cancelled: "訂單已取消",
  booking_refunded: "訂單已退款",
  booking_paid: "訂單已付款",
  test_notification: "測試通知",
  test: "測試通知",
  quick_close: "一鍵關房",
  quick_reopen: "恢復開房",
  close_all_today: "全館今日關房",
  line_test: "LINE 測試通知",
  email_test: "Email 測試通知",
  "新預約待確認": "新訂單通知",
  "新訂單待付款": "新訂單待付款",
  "LINE Pay 已付款": "LINE Pay 已付款",
  "已標記付款": "已標記付款",
  "補寄通知": "補寄通知",
};

export function notificationStatusLabel(status: string | null | undefined): string {
  const value = String(status || "").trim();
  if (!value) return "未知狀態";
  return NOTIFY_STATUS_LABELS[value] || value;
}

export function notificationStatusTone(status: string | null | undefined): string {
  if (status === "sent") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (status === "failed") return "bg-rose-50 text-rose-700 ring-rose-200";
  if (status === "skipped_missing_env") return "bg-amber-50 text-amber-700 ring-amber-200";
  if (status === "simulated") return "bg-sky-50 text-sky-700 ring-sky-200";
  if (status === "pending") return "bg-amber-50 text-amber-700 ring-amber-200";
  return "bg-slate-100 text-slate-600 ring-slate-200";
}

export function notificationEventLabel(eventType: string | null | undefined): string {
  const raw = String(eventType || "").trim();
  if (!raw) return "通知事件";
  if (NOTIFY_EVENT_LABELS[raw]) return NOTIFY_EVENT_LABELS[raw];

  let channel = "";
  let rest = raw;
  if (raw.startsWith("email_")) {
    channel = "Email";
    rest = raw.slice("email_".length);
  } else if (raw.startsWith("line_")) {
    channel = "LINE";
    rest = raw.slice("line_".length);
  }

  const mapped = NOTIFY_EVENT_LABELS[rest] || rest.replace(/_/g, " ").trim() || raw;
  return channel ? `${channel} · ${mapped}` : mapped;
}

export function passwordStrength(password: string): { score: number; label: string } {
  let score = 0;
  if (password.length >= 10) score += 1;
  if (password.length >= 14) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (score <= 1) return { score, label: "強度不足，請至少 10 碼並混合英文與數字" };
  if (score <= 3) return { score, label: "強度普通，建議再加入大小寫或符號" };
  return { score, label: "強度良好" };
}
