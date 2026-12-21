import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { BedDouble } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import MerchantComplianceNotice from "@/components/MerchantComplianceNotice";
import { HOTEL_LINE_ID, HOTEL_LINE_MESSAGE_URL, HOTEL_NAME } from "@/lib/hotel-contact";

function todayTaipei() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
}

function addDays(dateStr: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return todayTaipei();
  const [y, m, d] = dateStr.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  if (Number.isNaN(next.getTime())) return todayTaipei();
  return next.toISOString().slice(0, 10);
}

function nightCount(checkIn: string, checkOut: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return 0;
  const [inYear, inMonth, inDay] = checkIn.split("-").map(Number);
  const [outYear, outMonth, outDay] = checkOut.split("-").map(Number);
  const start = Date.UTC(inYear, inMonth - 1, inDay);
  const end = Date.UTC(outYear, outMonth - 1, outDay);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

function firstRoomImage(images: string | null | undefined): string | null {
  if (!images || images.trim() === "") return null;
  const trimmed = images.trim();
  if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) {
    return trimmed.startsWith("http") || trimmed.startsWith("/") ? trimmed : null;
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed) && typeof parsed[0] === "string" && parsed[0]) return parsed[0];
  } catch {
    return null;
  }
  return null;
}

function formatPrice(value: string | number | null | undefined) {
  const amount = Math.round(Number(value) || 0);
  return `NT$ ${amount.toLocaleString("zh-TW")}`;
}

