import React, { useState } from "react";
import AdminGuard from "@/components/AdminGuard";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Link } from "wouter";

export default function QuickClose() {
  const [tab, setTab] = useState<"today" | "tomorrow">("today");
  const [confirmAll, setConfirmAll] = useState(false);
  const query = trpc.roomAvailability.getQuickClose.useQuery();
  const toggle = trpc.roomAvailability.quickToggle.useMutation({
    onSuccess: async () => {
      toast.success("房況已更新");
      await query.refetch();
    },
    onError: error => toast.error(error.message),
  });
  const closeAll = trpc.roomAvailability.closeAllToday.useMutation({
    onSuccess: async () => {
      toast.success("全館今日已關房");
      setConfirmAll(false);
      await query.refetch();
    },
    onError: error => toast.error(error.message),
  });

  const date = tab === "today" ? query.data?.today : query.data?.tomorrow;

  return (
    <AdminGuard>
      <div className="min-h-screen bg-[#0B162C] text-white px-4 py-5">
        <div className="mx-auto max-w-lg">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-2xl font-bold text-[#D4AF37]">櫃檯快速關房</h1>
            <Link href="/admin" className="text-sm text-[#C8A464]">後台</Link>
          </div>

          <button
            onClick={() => setConfirmAll(true)}
            className="w-full mb-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xl font-bold py-4"
          >
            全館今日一鍵滿房
          </button>

          <div className="grid grid-cols-2 gap-2 mb-4">
            <button onClick={() => setTab("today")} className={`py-3 rounded-lg font-bold ${tab === "today" ? "bg-[#C8A464] text-black" : "bg-[#132238]"}`}>今天</button>
            <button onClick={() => setTab("tomorrow")} className={`py-3 rounded-lg font-bold ${tab === "tomorrow" ? "bg-[#C8A464] text-black" : "bg-[#132238]"}`}>明天</button>
          </div>

          <div className="space-y-3">
            {query.data?.rooms.map(room => {
              const cell = tab === "today" ? room.today : room.tomorrow;
              return (
                <div key={room.roomTypeId} className="rounded-xl bg-[#132238] border border-[#C8A464]/30 p-4">
                  <div className="flex justify-between mb-3">
                    <p className="font-bold">{room.roomName}</p>
                    <p className="text-[#D4AF37]">剩餘 {cell.remaining} / {cell.maxSalesQuantity} 間</p>
                  </div>
                  <button
                    disabled={toggle.isPending || !date}
                    onClick={() => toggle.mutate({ roomTypeId: room.roomTypeId, date: date!, close: cell.isAvailable })}
                    className={`w-full rounded-lg py-4 text-lg font-bold ${cell.isAvailable ? "bg-red-600" : "bg-emerald-600"}`}
                  >
                    {cell.isAvailable ? "一鍵滿房" : "恢復開房"}
                  </button>
                </div>
              );
            })}
          </div>

          <button
            onClick={() => setConfirmAll(true)}
            className="w-full mt-5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xl font-bold py-4"
          >
            全館今日一鍵滿房
          </button>
        </div>

        {confirmAll && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center px-4">
            <div className="bg-[#132238] border border-[#C8A464] rounded-xl p-5 max-w-sm w-full">
              <p className="text-lg font-bold mb-2">確認全館今日滿房？</p>
              <p className="text-sm text-slate-300 mb-4">此操作會關閉今天所有房型的線上銷售，請再次確認。</p>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setConfirmAll(false)} className="py-3 rounded bg-slate-700">取消</button>
                <button onClick={() => closeAll.mutate({ confirm: true })} className="py-3 rounded bg-red-600 font-bold">確認關房</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminGuard>
  );
}
