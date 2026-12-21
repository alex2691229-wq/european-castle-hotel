import React from "react";
import GuestContactNotice from "@/components/GuestContactNotice";

export default function TrackBooking() {
  return (
    <div className="min-h-screen bg-background py-12 px-4">
      <div className="container mx-auto max-w-2xl">
        <h1 className="text-4xl font-bold text-foreground mb-6 text-center">
          追蹤我的訂房
        </h1>
        <p className="text-muted-foreground text-center mb-8">
          為保護住客個資，公開頁面不再提供訂單查詢。請聯繫櫃檯協助確認。
        </p>
        <GuestContactNotice />
      </div>
    </div>
  );
}
