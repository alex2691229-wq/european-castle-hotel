import React, { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();

  useEffect(() => {
    document.body.classList.add("pms-body");
    return () => document.body.classList.remove("pms-body");
  }, []);

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: async data => {
      setError("");
      setIsLoading(false);
      if (data.user) {
        localStorage.setItem("auth_user", JSON.stringify(data.user));
      }
      await utils.auth.me.invalidate();
      setLocation("/admin");
    },
    onError: loginError => {
      setError(loginError.message || "登入失敗，請檢查帳號密碼");
      setIsLoading(false);
    },
  });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setIsLoading(true);

    if (!username || !password) {
      setError("請輸入帳號和密碼");
      setIsLoading(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setError("登入請求逾時，請檢查網路連線");
      setIsLoading(false);
      loginMutation.reset();
    }, 10000);

    loginMutation.mutate(
      { username, password },
      { onSettled: () => window.clearTimeout(timeoutId) },
    );
  };

  const busy = loginMutation.isPending || isLoading;

  return (
    <div className="pms-root flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold text-indigo-600">歐堡旅宿 PMS</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">櫃檯管理登入</h1>
        <p className="mt-2 text-sm text-slate-500">請使用管理員帳號進入今日營運、房態與訂單作業。</p>

        <form className="mt-8 space-y-4" onSubmit={handleSubmit}>
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
          ) : null}

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700">帳號</span>
            <input
              id="username"
              name="username"
              type="text"
              required
              value={username}
              onChange={event => setUsername(event.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-600/20"
              placeholder="請輸入帳號"
              disabled={busy}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700">密碼</span>
            <input
              id="password"
              name="password"
              type="password"
              required
              value={password}
              onChange={event => setPassword(event.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-600/20"
              placeholder="請輸入密碼"
              disabled={busy}
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {busy ? "登入中…" : "登入後台"}
          </button>
        </form>
      </div>
    </div>
  );
}
