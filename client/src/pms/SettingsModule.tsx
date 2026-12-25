import React, { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { notificationEventLabel, notificationStatusLabel, notificationStatusTone, passwordStrength } from "./lib";
import { Field, PmsButton, PmsCard, StatusPill, inputClass } from "./ui";

export default function SettingsModule() {
  const config = trpc.notifications.config.useQuery();
  const logs = trpc.notifications.list.useQuery({ limit: 20 });
  const paymentMode = trpc.bookings.paymentMode.useQuery();
  const testLine = trpc.notifications.testLine.useMutation();
  const testEmail = trpc.notifications.testEmail.useMutation();
  const changePassword = trpc.auth.changePassword.useMutation({
    onSuccess: () => {
      toast.success("管理員密碼已更新");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: error => toast.error(error.message),
  });
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const strength = passwordStrength(newPassword);

  const sendTests = async () => {
    try {
      const [line, email] = await Promise.all([testLine.mutateAsync(), testEmail.mutateAsync()]);
      toast.success(`測試完成：LINE ${line.status}、Email ${email.status}`);
      await logs.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "測試通知失敗");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-slate-900">系統與通知設定</h2>
        <p className="mt-1 text-sm text-slate-500">確認 LINE、Email 與金流連線狀態，並管理管理員密碼。</p>
      </div>

      <PmsCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-900">通知與金流連線狀態</h3>
          <PmsButton disabled={testLine.isPending || testEmail.isPending} onClick={sendTests}>發送測試通知</PmsButton>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <StatusCard
            title="LINE 官方帳號推播"
            ok={Boolean(config.data?.lineReady)}
            detail={config.data?.lineReady ? "已可推播至櫃檯" : "尚未完成 LINE 金鑰設定"}
          />
          <StatusCard
            title="Email 通知"
            ok={Boolean(config.data?.emailReady)}
            detail={config.data?.BOOKING_NOTIFY_EMAIL || "castle6359577@gmail.com"}
          />
          <StatusCard
            title="LINE Pay 串接"
            ok={Boolean(config.data?.LINE_PAY_CHANNEL_ID && config.data?.LINE_PAY_CHANNEL_SECRET)}
            detail={paymentMode.data?.lineConfirm ? "目前為 LINE 確認訂房模式" : paymentMode.data?.linePay ? "LINE Pay 已啟用" : "尚未啟用線上金流"}
          />
        </div>
      </PmsCard>

      <PmsCard className="p-5">
        <h3 className="mb-3 text-lg font-semibold text-slate-900">最近通知紀錄</h3>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">時間</th>
                <th className="py-2 pr-3 font-medium">事件</th>
                <th className="py-2 pr-3 font-medium">狀態</th>
                <th className="py-2 font-medium">內容</th>
              </tr>
            </thead>
            <tbody>
              {(logs.data || []).map(log => (
                <tr key={log.id} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-3 text-slate-500">{new Date(log.createdAt).toLocaleString("zh-TW")}</td>
                  <td className="py-2 pr-3">{notificationEventLabel(log.eventType)}</td>
                  <td className="py-2 pr-3">
                    <StatusPill className={notificationStatusTone(log.status)}>
                      {notificationStatusLabel(log.status)}
                    </StatusPill>
                  </td>
                  <td className="py-2 text-slate-600">{log.messageText.slice(0, 80)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!logs.data?.length ? <p className="py-4 text-sm text-slate-500">目前尚無通知紀錄</p> : null}
        </div>
      </PmsCard>

      <PmsCard className="max-w-xl p-5">
        <h3 className="mb-3 text-lg font-semibold text-slate-900">管理員密碼管理</h3>
        <div className="space-y-3">
          <Field label="目前密碼"><input type="password" className={inputClass} value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} /></Field>
          <Field label="新密碼"><input type="password" className={inputClass} value={newPassword} onChange={event => setNewPassword(event.target.value)} /></Field>
          {newPassword ? (
            <p className={`text-xs ${strength.score <= 1 ? "text-rose-600" : strength.score <= 3 ? "text-amber-600" : "text-emerald-600"}`}>
              {strength.label}。密碼至少 10 碼。
            </p>
          ) : (
            <p className="text-xs text-slate-500">密碼至少 10 碼。</p>
          )}
          <Field label="確認新密碼"><input type="password" className={inputClass} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} /></Field>
          <PmsButton
            disabled={changePassword.isPending}
            onClick={() => {
              if (!currentPassword || !newPassword || !confirmPassword) {
                toast.error("請填寫目前密碼與新密碼");
                return;
              }
              if (newPassword.length < 10) {
                toast.error("新密碼至少 10 碼");
                return;
              }
              if (newPassword !== confirmPassword) {
                toast.error("兩次輸入的新密碼不一致");
                return;
              }
              changePassword.mutate({ currentPassword, newPassword });
            }}
          >
            更新密碼
          </PmsButton>
        </div>
      </PmsCard>
    </div>
  );
}

function StatusCard({ title, ok, detail }: { title: string; ok: boolean; detail: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-medium text-slate-900">{title}</p>
        <StatusPill className={ok ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-500 ring-slate-200"}>
          {ok ? "已連線" : "未設定"}
        </StatusPill>
      </div>
      <p className="text-sm text-slate-500">{detail}</p>
    </div>
  );
}
