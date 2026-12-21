import React, { useMemo, useState } from "react";
import AdminGuard from "@/components/AdminGuard";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Link } from "wouter";

function todayTaipei() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
}

function addDays(dateStr: string, days: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function cellTone(remaining: number, max: number, open: boolean) {
  if (!open || remaining <= 0) return "bg-red-700 text-white";
  if (remaining < max && remaining <= Math.max(1, Math.floor(max / 3))) return "bg-amber-500 text-black";
  return "bg-emerald-600 text-white";
}

export default function QuotaCalendar() {
  const [startDate, setStartDate] = useState(todayTaipei());
  const [days, setDays] = useState(7);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [maxSalesQuantity, setMaxSalesQuantity] = useState("2");
  const [weekdayPrice, setWeekdayPrice] = useState("");
  const [weekendPrice, setWeekendPrice] = useState("");
  const [holidayOverride, setHolidayOverride] = useState<"auto" | "holiday" | "weekday">("auto");
  const [isAvailable, setIsAvailable] = useState(true);
  const [reason, setReason] = useState("");

  const calendar = trpc.roomAvailability.getCalendar.useQuery({ startDate, days });
  const batchUpdate = trpc.roomAvailability.batchUpdate.useMutation({
    onSuccess: async () => {
      toast.success("配額已更新");
      await calendar.refetch();
    },
    onError: error => toast.error(error.message),
  });

  const dates = useMemo(() => Array.from({ length: days }, (_, i) => addDays(startDate, i)), [startDate, days]);

  const toggleDate = (roomTypeId: number, date: string) => {
    setSelectedRoomId(roomTypeId);
    setSelectedDates(prev => prev.includes(date) && selectedRoomId === roomTypeId ? prev.filter(item => item !== date) : [...(selectedRoomId === roomTypeId ? prev : []), date]);
  };

  return (
    <AdminGuard>
      <div className="min-h-screen bg-[#0B162C] text-white px-4 py-6">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="text-2xl font-bold text-[#D4AF37]">線上配額日曆</h1>
              <p className="text-sm text-slate-300">綠＝可售、琥珀＝偏低、紅＝滿房或關房</p>
            </div>
            <div className="flex gap-2">
              <Link href="/admin" className="px-3 py-2 border border-[#C8A464] rounded">返回後台</Link>
              <Link href="/admin/quick-close" className="px-3 py-2 bg-[#C8A464] text-black rounded font-bold">櫃檯快速關房</Link>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <button className="px-3 py-2 bg-[#132238] rounded" onClick={() => setStartDate(addDays(startDate, -days))}>上一段</button>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="bg-[#132238] px-3 py-2 rounded" />
            <button className="px-3 py-2 bg-[#132238] rounded" onClick={() => setStartDate(addDays(startDate, days))}>下一段</button>
            {[7, 14, 30].map(value => (
              <button key={value} onClick={() => setDays(value)} className={`px-3 py-2 rounded ${days === value ? "bg-[#C8A464] text-black" : "bg-[#132238]"}`}>
                {value === 30 ? "月" : `${value} 日`}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#C8A464]/30">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-[#132238]">
                  <th className="p-2 text-left">房型</th>
                  {dates.map(date => <th key={date} className="p-2">{date.slice(5)}</th>)}
                </tr>
              </thead>
              <tbody>
                {calendar.data?.rooms.map(room => (
                  <tr key={room.roomTypeId} className="border-t border-white/10">
                    <td className="p-2 whitespace-nowrap">{room.roomName}</td>
                    {dates.map(date => {
                      const cell = room.dates.find(item => item.date === date);
                      const remaining = cell?.remaining ?? room.defaultQuota;
                      const max = cell?.maxSalesQuantity ?? room.defaultQuota;
                      const open = cell?.isAvailable ?? true;
                      const selected = selectedRoomId === room.roomTypeId && selectedDates.includes(date);
                      return (
                        <td key={date} className="p-1">
                          <button
                            onClick={() => toggleDate(room.roomTypeId, date)}
                            className={`w-full rounded px-2 py-2 ${cellTone(remaining, max, open)} ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
                          >
                            {remaining}/{max}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 rounded-xl bg-[#132238] p-4 grid gap-3 md:grid-cols-3">
            <p className="md:col-span-3 text-sm text-slate-300">已選房型 #{selectedRoomId || "—"}，日期 {selectedDates.join("、") || "尚未選擇"}。可點同一列多日後批次更新。</p>
            <label className="text-sm">線上配額<input value={maxSalesQuantity} onChange={e => setMaxSalesQuantity(e.target.value)} className="mt-1 w-full bg-[#0B162C] px-3 py-2 rounded" /></label>
            <label className="text-sm">平日價<input value={weekdayPrice} onChange={e => setWeekdayPrice(e.target.value)} className="mt-1 w-full bg-[#0B162C] px-3 py-2 rounded" /></label>
            <label className="text-sm">假日價<input value={weekendPrice} onChange={e => setWeekendPrice(e.target.value)} className="mt-1 w-full bg-[#0B162C] px-3 py-2 rounded" /></label>
            <label className="text-sm">假日覆寫
              <select value={holidayOverride} onChange={e => setHolidayOverride(e.target.value as typeof holidayOverride)} className="mt-1 w-full bg-[#0B162C] px-3 py-2 rounded">
                <option value="auto">自動（週五六為假日價）</option>
                <option value="holiday">強制假日價</option>
                <option value="weekday">強制平日價</option>
              </select>
            </label>
            <label className="text-sm flex items-center gap-2 mt-6">
              <input type="checkbox" checked={isAvailable} onChange={e => setIsAvailable(e.target.checked)} />
              開放線上銷售
            </label>
            <label className="text-sm">原因<input value={reason} onChange={e => setReason(e.target.value)} className="mt-1 w-full bg-[#0B162C] px-3 py-2 rounded" /></label>
            <button
              className="md:col-span-3 bg-[#C8A464] text-black font-bold py-3 rounded"
              disabled={!selectedRoomId || selectedDates.length === 0 || batchUpdate.isPending}
              onClick={() => batchUpdate.mutate({
                roomTypeIds: [selectedRoomId!],
                dates: selectedDates,
                maxSalesQuantity: Number(maxSalesQuantity),
                weekdayPrice: weekdayPrice ? Number(weekdayPrice) : undefined,
                weekendPrice: weekendPrice ? Number(weekendPrice) : undefined,
                isHolidayOverride: holidayOverride === "auto" ? null : holidayOverride === "holiday",
                isAvailable,
                reason: reason || undefined,
              })}
            >
              批次更新所選日期
            </button>
          </div>
        </div>
      </div>
    </AdminGuard>
  );
}
