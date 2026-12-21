import React from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

function Flag({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`rounded px-2 py-1 text-xs ${ok ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/20 text-amber-100"}`}>
      {label}：{ok ? "已設定" : "未設定"}
    </span>
  );
}

export default function NotificationLogs() {
  const logs = trpc.notifications.list.useQuery({ limit: 50 });
  const config = trpc.notifications.config.useQuery();
  const testLine = trpc.notifications.testLine.useMutation({
    onSuccess: result => {
      toast.message(`LINE 測試結果：${result.status}`);
      logs.refetch();
    },
    onError: error => toast.error(error.message),
  });
  const testEmail = trpc.notifications.testEmail.useMutation({
    onSuccess: result => {
      toast.message(`Email 測試結果：${result.status}`);
      logs.refetch();
    },
    onError: error => toast.error(error.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#D4AF37]">通知設定與測試發送</h2>
        <p className="text-sm text-slate-300 mt-2">訂房成立或付款完成後，系統會同時嘗試 LINE 推播與 Email。缺少金鑰時會記錄 skipped_missing_env，不會假裝已送出。</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Flag ok={Boolean(config.data?.LINE_CHANNEL_ACCESS_TOKEN)} label="LINE_CHANNEL_ACCESS_TOKEN" />
        <Flag ok={Boolean(config.data?.LINE_NOTIFY_TARGET_ID)} label="LINE_NOTIFY_TARGET_ID" />
        <Flag ok={Boolean(config.data?.LINE_COUNTER_GROUP_ID)} label="LINE_COUNTER_GROUP_ID" />
        <Flag ok={Boolean(config.data?.SMTP_HOST && config.data?.SMTP_USER && config.data?.SMTP_PASS)} label="SMTP" />
        <Flag ok={Boolean(config.data?.RESEND_API_KEY)} label="RESEND_API_KEY" />
        <Flag ok={Boolean(config.data?.BLOB_READ_WRITE_TOKEN)} label="BLOB_READ_WRITE_TOKEN" />
        <Flag ok={Boolean(config.data?.LINE_PAY_CHANNEL_ID && config.data?.LINE_PAY_CHANNEL_SECRET)} label="LINE Pay" />
      </div>
      <p className="text-sm text-slate-400">通知信箱：{config.data?.BOOKING_NOTIFY_EMAIL || "castle6359577@gmail.com"}</p>

      <div className="flex flex-wrap gap-3">
        <button
          className="rounded bg-[#00C300] px-4 py-2 font-bold text-white disabled:opacity-50"
          disabled={testLine.isPending}
          onClick={() => testLine.mutate()}
        >
          測試 LINE 推播
        </button>
        <button
          className="rounded bg-[#C8A464] px-4 py-2 font-bold text-black disabled:opacity-50"
          disabled={testEmail.isPending}
          onClick={() => testEmail.mutate()}
        >
          測試 Email
        </button>
      </div>

      <div className="space-y-3">
        <h3 className="text-lg font-bold text-[#D4AF37]">通知紀錄</h3>
        {logs.data?.length ? logs.data.map(log => (
          <article key={log.id} className="rounded-lg border border-[#C8A464]/30 bg-[#0B162C] p-4">
            <div className="flex justify-between text-sm mb-2">
              <span>{log.eventType}</span>
              <span className={log.status === "sent" ? "text-emerald-300" : log.status === "failed" ? "text-red-300" : "text-amber-300"}>{log.status}</span>
            </div>
            <pre className="whitespace-pre-wrap text-sm text-slate-100">{log.messageText}</pre>
            {log.errorMessage ? <p className="mt-2 text-xs text-amber-200">{log.errorMessage}</p> : null}
          </article>
        )) : <p className="text-slate-400">目前尚無推播紀錄</p>}
      </div>
    </div>
  );
}
