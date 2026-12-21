import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import MerchantComplianceNotice from "@/components/MerchantComplianceNotice";
import { HOTEL_NAME } from "@/lib/hotel-contact";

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

  const { data: rooms } = trpc.roomTypes.list.useQuery();
  const { data: payMode } = trpc.bookings.paymentMode.useQuery();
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
    if (cancelled && orderId) {
      cancelCheckout.mutate({ orderId });
      toast.message("已取消付款，線上配額將自動釋放");
    }
  }, []);

  const selectedRoom = useMemo(
    () => rooms?.find(room => String(room.id) === roomTypeId),
    [rooms, roomTypeId],
  );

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
      if (!result?.paymentUrl) {
        throw new Error("尚未取得付款連結");
      }
      window.location.href = result.paymentUrl;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "訂房失敗，請稍後再試");
    }
  };

  return (
    <div className="min-h-screen bg-[#0B162C] text-white">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <p className="text-[#C8A464] tracking-[0.3em] text-xs mb-2">DIRECT BOOKING</p>
        <h1 className="text-3xl md:text-4xl font-bold text-[#D4AF37] mb-2">{HOTEL_NAME} 線上訂房</h1>
        <p className="text-slate-300 mb-6">選擇日期與房型後，使用 LINE Pay 完成付款即可保留線上配額。未付款訂單將於 15 分鐘後自動釋放。</p>
        {payMode?.mock && (
          <div className="mb-6 rounded-lg border border-amber-400/50 bg-amber-500/10 px-4 py-3 text-amber-100">
            測試模擬模式（尚未設定正式 LINE Pay 金鑰）
          </div>
        )}

        <form onSubmit={handlePay} className="grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
          <div className="rounded-2xl border border-[#C8A464]/30 bg-[#132238] p-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm">
                入住日期
                <input type="date" min={todayTaipei()} value={checkInDate} onChange={e => setCheckInDate(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" />
              </label>
              <label className="block text-sm">
                退房日期
                <input type="date" min={addDays(checkInDate, 1)} value={checkOutDate} onChange={e => setCheckOutDate(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" />
              </label>
            </div>

            <label className="block text-sm">
              房型
              <select value={roomTypeId} onChange={e => setRoomTypeId(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2">
                <option value="">請選擇房型</option>
                {rooms?.map(room => (
                  <option key={room.id} value={room.id}>{room.name}</option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              間數
              <select value={quantity} onChange={e => setQuantity(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2">
                {[1, 2, 3].map(num => <option key={num} value={num}>{num} 間</option>)}
              </select>
            </label>

            {quoteQuery.data && (
              <div className={`rounded-lg px-4 py-3 text-sm ${quoteQuery.data.bookable ? "bg-emerald-500/15 text-emerald-200" : "bg-red-500/15 text-red-200"}`}>
                剩餘線上配額 {quoteQuery.data.remaining} 間
                {quoteQuery.data.bookable ? "，可繼續付款。" : "，目前無法線上預訂。"}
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
                <input type="time" value={arrivalTime} onChange={e => setArrivalTime(e.target.value)} className="mt-1 w-full rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" />
              </label>
            </div>

            <label className="block text-sm">
              備註（大型車／加人需求）
              <textarea value={specialRequests} onChange={e => setSpecialRequests(e.target.value)} className="mt-1 w-full min-h-24 rounded-md bg-[#0B162C] border border-[#C8A464]/30 px-3 py-2" placeholder="例如：大型車預約、加人需求" />
            </label>
          </div>

          <aside className="rounded-2xl border border-[#C8A464]/30 bg-[#132238] p-5 h-fit">
            <h2 className="text-xl font-bold text-[#D4AF37] mb-4">結帳明細</h2>
            <div className="space-y-2 text-sm text-slate-200">
              <p>房型：{selectedRoom?.name || "尚未選擇"}</p>
              <p>日期：{checkInDate} → {checkOutDate}</p>
              <p>晚數：{quoteQuery.data?.nights || 0} 晚</p>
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
              {createBooking.isPending ? "正在建立付款…" : "使用 LINE Pay 付款"}
            </button>
            <p className="mt-3 text-xs text-slate-400">付款完成後，櫃檯將收到訂單通知並登錄現場系統留房。</p>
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
