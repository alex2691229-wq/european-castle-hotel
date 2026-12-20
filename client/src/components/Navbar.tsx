import React from 'react';
import { Link, useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { HOTEL_NAME } from "@/lib/hotel-contact";

const NAV_LINKS = [
  { href: "/rooms", label: "房型介紹" },
  { href: "/facilities", label: "設施服務" },
  { href: "/transportation", label: "交通資訊" },
  { href: "/news", label: "最新消息" },
];

export default function Navbar() {
  const { user, isAuthenticated, loading, error, logout } = useAuth();
  const [, setLocation] = useLocation();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const authPending = loading && !error;

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setLocation("/");
    } catch (logoutError) {
      console.error("登出失敗:", logoutError);
    } finally {
      setIsLoggingOut(false);
      setMobileOpen(false);
    }
  };

  const closeMobile = () => setMobileOpen(false);

  return (
    <nav className="fixed top-0 left-0 w-full z-50 bg-black/95 border-b border-[#d4af37]/50 flex flex-col">
      <div className="container mx-auto px-4 h-20 flex justify-between items-center w-full gap-3">
        <Link href="/" className="flex items-center gap-3 cursor-pointer shrink-0" onClick={closeMobile}>
          <div className="w-10 h-10 border-2 border-[#d4af37] flex items-center justify-center rounded-sm">
            <span className="text-[#d4af37] font-bold text-lg">E</span>
          </div>
          <span className="text-xs md:text-sm font-bold text-white hidden sm:inline">
            <div>{HOTEL_NAME}</div>
            <div className="text-[#d4af37] text-xs">EUROPEAN CASTLE HOTEL</div>
          </span>
        </Link>

        <div className="hidden md:flex gap-6 items-center">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-white hover:text-[#d4af37] cursor-pointer whitespace-nowrap text-sm transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </div>

        <div className="hidden md:flex gap-2 lg:gap-4 items-center shrink-0">
          {authPending ? (
            <span className="text-gray-400 text-xs md:text-sm">載入中...</span>
          ) : isAuthenticated && user ? (
            <>
              <span className="text-gray-300 text-xs md:text-sm">👤 {user.name || user.username || "管理員"}</span>
              <Link href="/admin" className="text-[#d4af37] border border-[#d4af37] px-2 py-1 md:px-4 md:py-2 rounded-md font-bold text-xs md:text-sm hover:bg-[#d4af37]/10 transition-colors">
                進入後台
              </Link>
              <button
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="text-gray-300 hover:text-[#d4af37] transition-colors text-xs md:text-sm font-medium disabled:opacity-50"
              >
                {isLoggingOut ? "登出中..." : "登出"}
              </button>
            </>
          ) : (
            <Link href="/login" className="text-gray-300 hover:text-[#d4af37] transition-colors text-xs md:text-sm font-medium">
              管理員登入
            </Link>
          )}

          <Link href="/booking-tracking" className="text-[#d4af37] border border-[#d4af37] px-2 py-1 md:px-4 md:py-2 rounded-md font-bold text-xs md:text-sm hover:bg-[#d4af37]/10 transition-colors">
            查詢訂單
          </Link>
          <Link href="/booking" className="bg-[#d4af37] text-black px-2 py-1 md:px-5 md:py-2 rounded-md font-bold text-xs md:text-sm hover:bg-[#d4af37]/90 transition-colors">
            立即訂房
          </Link>
        </div>

        <button
          type="button"
          className="md:hidden inline-flex items-center justify-center text-white p-2 rounded-md border border-[#d4af37]/50"
          aria-label={mobileOpen ? "關閉選單" : "開啟選單"}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#d4af37]/30 bg-black px-4 py-4 flex flex-col gap-1 w-full">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={closeMobile}
              className="block w-full text-white hover:text-[#d4af37] py-3 text-base border-b border-white/10"
            >
              {item.label}
            </Link>
          ))}
          <Link href="/booking-tracking" onClick={closeMobile} className="block w-full text-[#d4af37] py-3">
            查詢訂單
          </Link>
          <Link href="/booking" onClick={closeMobile} className="block w-full bg-[#d4af37] text-black text-center font-bold py-3 rounded-md">
            立即訂房
          </Link>
          {authPending ? (
            <p className="text-gray-400 text-sm py-2">載入中...</p>
          ) : isAuthenticated && user ? (
            <div className="space-y-2 pt-2">
              <Link href="/admin" onClick={closeMobile} className="block text-[#d4af37] py-2">
                進入後台
              </Link>
              <button
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="text-gray-300 hover:text-[#d4af37] text-sm"
              >
                {isLoggingOut ? "登出中..." : "登出"}
              </button>
            </div>
          ) : (
            <Link href="/login" onClick={closeMobile} className="block text-gray-300 py-2">
              管理員登入
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}
