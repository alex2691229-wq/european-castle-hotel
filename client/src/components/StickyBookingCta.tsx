import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { HOTEL_LINE_ID, HOTEL_LINE_URL } from "@/lib/hotel-contact";

export default function StickyBookingCta() {
  const [location] = useLocation();
  const [visible, setVisible] = useState(location !== "/");

  useEffect(() => {
    if (location !== "/") {
      setVisible(true);
      return;
    }

    const updateVisibility = () => {
      setVisible(window.scrollY > window.innerHeight * 0.65);
    };

    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    window.addEventListener("resize", updateVisibility);
    return () => {
      window.removeEventListener("scroll", updateVisibility);
      window.removeEventListener("resize", updateVisibility);
    };
  }, [location]);

  if (location.startsWith("/book") || location.startsWith("/contact") || location.startsWith("/rooms/") || !visible) return null;

  return (
    <div className="fixed bottom-28 right-4 z-40 flex flex-col gap-2">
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
