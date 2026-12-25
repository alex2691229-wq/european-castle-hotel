import React, { useEffect, useRef } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import MerchantComplianceNotice from "@/components/MerchantComplianceNotice";
import { HOTEL_FULL_ADDRESS, HOTEL_NAME, HOTEL_PHONE, HOTEL_TAX_ID } from "@/lib/hotel-contact";

export default function LinePayConfirm() {
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get("orderId") || undefined;
  const transactionId = params.get("transactionId") || undefined;
  const checkoutToken = params.get("token") || undefined;
  const confirmPay = trpc.bookings.confirmLinePay.useMutation();
  const confirmation = trpc.bookings.getConfirmation.useQuery(
    { orderId, transactionId, checkoutToken },
    { enabled: Boolean(orderId || transactionId) },
  );
  const confirmStarted = useRef(false);

  useEffect(() => {
    if (!orderId && !transactionId) return;
    if (confirmation.isLoading) return;
    if (confirmation.data?.status === "paid" || confirmation.data?.paymentStatus === "paid") return;
    if (confirmStarted.current) return;
    confirmStarted.current = true;
    confirmPay.mutate({ orderId, transactionId, checkoutToken });
  }, [orderId, transactionId, checkoutToken, confirmation.isLoading, confirmation.data?.status, confirmation.data?.paymentStatus]);

  const data = confirmPay.data || confirmation.data;
  const roomName = data && "roomName" in data && data.roomName
    ? String(data.roomName)
    : data
      ? `房型 #${data.roomTypeId}`
      : "";

  return (
    <div className="min-h-screen bg-[#0B162C] text-white px-4 py-10">
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#C8A464]/40 bg-[#132238] p-6">
        <h1 className="text-3xl font-bold text-[#D4AF37] mb-4">訂房確認</h1>
        {confirmPay.isPending && <p>正在確認 LINE Pay 付款…</p>}
        {confirmPay.error && <p className="text-red-300">{confirmPay.error.message}</p>}
        {data && (
          <div className="space-y-2 text-slate-100">
            <p>確認編號：<span className="text-[#D4AF37] font-bold">{data.confirmationCode}</span></p>
            <p>房型：{roomName}</p>
            <p>入住／退房：{String(data.checkInDate).slice(0, 10)} → {String(data.checkOutDate).slice(0, 10)}</p>
            <p>實收金額：NT$ {Math.round(Number(data.totalPrice)).toLocaleString("zh-TW")}</p>
            <p>狀態：{data.status === "paid" || data.paymentStatus === "paid" ? "LINE Pay 已付款" : data.status}</p>
            <p>旅館：{HOTEL_NAME}</p>
            <p>統一編號：{HOTEL_TAX_ID}</p>
            <p>地址：{HOTEL_FULL_ADDRESS}</p>
            <p>電話：{HOTEL_PHONE}</p>
          </div>
        )}
        <Link href="/" className="inline-block mt-6 text-[#D4AF37] underline">返回首頁</Link>
        <MerchantComplianceNotice />
      </div>
    </div>
  );
}
