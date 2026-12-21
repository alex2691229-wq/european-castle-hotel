import React, { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import MerchantComplianceNotice from "@/components/MerchantComplianceNotice";

export default function LinePayMock() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const orderId = params.get("orderId") || "";
  const transactionId = params.get("transactionId") || "";
  const confirmPay = trpc.bookings.confirmLinePay.useMutation();
  const cancelCheckout = trpc.bookings.cancelCheckout.useMutation();
  const [busy, setBusy] = useState(false);

  const succeed = async () => {
    setBusy(true);
    try {
      await confirmPay.mutateAsync({ orderId, transactionId });
      window.location.href = `/booking/linepay-confirm?transactionId=${encodeURIComponent(transactionId)}&orderId=${encodeURIComponent(orderId)}`;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "模擬付款失敗");
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await cancelCheckout.mutateAsync({ orderId });
      window.location.href = `/book?cancelled=1&orderId=${encodeURIComponent(orderId)}`;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "取消失敗");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B162C] text-white px-4 py-10">
      <div className="mx-auto max-w-lg rounded-2xl border border-[#C8A464]/40 bg-[#132238] p-6">
        <p className="text-amber-200 text-sm mb-2">測試模擬模式（尚未設定正式 LINE Pay 金鑰）</p>
        <h1 className="text-2xl font-bold text-[#D4AF37] mb-4">LINE Pay 模擬結帳</h1>
        <p className="text-sm text-slate-300 mb-2">訂單編號：{orderId || "—"}</p>
        <p className="text-sm text-slate-300 mb-6">交易編號：{transactionId || "—"}</p>
        <button disabled={busy} onClick={succeed} className="w-full rounded-md bg-[#00C300] hover:bg-[#00b300] text-white font-bold py-3 mb-3">
          模擬付款成功
        </button>
        <button disabled={busy} onClick={cancel} className="w-full rounded-md border border-white/30 py-3">
          模擬取消付款
        </button>
        <MerchantComplianceNotice />
      </div>
    </div>
  );
}
