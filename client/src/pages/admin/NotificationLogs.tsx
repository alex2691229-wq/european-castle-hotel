import React from "react";
import { trpc } from "@/lib/trpc";

export default function NotificationLogs() {
  const logs = trpc.notifications.list.useQuery({ limit: 50 });

  return (
    <div className="space-y-3">
      <h2 className="text-xl font-bold text-[#D4AF37]">櫃檯推播預覽紀錄</h2>
      <p className="text-sm text-slate-300">尚未設定 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_COUNTER_GROUP_ID 時，系統會把完整通知內容記在這裡，方便測試。</p>
      {logs.data?.length ? logs.data.map(log => (
        <article key={log.id} className="rounded-lg border border-[#C8A464]/30 bg-[#0B162C] p-4">
          <div className="flex justify-between text-sm mb-2">
            <span>{log.eventType}</span>
            <span className={log.status === "sent" ? "text-emerald-300" : log.status === "simulated" ? "text-amber-300" : "text-red-300"}>{log.status}</span>
          </div>
          <pre className="whitespace-pre-wrap text-sm text-slate-100">{log.messageText}</pre>
        </article>
      )) : <p className="text-slate-400">目前尚無推播紀錄</p>}
    </div>
  );
}
