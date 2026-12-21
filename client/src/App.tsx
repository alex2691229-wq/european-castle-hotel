import React from 'react';
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import AIChatBot from "./components/AIChatBot";
import AdminGuard from "./components/AdminGuard";
import StickyBookingCta from "./components/StickyBookingCta";
import Home from "./pages/Home";
import Rooms from "./pages/Rooms";
import RoomDetail from "./pages/RoomDetail";
import Booking from "./pages/Booking";
import Book from "./pages/Book";
import LinePayMock from "./pages/LinePayMock";
import LinePayConfirm from "./pages/LinePayConfirm";
import BookingConfirmation from "./pages/BookingConfirmation";
import BookingTracking from "./pages/BookingTracking";
import Contact from "./pages/Contact";
import News from "./pages/News";
import Login from "./pages/Login";
import BookingDetail from "./pages/admin/BookingDetail";
import Facilities from "./pages/Facilities";
import NewsDetail from "./pages/NewsDetail";
import Location from "./pages/Location";
import Admin from "./pages/Admin";
import QuotaCalendar from "./pages/admin/QuotaCalendar";
import QuickClose from "./pages/admin/QuickClose";
import Privacy from "./pages/Privacy";
import Transportation from "./pages/Transportation";
import TermsOfService from "./pages/TermsOfService";
import CancelBooking from "./pages/CancelBooking";

import { ReconciliationReport } from "./pages/ReconciliationReport";

function Router() {
  const [location] = useLocation();
  const hideChrome = location.startsWith("/admin/quick-close")
    || location.startsWith("/admin/availability")
    || location.startsWith("/booking/linepay-mock");

  return (
    <>
      {!hideChrome && <Navbar />}
      <div className={hideChrome ? "" : "pt-20"}>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/login" component={Login} />
          <Route path="/rooms" component={Rooms} />
          <Route path="/rooms/:id" component={RoomDetail} />
          <Route path="/book" component={Book} />
          <Route path="/booking" component={Booking} />
          <Route path="/booking/linepay-mock" component={LinePayMock} />
          <Route path="/booking/linepay-confirm" component={LinePayConfirm} />
          <Route path="/booking/confirmation" component={BookingConfirmation} />
          <Route path="/booking/confirmation/:id" component={BookingConfirmation} />
          <Route path="/booking-tracking" component={BookingTracking} />
          <Route path="/contact" component={Contact} />
          <Route path="/news" component={News} />
          <Route path="/news/:id" component={NewsDetail} />
          <Route path="/facilities" component={Facilities} />
          <Route path="/location" component={Location} />
          <Route path="/admin/availability">{() => <AdminGuard><QuotaCalendar /></AdminGuard>}</Route>
          <Route path="/admin/quick-close">{() => <AdminGuard><QuickClose /></AdminGuard>}</Route>
          <Route path="/admin/bookings/:id">{() => <AdminGuard><BookingDetail /></AdminGuard>}</Route>
          <Route path="/admin/bookings">{() => <AdminGuard><Admin /></AdminGuard>}</Route>
          <Route path="/admin" component={Admin} />

          <Route path="/admin/reconciliation">{() => <AdminGuard><ReconciliationReport /></AdminGuard>}</Route>
          <Route path="/privacy" component={Privacy} />
          <Route path="/transportation" component={Transportation} />
          <Route path="/terms" component={TermsOfService} />
          <Route path="/cancel-booking" component={CancelBooking} />
          <Route path="/404" component={NotFound} />
          <Route component={NotFound} />
        </Switch>
      </div>
      {!hideChrome && <Footer />}
      {!hideChrome && <AIChatBot />}
      {!hideChrome && !location.startsWith("/admin") && !location.startsWith("/login") && <StickyBookingCta />}
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
