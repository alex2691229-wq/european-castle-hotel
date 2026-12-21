import React from "react";
import GuestContactNotice from "@/components/GuestContactNotice";
import { HOTEL_NAME } from "@/lib/hotel-contact";

export default function BookingTracking() {
  return (
    <div className="min-h-screen bg-background pt-20">
      <section className="py-16">
        <div className="container mx-auto px-4 max-w-2xl">
          <h1 className="text-3xl md:text-4xl font-bold text-foreground mb-4 text-center">
            查詢訂單
          </h1>
          <p className="text-muted-foreground text-center mb-8 leading-relaxed">
            為保護住客個資，本網站目前不提供公開的訂單查詢。如需確認訂房狀態、付款或變更行程，請直接聯繫 {HOTEL_NAME} 櫃檯。
          </p>
          <GuestContactNotice
            title="請洽櫃檯查詢訂單"
            description="請準備您的姓名、電話與入住日期，透過官方 LINE 或電話由櫃檯為您查詢。"
          />
        </div>
      </section>
    </div>
  );
}
