import React, { useEffect } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";

export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, isAuthenticated, error } = useAuth();
  const [, setLocation] = useLocation();
  const isAdmin = Boolean(isAuthenticated && user && user.role === "admin");

  useEffect(() => {
    if ((!loading || error) && !isAdmin) {
      setLocation("/login");
    }
  }, [loading, error, isAdmin, setLocation]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background pt-20 flex items-center justify-center">
        <p className="text-muted-foreground">正在確認登入狀態…</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-background pt-20 flex items-center justify-center px-4">
        <div className="text-center">
          <p className="text-foreground font-semibold mb-2">請先登入管理後台</p>
          <p className="text-muted-foreground text-sm">正在導向登入頁…</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
