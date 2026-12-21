import React from "react";
import GuestContactNotice from "@/components/GuestContactNotice";

type QueryErrorStateProps = {
  title?: string;
  message?: string;
  onRetry?: () => void;
};

export default function QueryErrorState({
  title = "資料暫時無法載入",
  message = "系統目前無法取得最新資料。請稍後重試，或直接與櫃檯聯繫。",
  onRetry,
}: QueryErrorStateProps) {
  return (
    <div className="min-h-screen bg-background pt-20">
      <div className="container mx-auto px-4 py-20 max-w-2xl">
        <div className="text-center mb-8">
          <h2 className="text-2xl font-bold text-foreground mb-3">{title}</h2>
          <p className="text-muted-foreground mb-6">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-5 py-2 rounded-md bg-[#d4af37] text-black font-bold hover:bg-[#d4af37]/90 transition-colors"
            >
              重新載入
            </button>
          )}
        </div>
        <GuestContactNotice />
      </div>
    </div>
  );
}
