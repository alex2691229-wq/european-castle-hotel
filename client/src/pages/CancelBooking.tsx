import React from "react";
import { useLocation } from "wouter";
import GuestContactNotice from "@/components/GuestContactNotice";
import { HOTEL_EMAIL, HOTEL_NAME, HOTEL_PHONE } from "@/lib/hotel-contact";

export default function CancelBooking() {
  const [, navigate] = useLocation();

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-900 to-black py-12 px-4">
      <div className="max-w-lg mx-auto">
        <div className="bg-white rounded-lg shadow-lg overflow-hidden">
          <div className="bg-gradient-to-r from-gray-800 to-gray-900 px-6 py-8 text-center">
            <h1 className="text-3xl font-bold text-yellow-500 mb-2">取消或變更訂房</h1>
            <p className="text-gray-300">{HOTEL_NAME}</p>
          </div>

          <div className="px-6 py-8 space-y-6">
            <p className="text-gray-700 leading-relaxed">
              為避免他人取消您的訂單，本網站目前不提供公開的線上取消功能。如需取消或變更訂房，請直接聯繫櫃檯，我們會協助您處理。
            </p>
            <GuestContactNotice
              title="請洽櫃檯辦理取消"
              description="請準備訂房姓名、電話與入住日期，透過官方 LINE 或電話聯繫櫃檯。"
            />
            <button
              type="button"
              onClick={() => navigate("/")}
              className="w-full bg-gray-300 hover:bg-gray-400 text-gray-800 font-bold py-2 px-4 rounded transition"
            >
              返回首頁
            </button>
          </div>

          <div className="bg-gray-100 px-6 py-4 text-center text-sm text-gray-600">
            <p>如有任何問題，請聯絡我們</p>
            <p className="mt-1">
              📞 {HOTEL_PHONE} | 📧 {HOTEL_EMAIL}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