export default function Book() {
  const [, navigate] = useLocation();
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const [roomTypeId, setRoomTypeId] = useState(params.get("roomId") || "");
  const [checkInDate, setCheckInDate] = useState(todayTaipei());
  const [checkOutDate, setCheckOutDate] = useState(addDays(todayTaipei(), 1));
  const [quantity, setQuantity] = useState("1");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [arrivalTime, setArrivalTime] = useState("18:00");
  const [specialRequests, setSpecialRequests] = useState("");
  const [lineConfirm, setLineConfirm] = useState<null | {
    confirmationCode: string;
    roomName: string;
    checkInDate: string;
    checkOutDate: string;
    total: number;
    guestName: string;
  }>(null);

  const { data: rooms, isError: roomsError, isLoading: roomsLoading } = trpc.roomTypes.list.useQuery();
  const { data: payMode } = trpc.bookings.paymentMode.useQuery(undefined, { retry: 1 });
  const quoteQuery = trpc.bookings.quote.useQuery(
    {
      roomTypeId: Number(roomTypeId),
      checkInDate,
      checkOutDate,
      quantity: Number(quantity) || 1,
    },
    { enabled: Boolean(roomTypeId && checkInDate && checkOutDate && checkOutDate > checkInDate) },
  );
  const createBooking = trpc.bookings.create.useMutation();
  const cancelCheckout = trpc.bookings.cancelCheckout.useMutation();

  useEffect(() => {
    const cancelled = params.get("cancelled");
    const orderId = params.get("orderId");
    const checkoutToken = params.get("token") || "";
    if (cancelled && orderId && checkoutToken) {
      cancelCheckout.mutate({ orderId, checkoutToken });
      toast.message("已取消付款，線上配額將自動釋放");
    }
  }, []);

  useEffect(() => {
    if (roomTypeId || !rooms?.length) return;
    const firstAvailable = rooms.find(room => room.isAvailable !== false) ?? rooms[0];
    if (firstAvailable) setRoomTypeId(String(firstAvailable.id));
  }, [rooms, roomTypeId]);

  const selectedRoom = useMemo(
    () => rooms?.find(room => String(room.id) === roomTypeId),
    [rooms, roomTypeId],
  );
  const computedNights = nightCount(checkInDate, checkOutDate);
  const nights = quoteQuery.data?.nights ?? computedNights;

  const handlePay = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!roomTypeId) return toast.error("請選擇房型");
    if (!guestName.trim()) return toast.error("請填寫住客姓名");
    if (!guestPhone.trim()) return toast.error("請填寫聯絡電話");
    if (checkOutDate <= checkInDate) return toast.error("退房日期必須晚於入住日期");
    if (quoteQuery.data && !quoteQuery.data.bookable) return toast.error("所選日期線上配額不足或已關房");

    try {
      const result = await createBooking.mutateAsync({
        roomTypeId: Number(roomTypeId),
        guestName: guestName.trim(),
        guestPhone: guestPhone.trim(),
        guestEmail: guestEmail.trim(),
        checkInDate,
        checkOutDate,
        quantity: Number(quantity) || 1,
        numberOfGuests: selectedRoom?.capacity || 2,
        arrivalTime,
        specialRequests: specialRequests.trim() || undefined,
        bookingMode: "overnight",
      });
      if (result?.mode === "line_confirm" || payMode?.lineConfirm) {
        setLineConfirm({
          confirmationCode: result.confirmationCode,
          roomName: result.roomName || selectedRoom?.name || "",
          checkInDate,
          checkOutDate,
          total: result.total,
          guestName: guestName.trim(),
        });
        return;
      }
      if (!result?.paymentUrl) {
        throw new Error("尚未取得付款連結");
      }
      window.location.href = result.paymentUrl;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "訂房失敗，請稍後再試");
    }
  };

  if (lineConfirm) {
    const lineText = [
      `您好，我要確認歐堡訂房`,
      `訂房編號：${lineConfirm.confirmationCode}`,
      `姓名：${lineConfirm.guestName}`,
      `房型：${lineConfirm.roomName}`,
      `入住：${lineConfirm.checkInDate} → ${lineConfirm.checkOutDate}`,
      `金額：NT$ ${Math.round(lineConfirm.total).toLocaleString("zh-TW")}`,
    ].join("\n");
    const lineHref = `${HOTEL_LINE_MESSAGE_URL}?${encodeURIComponent(lineText)}`;
    return (
      <div className="min-h-screen bg-[#0B162C] text-white px-4 py-10">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#C8A464]/40 bg-[#132238] p-6">
          <p className="text-[#C8A464] tracking-[0.3em] text-xs mb-2">BOOKING RECEIVED</p>
          <h1 className="text-3xl font-bold text-[#D4AF37] mb-4">預約已送出</h1>
          <div className="space-y-2 text-slate-100 mb-6">
            <p>訂房編號：<span className="text-[#D4AF37] font-bold">{lineConfirm.confirmationCode}</span></p>
            <p>房型：{lineConfirm.roomName}</p>
            <p>入住／退房：{lineConfirm.checkInDate} → {lineConfirm.checkOutDate}</p>
            <p>金額：NT$ {Math.round(lineConfirm.total).toLocaleString("zh-TW")}</p>
          </div>
          <a
            href={lineHref}
            target="_blank"
            rel="noopener noreferrer"
            className="block w-full rounded-md bg-[#00C300] hover:bg-[#00b300] text-white font-bold py-3 text-center"
          >
            開啟 LINE {HOTEL_LINE_ID} 傳送訂房編號
          </a>
          <button type="button" onClick={() => navigate("/")} className="mt-4 w-full text-sm text-[#C8A464] underline">
            返回首頁
          </button>
          <MerchantComplianceNotice />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B162C] text-white">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <p className="text-[#C8A464] tracking-[0.3em] text-xs mb-2">DIRECT BOOKING</p>
        <h1 className="text-3xl md:text-4xl font-bold text-[#D4AF37] mb-2 leading-tight">
          <span className="block">{HOTEL_NAME}</span>
          <span className="block">線上即時訂房</span>
        </h1>
        <p className="text-slate-300 mb-6">
          {payMode?.lineConfirm
            ? "選擇日期與房型後送出預約，系統會立即保留線上配額並通知櫃檯。請再用 LINE 傳送訂房編號完成確認。"
            : "選擇日期與房型後，使用 LINE Pay 完成付款即可保留線上配額。未付款訂單將於 15 分鐘後自動釋放。"}
        </p>
        {payMode?.mock && (
          <div className="mb-6 rounded-lg border border-amber-400/50 bg-amber-500/10 px-4 py-3 text-amber-100">
            本機測試模擬模式（正式站不會出現模擬付款）
          </div>
        )}
        {payMode?.lineConfirm && (
          <div className="mb-6 rounded-lg border border-[#C8A464]/50 bg-[#C8A464]/10 px-4 py-3 text-[#F3E6C4]">
            目前尚未啟用 LINE Pay 線上刷卡。送出預約後，請用官方 LINE {HOTEL_LINE_ID} 確認訂房。
          </div>
        )}

        <form onSubmit={handlePay} className="grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
          <div className="rounded-2xl border border-[#C8A464]/30 bg-[#132238] p-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm">
                入住日期
                <input type="date" min={todayTaipei()} value={checkInDate} onChange={e => setCheckInDate(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2 [color-scheme:dark]" />
              </label>
              <label className="block text-sm">
                退房日期
                <input type="date" min={addDays(checkInDate, 1)} value={checkOutDate} onChange={e => setCheckOutDate(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2 [color-scheme:dark]" />
              </label>
            </div>

            <fieldset className="block text-sm">
              <legend className="mb-2">房型</legend>
              <div className="grid gap-2">
                {roomsError && (
                  <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">房型資料暫時無法載入，請稍後再試或改以 LINE 聯繫櫃檯。</p>
                )}
                {roomsLoading && (
                  <p className="rounded-lg bg-white/5 px-3 py-2 text-sm text-slate-300">正在載入可訂房型…</p>
                )}
                {!roomsError && !roomsLoading && !rooms?.length && (
                  <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-100">目前沒有可線上預訂的房型。</p>
                )}
                {rooms?.map(room => {
                  const selected = String(room.id) === roomTypeId;
                  const thumbnail = firstRoomImage(room.images);
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setRoomTypeId(String(room.id))}
                      aria-pressed={selected}
                      className={`flex w-full items-stretch gap-3 rounded-xl border p-2 text-left transition ${
                        selected
                          ? "border-[#C8A464] bg-[#C8A464]/10 ring-1 ring-[#C8A464]"
                          : "border-[#C8A464]/30 bg-[#0B162C] hover:border-[#C8A464]/70"
                      }`}
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[#0B162C] border border-[#C8A464]/30">
                        {thumbnail ? (
                          <img src={thumbnail} alt={room.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-[#0B162C] text-[#C8A464]">
                            <BedDouble className="h-5 w-5" />
                            <span className="text-[10px] leading-none tracking-wide">房型</span>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 py-0.5">
                        <p className="truncate font-semibold text-[#D4AF37]">{room.name}</p>
                        <p className="text-xs text-slate-300">可住 {room.capacity || 2} 人</p>
                        <p className="mt-1 text-xs text-slate-200">
                          平日 {formatPrice(room.price)}
                          <span className="mx-1 text-slate-500">·</span>
                          假日 {formatPrice(room.weekendPrice || room.price)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <label className="block text-sm">
              間數
              <select value={quantity} onChange={e => setQuantity(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2">
                {[1, 2, 3].map(num => <option key={num} value={num}>{num} 間</option>)}
              </select>
            </label>

            {quoteQuery.data && (
              <div className={`rounded-lg px-4 py-3 text-sm ${quoteQuery.data.bookable ? "bg-emerald-500/15 text-emerald-200" : "bg-red-500/15 text-red-200"}`}>
                剩餘線上配額 {quoteQuery.data.remaining} 間
                {quoteQuery.data.bookable
                  ? (payMode?.lineConfirm ? "，可繼續送出預約。" : "，可繼續付款。")
                  : "，目前無法線上預訂。"}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm">
                住客姓名
                <input value={guestName} onChange={e => setGuestName(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" />
              </label>
              <label className="block text-sm">
                聯絡電話
                <input value={guestPhone} onChange={e => setGuestPhone(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" />
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm">
                電子郵件（選填）
                <input type="email" value={guestEmail} onChange={e => setGuestEmail(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" />
              </label>
              <label className="block text-sm">
                預計到店時間
                <input type="time" value={arrivalTime} onChange={e => setArrivalTime(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2 [color-scheme:dark]" />
              </label>
            </div>

            <label className="block text-sm">
              備註（大型車／加人需求）
              <textarea value={specialRequests} onChange={e => setSpecialRequests(e.target.value)} className="mt-1 w-full min-h-24 rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" placeholder="例如：大型車預約、加人需求" />
            </label>
          </div>

          <aside className="rounded-2xl border border-[#C8A464]/30 bg-[#132238] p-5 h-fit">
            <h2 className="text-xl font-bold text-[#D4AF37] mb-4">{payMode?.lineConfirm ? "預約明細" : "結帳明細"}</h2>
            <div className="space-y-2 text-sm text-slate-200">
              <p>房型：{selectedRoom?.name || "尚未選擇"}</p>
              <p>日期：{checkInDate} → {checkOutDate}</p>
              <p>晚數：{nights} 晚</p>
              <p>間數：{quantity} 間</p>
              {quoteQuery.data?.nightly?.map(item => (
                <p key={item.date}>{item.date}：NT$ {Math.round(item.rate).toLocaleString("zh-TW")}</p>
              ))}
            </div>
            <p className="mt-4 text-2xl font-bold text-[#D4AF37]">
              NT$ {Math.round(quoteQuery.data?.total || 0).toLocaleString("zh-TW")}
            </p>
            <button
              type="submit"
              disabled={createBooking.isPending || !quoteQuery.data?.bookable}
              className="mt-5 w-full rounded-md bg-[#00C300] hover:bg-[#00b300] disabled:opacity-50 text-white font-bold py-3 text-lg shadow-lg"
            >
              {createBooking.isPending
                ? "正在送出訂房…"
                : payMode?.lineConfirm
                  ? "送出預約並用 LINE 確認"
                  : "使用 LINE Pay 付款"}
            </button>
            <p className="mt-3 text-xs text-slate-400">
              {payMode?.lineConfirm
                ? "送出後，櫃檯會立刻收到 LINE 與 Email 通知。請再用官方 LINE 傳送訂房編號完成確認。"
                : "付款完成後，櫃檯將收到訂單通知並登錄現場系統留房。"}
            </p>
            <button type="button" onClick={() => navigate("/rooms")} className="mt-3 w-full text-sm text-[#C8A464] underline">
              返回房型介紹
            </button>
          </aside>
        </form>

        <MerchantComplianceNotice />
      </div>
    </div>
  );
}
