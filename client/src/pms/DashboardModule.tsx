import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import BookingDrawer from "./BookingDrawer";
import {
  bookingBucket,
  bookingStatusLabel,
  bookingStatusTone,
  confirmationCode,
  money,
  parseJsonList,
  taipeiToday,
  toDateStr,
} from "./lib";
import { EmptyState, PmsCard, StatusPill, Toggle } from "./ui";

type BookingRow = {
  id: number;
  roomTypeId: number;
  guestName: string;
  guestPhone: string;
  checkInDate: string | Date;
  checkOutDate: string | Date;
  status: string;
  totalPrice: string | number;
  confirmationCode?: string | null;
  quantity?: number | null;
};

export default function DashboardModule({
  onOpenPending,
}: {
  onOpenPending: () => void;
}) {
  const today = taipeiToday();
  const bookingsQuery = trpc.bookings.list.useQuery();
  const roomsQuery = trpc.roomTypes.listAdmin.useQuery();
  const calendarQuery = trpc.roomAvailability.getCalendar.useQuery({ startDate: today, days: 7 });
  const utils = trpc.useUtils();
  const [selected, setSelected] = useState<BookingRow | null>(null);
  const [tab, setTab] = useState<"arrivals" | "departures" | "pending">("arrivals");
  const [confirmCloseAll, setConfirmCloseAll] = useState(false);

  const refreshQuota = async () => {
    await Promise.all([
      calendarQuery.refetch(),
      utils.roomAvailability.getQuickClose.invalidate(),
    ]);
  };

  const toggle = trpc.roomAvailability.quickToggle.useMutation({
    onSuccess: async (_result, vars) => {
      toast.success(vars.close ? "已關房" : "已開房");
      await refreshQuota();
    },
    onError: error => toast.error(error.message),
  });
  const updateQuota = trpc.roomAvailability.updateMaxSalesQuantity.useMutation({
    onSuccess: async () => {
      toast.success("今晚配額已更新");
      await refreshQuota();
    },
    onError: error => toast.error(error.message),
  });
  const closeAll = trpc.roomAvailability.closeAllToday.useMutation({
    onSuccess: async () => {
      toast.success("全館今日已關房");
      setConfirmCloseAll(false);
      await refreshQuota();
    },
    onError: error => toast.error(error.message),
  });

  const roomName = (id: number) => roomsQuery.data?.find(room => room.id === id)?.name || `房型 #${id}`;
  const bookings = (bookingsQuery.data || []) as BookingRow[];

  const arrivals = bookings.filter(item => toDateStr(item.checkInDate) === today && bookingBucket(item.status) !== "cancelled");
  const departures = bookings.filter(item => toDateStr(item.checkOutDate) === today && bookingBucket(item.status) !== "cancelled");
  const pending = bookings.filter(item => bookingBucket(item.status) === "pending");

  const tonightRooms = useMemo(() => {
    return (calendarQuery.data?.rooms || []).filter(room => room.isActive);
  }, [calendarQuery.data]);

  const remainingTonight = tonightRooms.reduce((sum, room) => {
    const cell = room.dates.find(item => item.date === today);
    return sum + (cell?.remaining ?? room.defaultQuota);
  }, 0);

  const list = tab === "arrivals" ? arrivals : tab === "departures" ? departures : pending.slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-slate-900">今日營運總覽</h2>
        <p className="mt-1 text-sm text-slate-500">掌握今晚房態、待確認訂單與進出狀況。</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="今日入住" value={arrivals.length} onClick={() => setTab("arrivals")} />
        <Kpi label="今日退房" value={departures.length} onClick={() => setTab("departures")} />
        <Kpi
          label="待確認訂單"
          value={pending.length}
          highlight={pending.length > 0}
          onClick={onOpenPending}
        />
        <Kpi label="今晚總剩餘空房數" value={remainingTonight} />
      </div>

      <PmsCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">今晚房態快控</h3>
            <p className="text-sm text-slate-500">一鍵開房／關房，並可即時調整今晚配額。</p>
          </div>
          <button
            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500"
            onClick={() => setConfirmCloseAll(true)}
          >
            全館今日一鍵滿房
          </button>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tonightRooms.map(room => {
            const cell = room.dates.find(item => item.date === today);
            const remaining = cell?.remaining ?? room.defaultQuota;
            const quota = cell?.maxSalesQuantity ?? room.defaultQuota;
            const booked = cell?.bookedQuantity ?? 0;
            const open = cell?.isAvailable ?? true;
            const cover = parseJsonList(room.images)[0];
            return (
              <article key={room.roomTypeId} className="rounded-2xl border border-slate-200 p-4">
                <div className="flex gap-3">
                  <div className="h-16 w-20 overflow-hidden rounded-xl bg-slate-100">
                    {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900">{room.roomName}</p>
                    <p className="text-sm text-slate-500">今晚 {money(isWeekendPrice(today) ? room.weekendPrice : room.weekdayPrice)}</p>
                    <p className="text-sm text-slate-600">剩餘 {remaining} / {quota}</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <Toggle
                    checked={open}
                    label={open ? "開房" : "關房"}
                    onChange={next => toggle.mutate({ roomTypeId: room.roomTypeId, date: today, close: !next })}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      className="h-9 w-9 rounded-xl border border-slate-200 text-lg font-semibold text-slate-700"
                      disabled={updateQuota.isPending || quota <= booked}
                      onClick={() => updateQuota.mutate({ roomTypeId: room.roomTypeId, date: today, maxSalesQuantity: quota - 1 })}
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-sm font-semibold">{quota}</span>
                    <button
                      className="h-9 w-9 rounded-xl border border-slate-200 text-lg font-semibold text-slate-700"
                      disabled={updateQuota.isPending || quota >= 50}
                      onClick={() => updateQuota.mutate({ roomTypeId: room.roomTypeId, date: today, maxSalesQuantity: quota + 1 })}
                    >
                      ＋
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {!tonightRooms.length ? <EmptyState text="目前沒有上架中的房型" /> : null}
      </PmsCard>

      <PmsCard className="p-5">
        <div className="mb-4 flex flex-wrap gap-2">
          {[
            ["arrivals", `今日預計入住 ${arrivals.length}`],
            ["departures", `今日退房 ${departures.length}`],
            ["pending", `最新待確認 ${pending.length}`],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id as typeof tab)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${tab === id ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="space-y-2">
          {list.map(item => (
            <button
              key={item.id}
              onClick={() => setSelected(item)}
              className="flex w-full items-center justify-between rounded-2xl border border-slate-200 px-4 py-3 text-left hover:bg-slate-50"
            >
              <div>
                <p className="font-semibold text-slate-900">{item.guestName}</p>
                <p className="text-sm text-slate-500">{roomName(item.roomTypeId)} · {confirmationCode(item)}</p>
              </div>
              <StatusPill className={bookingStatusTone(item.status)}>{bookingStatusLabel(item.status)}</StatusPill>
            </button>
          ))}
          {!list.length ? <EmptyState text="目前沒有符合的訂單" /> : null}
        </div>
      </PmsCard>

      {selected ? (
        <BookingDrawer
          booking={selected}
          roomName={roomName(selected.roomTypeId)}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {confirmCloseAll ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 px-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <p className="text-lg font-semibold text-slate-900">確認全館今日滿房？</p>
            <p className="mt-2 text-sm leading-6 text-slate-600">此操作會關閉今天所有房型的線上銷售，請再次確認。</p>
            <div className="mt-5 flex justify-end gap-2">
              <button className="rounded-xl border border-slate-200 px-4 py-2 text-sm" onClick={() => setConfirmCloseAll(false)}>取消</button>
              <button
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white"
                disabled={closeAll.isPending}
                onClick={() => closeAll.mutate({ confirm: true })}
              >
                確認關房
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function isWeekendPrice(dateStr: string) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day, 4, 0, 0)).getUTCDay();
  return weekday === 5 || weekday === 6;
}

function Kpi({
  label,
  value,
  onClick,
  highlight,
}: {
  label: string;
  value: number;
  onClick?: () => void;
  highlight?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-2xl border p-4 text-left shadow-sm ${highlight ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}
    >
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-slate-900">{value}</p>
    </button>
  );
}
