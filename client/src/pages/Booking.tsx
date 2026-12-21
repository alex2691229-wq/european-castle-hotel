import { useEffect } from "react";
import { useLocation } from "wouter";

export default function Booking() {
  const [, navigate] = useLocation();
  useEffect(() => {
    const search = window.location.search || "";
    navigate(`/book${search}`);
  }, [navigate]);
  return <div className="min-h-screen bg-[#0B162C] text-white p-8">正在前往線上訂房結帳頁…</div>;
}
