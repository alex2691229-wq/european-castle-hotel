import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import {
  bookingBucket,
  bookingStatusLabel,
  bookingStatusTone,
  confirmationCode,
  lineConfirmMessage,
  money,
  nightCount,
  notificationEventLabel,
  notificationStatusLabel,
  toDateStr,
} from "./lib";
import { Drawer, Modal, PmsButton, StatusPill } from "./ui";

type BookingRow = {
  id: number;
  roomTypeId: number;
  guestName: string;
  guestEmail?: string | null;
  guestPhone: string;
  checkInDate: string | Date;
  checkOutDate: string | Date;
  numberOfGuests?: number | null;
  totalPrice: string | number;
  specialRequests?: string | null;
  status: string;
  paymentStatus?: string | null;
  bookingMode?: string | null;
  arrivalTime?: string | null;
  quantity?: number | null;
  confirmationCode?: string | null;
  source?: string | null;
};

export default function BookingDrawer({
  booking,
  roomName,
  onClose,
}: {
  booking: BookingRow | null;
  roomName: string;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const logs = trpc.notifications.list.useQuery({ limit: 50 }, { enabled: Boolean(booking) });
  const paymentMode = trpc.bookings.paymentMode.useQuery(undefined, { enabled: Boolean(booking) });
  const [cancelOpen, setCancelOpen] = useState(false);

  const refresh = async () => {
    await Promise.all([
      utils.bookings.list.invalidate(),
      utils.bookings.getById.invalidate(),
      utils.notifications.list.invalidate(),
    ]);
  };

  const confirmBooking = trpc.bookings.confirmBooking.useMutation({
    onSuccess: async () => {
      toast.success("訂單已確認");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });
  const checkIn = trpc.bookings.markCheckedIn.useMutation({
    onSuccess: async () => {
      toast.success("已辦理入住");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });
  const checkout = trpc.bookings.completeCheckout.useMutation({
    onSuccess: async () => {
      toast.success("已完成退房");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });
  const cancel = trpc.bookings.cancel.useMutation({
    onSuccess: async () => {
      toast.success("訂單已取消，配額已自動歸還");
      setCancelOpen(false);
      await refresh();
    },
    onError: error => toast.error(error.message),
  });
  const resend = trpc.bookings.sendEmail.useMutation({
    onSuccess: async () => {
      toast.success("已重新送出通知");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const relatedLogs = useMemo(() => {
    if (!booking) return [];
    return (logs.data || []).filter(log => log.bookingId === booking.id).slice(0, 8);
  }, [booking, logs.data]);

  if (!booking) return null;

  const checkInDate = toDateStr(booking.checkInDate);
  const checkOutDate = toDateStr(booking.checkOutDate);
  const nights = nightCount(checkInDate, checkOutDate);
  const code = confirmationCode(booking);
  const bucket = bookingBucket(booking.status);
  const busy = confirmBooking.isPending || checkIn.isPending || checkout.isPending || cancel.isPending || resend.isPending;

  const copyConfirm = async () => {
    const text = lineConfirmMessage({
      guestName: booking.guestName,
      confirmationCode: code,
      roomName,
      checkIn: checkInDate,
      checkOut: checkOutDate,
      nights,
      quantity: booking.quantity || 1,
      totalPrice: booking.totalPrice,
      arrivalTime: booking.arrivalTime,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success("已複製櫃檯確認訊息，可貼到 LINE");
    } catch {
      toast.error("複製失敗，請手動選取文字");
    }
  };

  return (
    <>
      <Drawer open title={`訂單 ${code}`} onClose={onClose}>
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <StatusPill className={bookingStatusTone(booking.status)}>{bookingStatusLabel(booking.status)}</StatusPill>
            <p className="text-lg font-semibold text-slate-900">{money(booking.totalPrice)}</p>
          </div>

          <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
            <p className="text-base font-semibold text-slate-900">{booking.guestName}</p>
            <p className="mt-1">電話 {booking.guestPhone}</p>
            {booking.guestEmail ? <p>Email {booking.guestEmail}</p> : null}
            <p className="mt-2">{checkInDate} → {checkOutDate} · {nights} 晚</p>
            <p>{roomName} × {booking.quantity || 1} 間 · {booking.numberOfGuests || 2} 位</p>
            <p>預計到店：{booking.arrivalTime || "未填"}</p>
            <p>訂房模式：{booking.bookingMode === "rest" ? "休息" : "過夜"}</p>
            <p>確認方式：{paymentMode.data?.lineConfirm ? "LINE 確認訂房" : paymentMode.data?.linePay ? "LINE Pay" : "櫃檯確認"}</p>
            {booking.specialRequests ? <p className="mt-2">特殊需求：{booking.specialRequests}</p> : <p className="mt-2">特殊需求：無</p>}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {bucket === "pending" ? (
              <PmsButton disabled={busy} onClick={() => confirmBooking.mutate({ id: booking.id })}>確認訂單</PmsButton>
            ) : null}
            {bucket === "pending" || bucket === "confirmed" ? (
              <PmsButton variant="success" disabled={busy} onClick={() => checkIn.mutate({ id: booking.id })}>辦理入住</PmsButton>
            ) : null}
            {bucket === "checked_in" || bucket === "confirmed" ? (
              <PmsButton variant="secondary" disabled={busy} onClick={() => checkout.mutate({ id: booking.id })}>完成退房</PmsButton>
            ) : null}
            {bucket !== "cancelled" && bucket !== "completed" ? (
              <PmsButton variant="danger" disabled={busy} onClick={() => setCancelOpen(true)}>取消訂單</PmsButton>
            ) : null}
            <PmsButton variant="secondary" className="col-span-2" onClick={copyConfirm}>複製櫃檯確認訊息</PmsButton>
            <PmsButton variant="secondary" className="col-span-2" disabled={busy} onClick={() => resend.mutate({ id: booking.id })}>補寄通知</PmsButton>
          </div>

          <div>
            <h4 className="mb-2 text-sm font-semibold text-slate-900">通知紀錄</h4>
            {relatedLogs.length ? (
              <div className="space-y-2">
                {relatedLogs.map(log => (
                  <article key={log.id} className="rounded-xl border border-slate-200 p-3 text-xs text-slate-600">
                    <div className="mb-1 flex justify-between gap-2">
                      <span>{notificationEventLabel(log.eventType)}</span>
                      <span>{notificationStatusLabel(log.status)}</span>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-slate-700">{log.messageText}</pre>
                  </article>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">尚無此訂單的通知紀錄</p>
            )}
          </div>
        </div>
      </Drawer>

      <Modal open={cancelOpen} title="確認取消訂單" onClose={() => setCancelOpen(false)}>
        <p className="text-sm leading-6 text-slate-600">
          取消後系統會自動歸還該筆訂單佔用的線上配額。此操作無法復原，請確認是否取消 {booking.guestName} 的訂單？
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PmsButton variant="secondary" onClick={() => setCancelOpen(false)}>返回</PmsButton>
          <PmsButton variant="danger" disabled={cancel.isPending} onClick={() => cancel.mutate({ id: booking.id })}>
            確認取消並歸還配額
          </PmsButton>
        </div>
      </Modal>
    </>
  );
}
