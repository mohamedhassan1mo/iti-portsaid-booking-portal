import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import ProtectedRoute from "./components/ProtectedRoute";
import DashboardLayout from "./components/DashboardLayout";
import ErrorBoundary from "./components/ErrorBoundary";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";

const Rooms = lazy(() => import("./pages/Rooms"));
const SubmitRequest = lazy(() => import("./pages/SubmitRequest"));
const BookEvent = lazy(() => import("./pages/BookEvent"));
const MyReservations = lazy(() => import("./pages/MyReservations"));
const ReservationRequests = lazy(() => import("./pages/ReservationRequests"));
const AdminPanel = lazy(() => import("./pages/AdminPanel"));
const SecurityGate = lazy(() => import("./pages/SecurityGate"));
const Profile = lazy(() => import("./pages/Profile"));

const PageLoader = () => (
  <div className="min-h-[50vh] flex items-center justify-center text-sm text-gray-500">
    Loading...
  </div>
);

function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
          {/* Public Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Protected Routes */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardLayout><Dashboard /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/rooms"
            element={
              <ProtectedRoute allowedRoles={["admin", "instructor", "entityrep"]}>
                <DashboardLayout><Rooms /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/request"
            element={
              <ProtectedRoute allowedRoles={["requester", "instructor", "entityrep", "admin"]}>
                <DashboardLayout><SubmitRequest /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/book-event"
            element={
              <ProtectedRoute allowedRoles={["requester", "instructor", "entityrep", "admin"]}>
                <DashboardLayout><BookEvent /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-reservations"
            element={
              <ProtectedRoute allowedRoles={["admin", "instructor", "entityrep", "requester"]}>
                <DashboardLayout><MyReservations /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <DashboardLayout><ReservationRequests /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <DashboardLayout><AdminPanel /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/gate"
            element={
              <ProtectedRoute allowedRoles={["security", "admin"]}>
                <DashboardLayout><SecurityGate /></DashboardLayout>
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <DashboardLayout><Profile /></DashboardLayout>
              </ProtectedRoute>
            }
          />

          {/* Catch all */}
          <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  </ThemeProvider>
  );
}

export default App;
