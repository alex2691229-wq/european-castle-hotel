import React from 'react';
// @ts-nocheck
// DEPLOY_SYNC_ID: Production-v2.1
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();

  // 使用 TRPC 登入 mutation
  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: async (data) => {
      // 登入成功 - 清除錯誤
      setError("");
      setIsLoading(false);
      
      // 儲存用戶信息到 localStorage（備用）
      if (data.user) {
        localStorage.setItem("auth_user", JSON.stringify(data.user));
      }
      
      // 刷新 auth.me 查詢，確保 Navbar 更新
      console.log("✅ 登入成功，刷新認證狀態");
      await utils.auth.me.invalidate();
      
      // 自動跳轉到後台
      setTimeout(() => {
        console.log("✅ 跳轉到 /admin");
        setLocation("/admin");
      }, 500);
    },
    onError: (error) => {
      // 登入失敗
      const errorMessage = error.message || "登入失敗，請檢查帳號密碼";
      setError(errorMessage);
      setIsLoading(false);
      console.error("❌ 登入錯誤:", errorMessage);
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    if (!username || !password) {
      setError("請輸入帳號和密碼");
      setIsLoading(false);
      return;
    }

    // 添加超時機制，防止 UI 死鎖
    const timeoutId = setTimeout(() => {
      if (isLoading) {
        setError("登入請求超時，請檢查網路連接");
        setIsLoading(false);
        // 重置 mutation 狀態
        loginMutation.reset();
      }
    }, 10000); // 10 秒超時

    try {
      // 調用 TRPC 登入
      loginMutation.mutate(
        { username, password },
        {
          onSettled: () => {
            clearTimeout(timeoutId);
          },
        }
      );
    } catch (err) {
      clearTimeout(timeoutId);
      setIsLoading(false);
    }
  };

  // 按鈕是否禁用：要麼是 mutation 正在進行，要麼是本地加載狀態
  const isButtonDisabled = loginMutation.isPending || isLoading;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-900 to-black">
      <div className="max-w-md w-full space-y-8 p-10 bg-gray-800 rounded-xl shadow-2xl">
        <div className="text-center">
          <h2 className="text-3xl font-bold text-yellow-500">
            歐堡商務汽車旅館
          </h2>
          <p className="mt-2 text-sm text-gray-400">管理後台登入</p>
        </div>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          {error && (
            <div className="bg-red-500/10 border border-red-500 text-red-500 px-4 py-3 rounded">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="username" className="block text-sm font-medium text-gray-300 mb-2">
                帳號
              </label>
              <input
                id="username"
                name="username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-3 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
                placeholder="請輸入帳號"
                disabled={isButtonDisabled}
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-300 mb-2">
                密碼
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 bg-gray-700 border border-gray-600 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
                placeholder="請輸入密碼"
                disabled={isButtonDisabled}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isButtonDisabled}
            className="w-full py-3 px-4 bg-yellow-500 hover:bg-yellow-600 text-gray-900 font-bold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isButtonDisabled ? "登入中..." : "登入"}
          </button>
        </form>

        <p className="text-center text-sm text-gray-400">
          請使用管理員帳號密碼登入
        </p>
      </div>
    </div>
  );
}
