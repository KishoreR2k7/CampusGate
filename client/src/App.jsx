import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './components/ui';
import { ProtectedRoute } from './components/ProtectedRoute';
import { DemoRoleSwitcher } from './components/DemoRoleSwitcher';
import { DemoAdminControls } from './components/DemoAdminControls';
import { StudentLayout } from './layouts/StudentLayout';
import { StaffLayout } from './layouts/StaffLayout';
import { LoginPage } from './pages/LoginPage';
import { VerifyStudentPage } from './pages/student/VerifyStudentPage';
import { StudentHomePage } from './pages/student/StudentHomePage';
import { RestaurantMenuPage } from './pages/student/RestaurantMenuPage';
import { CaptainPage } from './pages/student/CaptainPage';
import { ComboCartPage } from './pages/student/ComboCartPage';
import { CheckoutPage } from './pages/student/CheckoutPage';
import { StudentTrackPage } from './pages/student/StudentTrackPage';
import { OrderTrackDetailPage } from './pages/student/OrderTrackDetailPage';
import { StudentProfilePage } from './pages/student/StudentProfilePage';
import { SquadHubPage } from './pages/student/SquadHubPage';
import { SquadPage } from './pages/student/SquadPage';
import { JoinSquadPage } from './pages/student/JoinSquadPage';
import { GateDeskPage } from './pages/gate/GateDeskPage';
import { WardenTonightPage } from './pages/warden/WardenTonightPage';
import { WardenSettingsPage } from './pages/warden/WardenSettingsPage';
import { OpsWindowBoardPage } from './pages/ops/OpsWindowBoardPage';
import { OpsSimulatorPage } from './pages/ops/OpsSimulatorPage';
import { AdminCampusesPage } from './pages/admin/AdminCampusesPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminRestaurantsPage } from './pages/admin/AdminRestaurantsPage';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { roleHomePath } from './auth/permissions';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function TitleSync() {
  const location = useLocation();
  useEffect(() => {
    document.title = 'Campus Gate';
  }, [location.pathname]);
  return null;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={roleHomePath(user.role)} replace />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <TitleSync />
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<LoginPage />} />

              {/* Roommate squad invite deep link */}
              <Route
                path="/join/:code"
                element={
                  <ProtectedRoute roles={['student']}>
                    <JoinSquadPage />
                  </ProtectedRoute>
                }
              />

              {/* Student routes (390px mobile frame) */}
              <Route
                path="/app"
                element={
                  <ProtectedRoute roles={['student']}>
                    <StudentLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="verify" element={<VerifyStudentPage />} />
                <Route path="home" element={<StudentHomePage />} />
                <Route path="restaurant/:id" element={<RestaurantMenuPage />} />
                <Route path="captain" element={<CaptainPage />} />
                <Route path="cart" element={<ComboCartPage />} />
                <Route path="checkout" element={<CheckoutPage />} />
                <Route path="squad" element={<SquadHubPage />} />
                <Route path="squad/:id" element={<SquadPage />} />
                <Route path="track" element={<StudentTrackPage />} />
                <Route path="track/:id" element={<OrderTrackDetailPage />} />
                <Route path="profile" element={<StudentProfilePage />} />
                <Route path="*" element={<Navigate to="/app/home" replace />} />
              </Route>

              {/* Warden routes */}
              <Route
                path="/warden"
                element={
                  <ProtectedRoute roles={['warden', 'super_admin']}>
                    <StaffLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<WardenTonightPage />} />
                <Route path="settings" element={<WardenSettingsPage />} />
              </Route>

              {/* Gate staff routes */}
              <Route
                path="/gate"
                element={
                  <ProtectedRoute roles={['gate_staff', 'super_admin']}>
                    <StaffLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<GateDeskPage />} />
              </Route>

              {/* Ops routes */}
              <Route
                path="/ops"
                element={
                  <ProtectedRoute roles={['ops', 'super_admin']}>
                    <StaffLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<OpsWindowBoardPage />} />
                <Route path="simulator" element={<OpsSimulatorPage />} />
              </Route>

              {/* Super Admin routes */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute roles={['super_admin']}>
                    <StaffLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<AdminCampusesPage />} />
                <Route path="campuses" element={<AdminCampusesPage />} />
                <Route path="users" element={<AdminUsersPage />} />
                <Route path="restaurants" element={<AdminRestaurantsPage />} />
                <Route path="audit" element={<AdminAuditPage />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>

            <DemoRoleSwitcher />
            <DemoAdminControls />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
