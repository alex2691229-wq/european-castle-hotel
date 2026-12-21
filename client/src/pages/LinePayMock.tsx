import React, { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import MerchantComplianceNotice from "@/components/MerchantComplianceNotice";

export default function LinePayMock() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const orderId = params.get("orderId") || "";
  const checkoutToken = params.get("token") || "";
  const { data: payMode, isLoading, isError } = trpc.bookings.paymentMode.useQuery(undefined, { retry: 1 });
  const confirmPay = trpc.bookings.confirmLinePay.useMutation();
  const cancelCheckout = trpc.bookings.cancelCheckout.useMutation();
  const [busy, setBusy] = useState(false);

  if (isLoading) {
    return <div className="min-h-screen bg-[#0B162C] text-white px-4 py-10">載入中…</div>;
  }

  if (isError || !payMode?.mock) {
    return (
      <div className="min-h-screen bg-[#0B162C] text-white px-4 py-10">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#C8A464]/40 bg-[#132238] p-6">
          <h1 className="text-2xl font-bold text-[#D4AF37] mb-4">此付款頁已停用</h1>
          <p className="text-slate-300 mb-6">正式環境不提供模擬付款。請返回訂房頁重新送出預約。</p>
          <a href="/book" className="text-[#D4AF37] underline">返回訂房</a>
        </div>
      </div>
    );
  }

  const succeed = async () => {
    setBusy(true);
    try {
      await confirmPay.mutateAsync({ orderId, checkoutToken });
      window.location.href = `/booking/linepay-confirm?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(checkoutToken)}`;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "模擬付款失敗");
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await cancelCheckout.mutateAsync({ orderId, checkoutToken });
      window.location.href = `/book?cancelled=1&orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(checkoutToken)}`;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "取消失敗");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B162C] text-white px-4 py-10">
      <div className="mx-auto max-w-lg rounded-2xl border border-[#C8A464]/40 bg-[#132238] p-6">
        <p className="text-amber-200 text-sm mb-2">本機測試模擬模式</p>
        <h1 className="text-2xl font-bold text-[#D4AF37] mb-4">LINE Pay 模擬結帳</h1>
        <p className="text-sm text-slate-300 mb-6">訂單編號：{orderId || "—"}</p>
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
