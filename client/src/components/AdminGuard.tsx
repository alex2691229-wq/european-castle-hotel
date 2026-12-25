import React, { useEffect } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";

export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, isAuthenticated, error } = useAuth();
  const [, setLocation] = useLocation();
  const isAdmin = Boolean(isAuthenticated && user && user.role === "admin");

  useEffect(() => {
    if (!loading && !error && !isAdmin) {
      setLocation("/login");
    }
  }, [loading, error, isAdmin, setLocation]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-slate-500">正在確認登入狀態…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="text-center">
          <p className="mb-2 font-semibold text-slate-900">無法確認登入狀態</p>
          <p className="text-sm text-slate-500">請檢查網路後重新整理，或稍後再試。</p>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="text-center">
          <p className="mb-2 font-semibold text-slate-900">請先登入管理後台</p>
          <p className="text-sm text-slate-500">正在導向登入頁…</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
