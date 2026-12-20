import React from "react";
import {
  GUEST_CONTACT_HINT,
  HOTEL_LINE_ID,
  HOTEL_LINE_URL,
  HOTEL_PHONE,
  HOTEL_PHONE_TEL,
} from "@/lib/hotel-contact";

type GuestContactNoticeProps = {
  title?: string;
  description?: string;
  className?: string;
};

export default function GuestContactNotice({
  title = "請與櫃檯確認",
  description = GUEST_CONTACT_HINT,
  className = "",
}: GuestContactNoticeProps) {
  return (
    <div className={`rounded-lg border border-green-500/40 bg-green-950/30 p-5 ${className}`}>
      <h3 className="text-lg font-bold text-green-300 mb-2">{title}</h3>
      <p className="text-sm text-muted-foreground mb-4 leading-relaxed">{description}</p>
      <div className="flex flex-col sm:flex-row gap-3">
        <a
          href={HOTEL_LINE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center px-4 py-2 rounded-md bg-green-600 text-white font-bold hover:bg-green-700 transition-colors"
        >
          加入官方 LINE {HOTEL_LINE_ID}
        </a>
        <a
          href={`tel:${HOTEL_PHONE_TEL}`}
          className="inline-flex items-center justify-center px-4 py-2 rounded-md border border-[#d4af37] text-[#d4af37] font-bold hover:bg-[#d4af37]/10 transition-colors"
        >
          電話 {HOTEL_PHONE}
        </a>
      </div>
    </div>
  );
}
