import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { trpc } from "@/lib/trpc";
import BookingDrawer from "./BookingDrawer";
import {
  bookingBucket,
  bookingStatusLabel,
  bookingStatusTone,
  confirmationCode,
  money,
  toDateStr,
  type BookingBucket,
} from "./lib";
import { EmptyState, PmsCard, StatusPill, inputClass } from "./ui";

const TABS: Array<{ id: BookingBucket; label: string }> = [
  { id: "all", label: "全部" },
  { id: "pending", label: "待確認" },
  { id: "confirmed", label: "已確認" },
  { id: "checked_in", label: "已入住" },
  { id: "completed", label: "已完成" },
  { id: "cancelled", label: "已取消" },
];

export default function BookingsModule({ initialId }: { initialId?: number }) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialStatus = (params.get("status") as BookingBucket) || "all";
  const [tab, setTab] = useState<BookingBucket>(TABS.some(item => item.id === initialStatus) ? initialStatus : "all");

  useEffect(() => {
    const next = (params.get("status") as BookingBucket) || "all";
    setTab(TABS.some(item => item.id === next) ? next : "all");
  }, [search]);
  const [query, setQuery] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const bookingsQuery = trpc.bookings.list.useQuery();
  const roomsQuery = trpc.roomTypes.listAdmin.useQuery();
  const [selectedId, setSelectedId] = useState<number | null>(initialId || null);

  useEffect(() => {
    if (initialId) setSelectedId(initialId);
  }, [initialId]);

  const roomName = (id: number) => roomsQuery.data?.find(room => room.id === id)?.name || `房型 #${id}`;
  const bookings = bookingsQuery.data || [];

  const counts = useMemo(() => {
    const next: Record<BookingBucket, number> = {
      all: bookings.length,
      pending: 0,
      confirmed: 0,
      checked_in: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const booking of bookings) next[bookingBucket(booking.status)] += 1;
    return next;
  }, [bookings]);

  const filtered = bookings.filter(booking => {
    if (tab !== "all" && bookingBucket(booking.status) !== tab) return false;
    if (checkIn && toDateStr(booking.checkInDate) !== checkIn) return false;
    const haystack = [
      booking.guestName,
      booking.guestPhone,
      confirmationCode(booking),
      String(booking.id),
      roomName(booking.roomTypeId),
    ].join(" ").toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });

  const selected = bookings.find(item => item.id === selectedId) || null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold text-slate-900">訂單管理</h2>
        <p className="mt-1 text-sm text-slate-500">搜尋住客、確認訂單，並在右側抽屜完成入住作業。</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map(item => (
          <button
            key={item.id}
            onClick={() => {
              setTab(item.id);
              setLocation(item.id === "all" ? "/admin/bookings" : `/admin/bookings?status=${item.id}`);
            }}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${tab === item.id ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
          >
            {item.label} {counts[item.id]}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_180px]">
        <input
          className={inputClass}
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="搜尋姓名、電話、訂單編號或房型"
        />
        <input type="date" className={inputClass} value={checkIn} onChange={event => setCheckIn(event.target.value)} />
      </div>

      <PmsCard className="hidden overflow-hidden md:block">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">住客</th>
              <th className="px-4 py-3 font-medium">入住</th>
              <th className="px-4 py-3 font-medium">房型</th>
              <th className="px-4 py-3 font-medium">金額</th>
              <th className="px-4 py-3 font-medium">狀態</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(booking => (
              <tr
                key={booking.id}
                className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                onClick={() => setSelectedId(booking.id)}
              >
                <td className="px-4 py-3">
                  <p className="font-semibold text-slate-900">{booking.guestName}</p>
                  <p className="text-xs text-slate-500">{confirmationCode(booking)} · {booking.guestPhone}</p>
                </td>
                <td className="px-4 py-3 text-slate-600">{toDateStr(booking.checkInDate)} → {toDateStr(booking.checkOutDate)}</td>
                <td className="px-4 py-3 text-slate-600">{roomName(booking.roomTypeId)}</td>
                <td className="px-4 py-3 font-medium text-slate-900">{money(booking.totalPrice)}</td>
                <td className="px-4 py-3">
                  <StatusPill className={bookingStatusTone(booking.status)}>{bookingStatusLabel(booking.status)}</StatusPill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length ? <div className="p-4"><EmptyState text="沒有符合條件的訂單" /></div> : null}
      </PmsCard>

      <div className="space-y-2 md:hidden">
        {filtered.map(booking => (
          <button
            key={booking.id}
            onClick={() => setSelectedId(booking.id)}
            className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900">{booking.guestName}</p>
                <p className="text-sm text-slate-500">{roomName(booking.roomTypeId)}</p>
                <p className="text-sm text-slate-500">{toDateStr(booking.checkInDate)} 入住</p>
              </div>
              <StatusPill className={bookingStatusTone(booking.status)}>{bookingStatusLabel(booking.status)}</StatusPill>
            </div>
          </button>
        ))}
        {!filtered.length ? <EmptyState text="沒有符合條件的訂單" /> : null}
      </div>

      {selected ? (
        <BookingDrawer
          booking={selected}
          roomName={roomName(selected.roomTypeId)}
          onClose={() => {
            setSelectedId(null);
            if (initialId) setLocation("/admin/bookings");
          }}
        />
      ) : selectedId && !bookingsQuery.isLoading ? (
        <p className="text-sm text-rose-600">找不到這筆訂單，可能已刪除或尚未載入完成。</p>
      ) : null}
    </div>
  );
}
