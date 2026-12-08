import { useState, useEffect } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { getAllRooms } from "../services/roomService";
import { getMyReservations, getPendingReservations } from "../services/reservationService";
import { getApprovedReservationsReport } from "../services/reportService";
import { getAllUsers } from "../services/userService";

const StatCard = ({ title, value, subtitle, color, onClick }) => (
  <div
    onClick={onClick}
    className={`bg-white rounded-2xl shadow-sm p-6 flex items-center justify-between border border-gray-100 ${onClick ? "cursor-pointer hover:shadow-md transition" : ""}`}
  >
    <div>
      <p className="text-sm text-gray-500">{title}</p>
      <p className="text-3xl font-bold text-gray-800 mt-1">{value}</p>
      {subtitle && <p className="text-xs text-gray-400 mt-1">{subtitle}</p>}
    </div>
    <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-lg ${color}`}>
      {value}
    </div>
  </div>
);

const Dashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    roomsCount: 0,
    myCount: 0,
    myApproved: 0,
    myPending: 0,
    pendingRequests: 0,
    approvedBookings: 0,
    usersCount: 0,
  });

  useEffect(() => {
    if (!user || user.role === "security") return;

    const load = async () => {
      try {
        const myRes = await getMyReservations();
        const next = {
          roomsCount: 0,
          myCount: myRes.length,
          myApproved: myRes.filter((r) => r.status === "Approved").length,
          myPending: myRes.filter((r) => r.status === "Pending").length,
          pendingRequests: 0,
          approvedBookings: 0,
          usersCount: 0,
        };

        if (user.role === "admin") {
          const [rooms, pending, calendar, users] = await Promise.all([
            getAllRooms(),
            getPendingReservations(),
            getApprovedReservationsReport(),
            getAllUsers(),
          ]);
          next.roomsCount = rooms.length;
          next.pendingRequests = pending.length;
          next.approvedBookings = calendar.filter((r) => r.status === "Approved").length;
          next.usersCount = users.length;
        } else if (user.role === "instructor" || (user.role === "entityrep" && user.isEntityVerified)) {
          const rooms = await getAllRooms();
          next.roomsCount = rooms.length;
        }

        setStats(next);
      } catch (err) {
        console.error("Failed to load dashboard stats:", err);
      }
    };

    load();
  }, [user]);

  if (user?.role === "security") {
    return <Navigate to="/gate" replace />;
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Banner */}
      <div className="bg-[#961d2c] rounded-2xl p-6 text-white">
        <h1 className="text-2xl font-bold">Welcome back, {user?.name}!</h1>
        <p className="text-red-100 text-sm mt-1">
          {user?.positionTitle ? `${user.positionTitle}` : user?.rawRole}
          {user?.entityName ? ` • ${user.entityName}` : ""} —{" "}
          {new Date().toLocaleDateString("en-US", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
          })}
        </p>
      </div>

      {/* Admin View */}
      {user?.role === "admin" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Pending Review"
              value={stats.pendingRequests}
              subtitle="Requests awaiting room assignment"
              color="bg-yellow-100 text-yellow-700"
              onClick={() => navigate("/requests")}
            />
            <StatCard
              title="Confirmed Bookings"
              value={stats.approvedBookings}
              subtitle="Active approved & entity lists"
              color="bg-green-100 text-green-700"
              onClick={() => navigate("/gate")}
            />
            <StatCard
              title="Building Spaces"
              value={stats.roomsCount}
              subtitle="Rooms, labs, theater & cafeteria"
              color="bg-red-100 text-[#961d2c]"
              onClick={() => navigate("/rooms")}
            />
            <StatCard
              title="Registered Accounts"
              value={stats.usersCount}
              subtitle="Manage entities, passwords & roles"
              color="bg-blue-100 text-blue-700"
              onClick={() => navigate("/admin")}
            />
          </div>

          <div className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100">
            <h2 className="text-lg font-bold text-gray-800 mb-4">Manager Quick Actions</h2>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => navigate("/requests")} className="px-4 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition">
                Review Pending Requests ({stats.pendingRequests})
              </button>
              <button onClick={() => navigate("/rooms")} className="px-4 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-medium hover:bg-red-50 transition">
                All Rooms & Live Calendar
              </button>
              <button onClick={() => navigate("/gate")} className="px-4 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition">
                Open Security Gate View
              </button>
              <button onClick={() => navigate("/admin")} className="px-4 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition">
                Manage Rooms, Entities & Passwords
              </button>
            </div>
          </div>
        </>
      )}

      {/* Instructor View */}
      {user?.role === "instructor" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              title="My Assigned ITI Rooms"
              value={stats.roomsCount}
              subtitle="Auto-approved upon booking"
              color="bg-red-100 text-[#961d2c]"
              onClick={() => navigate("/rooms")}
            />
            <StatCard
              title="My Confirmed Bookings"
              value={stats.myApproved}
              subtitle="Includes recurring courses"
              color="bg-green-100 text-green-700"
              onClick={() => navigate("/my-reservations")}
            />
            <StatCard
              title="Pending Event Requests"
              value={stats.myPending}
              subtitle="Shared spaces awaiting manager"
              color="bg-yellow-100 text-yellow-700"
              onClick={() => navigate("/my-reservations")}
            />
          </div>

          <div className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100">
            <h2 className="text-lg font-bold text-gray-800 mb-4">Quick Actions</h2>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => navigate("/rooms")} className="px-4 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition">
                Book My ITI Rooms (Auto-Accept)
              </button>
              <button onClick={() => navigate("/book-event")} className="px-4 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-medium hover:bg-red-50 transition">
                Book an Event (Theater / Cafeteria / Workspace)
              </button>
              <button onClick={() => navigate("/my-reservations")} className="px-4 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition">
                My Bookings & Gate Passes
              </button>
            </div>
          </div>
        </>
      )}

      {/* Entity Rep View (Creativa / NTI) */}
      {user?.role === "entityrep" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              title={`${user.entityName || "Entity"} Rooms`}
              value={stats.roomsCount}
              subtitle="Auto-Accept once attendee list is uploaded"
              color="bg-red-100 text-[#961d2c]"
              onClick={() => navigate("/rooms")}
            />
            <StatCard
              title="Logged / Approved Sessions"
              value={stats.myApproved}
              subtitle="Visible to Manager & Security"
              color="bg-green-100 text-green-700"
              onClick={() => navigate("/my-reservations")}
            />
            <StatCard
              title="Pending Requests"
              value={stats.myPending}
              subtitle="Shared spaces awaiting ITI Manager"
              color="bg-yellow-100 text-yellow-700"
              onClick={() => navigate("/my-reservations")}
            />
          </div>

          <div className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100">
            <h2 className="text-lg font-bold text-gray-800 mb-4">Quick Actions</h2>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => navigate("/rooms")} className="px-4 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition">
                Submit Schedule & Attendee Lists (Auto-Accept)
              </button>
              <button onClick={() => navigate("/book-event")} className="px-4 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-medium hover:bg-red-50 transition">
                Book an Event Package (Theater / Cafeteria)
              </button>
            </div>
          </div>
        </>
      )}

      {/* General Requester / Event Organizer View — NO room inventory or calendar shown! */}
      {user?.role === "requester" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard title="Total Submitted Requests" value={stats.myCount} color="bg-blue-100 text-blue-700" onClick={() => navigate("/my-reservations")} />
            <StatCard title="Approved Passes" value={stats.myApproved} subtitle="Confirmed & sent to gate security" color="bg-green-100 text-green-700" onClick={() => navigate("/my-reservations")} />
            <StatCard title="Under Manager Review" value={stats.myPending} color="bg-yellow-100 text-yellow-700" onClick={() => navigate("/my-reservations")} />
          </div>

          <div className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-gray-800">Hosting an Event or Requesting a Space?</h2>
              <p className="text-sm text-gray-500 mt-1">
                Use <strong>Book an Event</strong> to bundle Theater + Cafeteria + Ground Workspace in one request, or submit an individual room request.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <button
                onClick={() => navigate("/book-event")}
                className="px-5 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition"
              >
                Book an Event
              </button>
              <button
                onClick={() => navigate("/request")}
                className="px-5 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-semibold hover:bg-red-50 transition"
              >
                Room Request
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default Dashboard;
