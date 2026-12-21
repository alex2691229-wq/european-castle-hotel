import { Link, useLocation } from "wouter";
import { HOTEL_LINE_ID, HOTEL_LINE_URL } from "@/lib/hotel-contact";

export default function StickyBookingCta() {
  const [location] = useLocation();
  if (location.startsWith("/book")) return null;

  return (
    <div className="fixed bottom-20 right-4 z-40 flex flex-col gap-2 md:bottom-4">
      <Link
        href="/book"
        className="rounded-full bg-[#C8A464] px-4 py-3 text-sm font-bold text-black shadow-lg"
      >
        線上即時訂房
      </Link>
      <a
        href={HOTEL_LINE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-full bg-[#00C300] px-4 py-3 text-sm font-bold text-white shadow-lg text-center"
      >
        LINE {HOTEL_LINE_ID}
      </a>
    </div>
  );
}
