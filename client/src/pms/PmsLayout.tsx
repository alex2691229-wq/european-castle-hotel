import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  BedDouble,
  CalendarDays,
  ClipboardList,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Newspaper,
  Settings,
  X,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { HOTEL_NAME } from "@/lib/hotel-contact";
import { pathForSection, type PmsSection } from "./lib";

const NAV: Array<{ id: PmsSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "今日營運", icon: LayoutDashboard },
  { id: "calendar", label: "房態日曆", icon: CalendarDays },
  { id: "bookings", label: "訂單管理", icon: ClipboardList },
  { id: "rooms", label: "房型相簿", icon: BedDouble },
  { id: "content", label: "官網內容", icon: Newspaper },
  { id: "settings", label: "系統設定", icon: Settings },
];

export default function PmsLayout({
  section,
  pendingCount,
  children,
}: {
  section: PmsSection;
  pendingCount: number;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const [, setLocation] = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const title = useMemo(() => NAV.find(item => item.id === section)?.label || "歐堡旅宿 PMS", [section]);

  useEffect(() => {
    document.body.classList.add("pms-body");
    return () => document.body.classList.remove("pms-body");
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const go = (next: PmsSection) => {
    setLocation(pathForSection(next));
    setDrawerOpen(false);
  };

  const handleLogout = async () => {
    await logout();
    setLocation("/login");
  };

  return (
    <div className="pms-root min-h-screen bg-slate-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="border-b border-slate-200 px-5 py-5">
          <p className="text-xs font-semibold tracking-wide text-indigo-600">歐堡旅宿 PMS</p>
          <h1 className="mt-1 text-lg font-semibold text-slate-900">{HOTEL_NAME}</h1>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-indigo-600"
          >
            開啟官網
            <ExternalLink size={14} />
          </a>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV.map(item => {
            const Icon = item.icon;
            const active = item.id === section;
            return (
              <button
                key={item.id}
                onClick={() => go(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={18} />
                  {item.label}
                </span>
                {item.id === "bookings" && pendingCount > 0 ? (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-white">{pendingCount}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
        <div className="border-t border-slate-200 px-4 py-4">
          <p className="truncate text-sm font-medium text-slate-800">{user?.name || user?.username || "管理員"}</p>
          <p className="text-xs text-slate-500">櫃檯作業帳號</p>
          <button
            onClick={handleLogout}
            className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-rose-600"
          >
            <LogOut size={16} />
            登出
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
          <div>
            <p className="text-xs font-semibold text-indigo-600">歐堡旅宿 PMS</p>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          </div>
          <div className="flex items-center gap-2">
            {pendingCount > 0 ? (
              <button
                onClick={() => go("bookings")}
                className="rounded-full bg-amber-500 px-2.5 py-1 text-xs font-bold text-white"
              >
                待確認 {pendingCount}
              </button>
            ) : null}
            <button
              onClick={() => setDrawerOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-700"
              aria-label="開啟選單"
            >
              <Menu size={18} />
            </button>
          </div>
        </header>

        <main className="px-4 py-5 pb-24 lg:px-8 lg:py-8 lg:pb-8">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden">
        {NAV.slice(0, 4).map(item => {
          const Icon = item.icon;
          const active = item.id === section;
          return (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${active ? "text-indigo-600" : "text-slate-500"}`}
            >
              <Icon size={18} />
              {item.label.replace("管理", "").replace("營運", "")}
            </button>
          );
        })}
        <button
          onClick={() => setDrawerOpen(true)}
          className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${
            section === "content" || section === "settings" ? "text-indigo-600" : "text-slate-500"
          }`}
        >
          <Menu size={18} />
          更多
        </button>
      </nav>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 lg:hidden">
          <button className="absolute inset-0" aria-label="關閉選單" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-72 flex-col bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <p className="font-semibold text-slate-900">功能選單</p>
              <button onClick={() => setDrawerOpen(false)} className="rounded-lg p-1 hover:bg-slate-100" aria-label="關閉">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-1">
              {NAV.map(item => (
                <button
                  key={item.id}
                  onClick={() => go(item.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm ${
                    item.id === section ? "bg-indigo-50 font-semibold text-indigo-700" : "text-slate-700"
                  }`}
                >
                  {item.label}
                  {item.id === "bookings" && pendingCount > 0 ? (
                    <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-white">{pendingCount}</span>
                  ) : null}
                </button>
              ))}
            </div>
            <Link href="/" className="mt-6 text-sm font-medium text-indigo-600">開啟官網</Link>
            <button onClick={handleLogout} className="mt-4 text-left text-sm font-medium text-rose-600">登出</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
