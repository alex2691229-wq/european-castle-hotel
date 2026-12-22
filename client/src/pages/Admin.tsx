import React, { useMemo } from "react";
import { useLocation, useRoute } from "wouter";
import AdminGuard from "@/components/AdminGuard";
import { trpc } from "@/lib/trpc";
import PmsLayout from "@/pms/PmsLayout";
import DashboardModule from "@/pms/DashboardModule";
import CalendarModule from "@/pms/CalendarModule";
import BookingsModule from "@/pms/BookingsModule";
import RoomsModule from "@/pms/RoomsModule";
import ContentModule from "@/pms/ContentModule";
import SettingsModule from "@/pms/SettingsModule";
import { bookingBucket, sectionFromPath } from "@/pms/lib";

export default function Admin() {
  return (
    <AdminGuard>
      <AdminWorkspace />
    </AdminGuard>
  );
}

function AdminWorkspace() {
  const [location, setLocation] = useLocation();
  const [, bookingParams] = useRoute("/admin/bookings/:id");
  const section = sectionFromPath(location);
  const bookingsQuery = trpc.bookings.list.useQuery();
  const pendingCount = useMemo(
    () => (bookingsQuery.data || []).filter(item => bookingBucket(item.status) === "pending").length,
    [bookingsQuery.data],
  );
  const bookingId = bookingParams?.id ? Number(bookingParams.id) : undefined;

  return (
    <PmsLayout section={section} pendingCount={pendingCount}>
      {section === "dashboard" ? (
        <DashboardModule onOpenPending={() => setLocation("/admin/bookings?status=pending")} />
      ) : null}
      {section === "calendar" ? <CalendarModule /> : null}
      {section === "bookings" ? <BookingsModule initialId={bookingId} /> : null}
      {section === "rooms" ? <RoomsModule /> : null}
      {section === "content" ? <ContentModule /> : null}
      {section === "settings" ? <SettingsModule /> : null}
    </PmsLayout>
  );
}
