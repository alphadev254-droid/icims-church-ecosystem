import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/query-client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense, useEffect, type ComponentType, type PropsWithChildren } from "react";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import PublicLayout, { PublicPageBoundary } from "@/components/layout/PublicLayout";
import TermsAcceptanceGate from "@/components/TermsAcceptanceGate";
import RouteMetadata from "@/marketing/RouteMetadata";
import { publicPages } from "@/marketing/pages";

// ── Lazy-loaded page components ──────────────────────────────────────
const Login = lazy(() => import("./pages/Login"));
const DashboardLayout = lazy(() => import("./components/layout/DashboardLayout"));
const AdminLayout = lazy(() => import("./components/admin/AdminLayout"));
const ProtectedRoute = lazy(() => import("./components/ProtectedRoute"));
const AdminProtectedRoute = lazy(() => import("./components/admin/AdminProtectedRoute"));
const Register = lazy(() => import("./pages/Register"));
const ReferrerRegister = lazy(() => import("./pages/ReferrerRegister"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const MemberRegister = lazy(() => import("./pages/MemberRegister"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const ReferrerDashboard = lazy(() => import("./pages/ReferrerDashboard"));
const ReferrerProfilePage = lazy(() => import("./pages/referrer/ReferrerProfilePage"));
const ReferrerReferralsPage = lazy(() => import("./pages/referrer/ReferrerReferralsPage"));
const ReferrerWalletPage = lazy(() => import("./pages/referrer/ReferrerWalletPage"));
const ReferrerPayoutSettingsPage = lazy(() => import("./pages/referrer/ReferrerPayoutSettingsPage"));
const Events = lazy(() => import("./pages/Events"));
const CalendarPage = lazy(() => import("./pages/Calendar"));
const Reminders = lazy(() => import("./pages/Reminders"));
const Giving = lazy(() => import("./pages/Giving"));
const Donations = lazy(() => import("./pages/Donations"));
const Pledges = lazy(() => import("./pages/Pledges"));
const PledgeDetail = lazy(() => import("./pages/PledgeDetail"));
const ChurchProfileSettings = lazy(() => import("./pages/ChurchProfileSettings"));
const Attendance = lazy(() => import("./pages/Attendance"));
const Services = lazy(() => import("./pages/Services"));
const AttendanceDetail = lazy(() => import("./pages/AttendanceDetail"));
const AttendanceScanner = lazy(() => import("./pages/AttendanceScanner"));
const EventAttendance = lazy(() => import("./pages/EventAttendance"));
const Communication = lazy(() => import("./pages/Communication"));
const Resources = lazy(() => import("./pages/Resources"));
const ResourceBooking = lazy(() => import("./pages/ResourceBooking"));
const Churches = lazy(() => import("./pages/Churches"));
const Performance = lazy(() => import("./pages/Performance"));
const Reports = lazy(() => import("./pages/Reports"));
const Settings = lazy(() => import("./pages/Settings"));
const UsersManagement = lazy(() => import("./pages/UsersManagement"));
const RegistrationRequests = lazy(() => import("./pages/RegistrationRequests"));
const Children = lazy(() => import("./pages/Children"));
const RolesManagement = lazy(() => import("./pages/RolesManagement"));
const Teams = lazy(() => import("./pages/Teams"));
const Cells = lazy(() => import("./pages/Cells"));
const CellDetail = lazy(() => import("./pages/CellDetail"));
const CellAttendancePage = lazy(() => import("./pages/CellAttendancePage"));
const TeamMembers = lazy(() => import("./pages/TeamMembers"));
const Packages = lazy(() => import("./pages/Packages"));
const Transactions = lazy(() => import("./pages/Transactions"));
const Withdrawals = lazy(() => import("./pages/Withdrawals"));
const RequestWithdrawal = lazy(() => import("./pages/RequestWithdrawal"));
const EventTickets = lazy(() => import("./pages/EventTickets"));
const PublicEvent = lazy(() => import("./pages/PublicEvent"));
const CertificateDownload = lazy(() => import("./pages/CertificateDownload"));
const PublicCampaign = lazy(() => import("./pages/PublicCampaign"));
const PaymentCallback = lazy(() => import("./pages/PaymentCallback"));
const PublicInvoicePayment = lazy(() => import("./pages/PublicInvoicePayment"));
const MyTickets = lazy(() => import("./pages/MyTickets"));
const Subaccount = lazy(() => import("./pages/Subaccount"));
const PublicAttendanceEntry = lazy(() => import("./pages/PublicAttendanceEntry"));
const PublicAttendanceScanner = lazy(() => import("./pages/PublicAttendanceScanner"));
const PublicQrCheckInPage = lazy(() => import("./pages/PublicQrCheckInPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers"));
const AdminUserDetail = lazy(() => import("./pages/admin/AdminUserDetail"));
const AdminMarketers = lazy(() => import("./pages/admin/AdminMarketers"));
const AdminMarketerDetail = lazy(() => import("./pages/admin/AdminMarketerDetail"));
const AdminChurchDetail = lazy(() => import("./pages/admin/AdminChurchDetail"));
const AdminPayments = lazy(() => import("./pages/admin/AdminPayments"));
const AdminInvoices = lazy(() => import("./pages/admin/AdminInvoices"));
const AdminTransactions = lazy(() => import("./pages/admin/AdminTransactions"));
const AdminWithdrawals = lazy(() => import("./pages/admin/AdminWithdrawals"));
const AdminTreasury = lazy(() => import("./pages/admin/AdminTreasury"));
const AdminPackages = lazy(() => import("./pages/admin/AdminPackages"));
const AdminPendingTransactions = lazy(() => import("./pages/admin/AdminPendingTransactions"));
const AdminCampaigns = lazy(() => import("./pages/admin/AdminCampaigns"));
const SystemNotifications = lazy(() => import("./pages/SystemNotifications"));
const DiscipleshipJourneys = lazy(() => import("./pages/discipleship/JourneysPage"));
const DiscipleshipWorkflows = lazy(() => import("./pages/discipleship/WorkflowsPage"));
const DiscipleshipJourneyDetail = lazy(() => import("./pages/discipleship/JourneyDetailPage"));
const DiscipleshipPrograms = lazy(() => import("./pages/discipleship/ProgramsPage"));
const DiscipleshipReports = lazy(() => import("./pages/discipleship/DiscipleshipReportsPage"));
const DiscipleshipIntake = lazy(() => import("./pages/discipleship/IntakePage"));

function PageLoader() {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      minHeight: '100vh', fontFamily: 'sans-serif', color: '#888',
    }}>
      Loading…
    </div>
  );
}

interface AppProps {
  Router?: ComponentType<PropsWithChildren>;
  initialPublicPage?: { path: string; Component: ComponentType };
}

const App = ({ Router = BrowserRouter, initialPublicPage }: AppProps) => {
  useEffect(() => {
    const clearCache = () => queryClient.clear();
    window.addEventListener('auth:clear-client-cache', clearCache);
    return () => window.removeEventListener('auth:clear-client-cache', clearCache);
  }, []);

  return (
    <Suspense fallback={<PageLoader />}>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <Router>
            <RouteMetadata />
            <TermsAcceptanceGate />
            <Routes>
              {/* Public routes */}
              <Route element={<PublicLayout />}>
                {publicPages.map(page => {
                  const prepared = initialPublicPage?.path === page.path;
                  const Page = prepared ? initialPublicPage.Component : page.Component;
                  const element = prepared ? <Page /> : <PublicPageBoundary><Page /></PublicPageBoundary>;
                  return <Route key={page.path} path={page.path} element={element} />;
                })}
                <Route path="/events/:id" element={<PublicPageBoundary><PublicEvent /></PublicPageBoundary>} />
                <Route path="/giving/:id" element={<PublicPageBoundary><PublicCampaign /></PublicPageBoundary>} />
                <Route path="/invoice/pay/:token" element={<PublicPageBoundary><PublicInvoicePayment /></PublicPageBoundary>} />
              </Route>

              {/* Public attendance link (no auth) */}
              <Route path="/attendance/enter/:token" element={<PublicAttendanceEntry />} />
              <Route path="/attendance/scan/:token" element={<PublicAttendanceScanner />} />
              <Route path="/check-in/:token" element={<PublicQrCheckInPage />} />
              <Route path="/certificate/:token" element={<CertificateDownload />} />

              {/* Auth routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/register/referrer" element={<ReferrerRegister />} />
              <Route path="/register/member" element={<MemberRegister />} />
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/payment/callback" element={<PaymentCallback />} />

              {/* Dashboard routes */}
              <Route path="/dashboard" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
                <Route index element={<Dashboard />} />
                <Route path="referrals" element={<ReferrerDashboard />} />
                <Route path="referrals/profile" element={<ReferrerProfilePage />} />
                <Route path="referrals/my-referrals" element={<ReferrerReferralsPage />} />
                <Route path="referrals/wallet" element={<ReferrerWalletPage />} />
                <Route path="referrals/payout-settings" element={<ReferrerPayoutSettingsPage />} />
                <Route path="calendar" element={<CalendarPage />} />
                <Route path="events" element={<Events />} />
                <Route path="events/:id/tickets" element={<EventTickets />} />
                <Route path="my-tickets" element={<MyTickets />} />
                <Route path="reminders" element={<Reminders />} />
                <Route path="notifications" element={<SystemNotifications />} />
                <Route path="giving" element={<Giving />} />
                <Route path="donations" element={<Donations />} />
                <Route path="pledges" element={<Pledges />} />
                <Route path="pledges/:id" element={<PledgeDetail />} />
                <Route path="church-profile" element={<ChurchProfileSettings />} />
                <Route path="attendance" element={<Attendance />} />
                <Route path="attendance/services" element={<Navigate to="/dashboard/services" replace />} />
                <Route path="services" element={<Services />} />
                <Route path="attendance/:id" element={<AttendanceDetail />} />
                <Route path="attendance/:id/scan" element={<AttendanceScanner />} />
                <Route path="event-attendance" element={<EventAttendance />} />
                <Route path="communication" element={<Communication />} />
                <Route path="resources" element={<Resources />} />
                <Route path="resource-booking" element={<ResourceBooking />} />
                <Route path="churches" element={<Churches />} />
                <Route path="subaccount/:churchId" element={<Subaccount />} />
                <Route path="performance" element={<Performance />} />
                <Route path="reports" element={<Reports />} />
                <Route path="settings" element={<Settings />} />
                <Route path="users" element={<UsersManagement />} />
                <Route path="users/registration-requests" element={<RegistrationRequests />} />
                <Route path="children" element={<Children />} />
                <Route path="roles" element={<RolesManagement />} />
                <Route path="teams" element={<Teams />} />
                <Route path="teams/:id/members" element={<TeamMembers />} />
                <Route path="cells" element={<Cells />} />
                <Route path="cells/:id" element={<CellDetail />} />
                <Route path="cells/:id/meetings/:meetingId/attendance" element={<CellAttendancePage />} />
                <Route path="discipleship" element={<Navigate to="/dashboard/discipleship/journeys" replace />} />
                <Route path="discipleship/journeys" element={<DiscipleshipJourneys />} />
                <Route path="discipleship/intake" element={<DiscipleshipIntake />} />
                <Route path="discipleship/workflows" element={<DiscipleshipWorkflows />} />
                <Route path="discipleship/programs" element={<DiscipleshipPrograms />} />
                <Route path="discipleship/reports" element={<DiscipleshipReports />} />
                <Route path="discipleship/journeys/:journeyId" element={<DiscipleshipJourneyDetail />} />
                <Route path="packages" element={<Packages />} />
                <Route path="transactions" element={<Transactions />} />
                <Route path="withdrawals" element={<Withdrawals />} />
                <Route path="withdrawals/request" element={<RequestWithdrawal />} />
              </Route>

              {/* Admin routes */}
              <Route path="/admin" element={<AdminProtectedRoute><AdminLayout /></AdminProtectedRoute>}>
                <Route index element={<AdminDashboard />} />
                <Route path="users" element={<AdminUsers />} />
                <Route path="campaigns" element={<AdminCampaigns />} />
                <Route path="users/:id" element={<AdminUserDetail />} />
                <Route path="marketers" element={<AdminMarketers />} />
                <Route path="marketers/:id" element={<AdminMarketerDetail />} />
                <Route path="churches/:id" element={<AdminChurchDetail />} />
                <Route path="payments" element={<AdminPayments />} />
                <Route path="invoices" element={<AdminInvoices />} />
                <Route path="transactions" element={<AdminTransactions />} />
                <Route path="withdrawals" element={<AdminWithdrawals />} />
                <Route path="payouts" element={<AdminWithdrawals />} />
                <Route path="treasury" element={<AdminTreasury />} />
                <Route path="packages" element={<AdminPackages />} />
                <Route path="payment-metadata" element={<AdminPendingTransactions />} />
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Router>
        </TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
    </Suspense>
  );
};

export default App;




