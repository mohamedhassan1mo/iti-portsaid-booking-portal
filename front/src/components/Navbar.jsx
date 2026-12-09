import { useState, useEffect } from "react";
import { useAuth } from "../contexts/AuthContext";
import { getMyNotifications, markNotificationAsRead, markAllNotificationsAsRead } from "../services/notificationService";
import ThemeToggle from "./ThemeToggle";
import itiLogo from "../assets/images/iti-portsaid-logo.png";


const Navbar = ({ onMenuClick }) => {
  const { user, logout } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);

  useEffect(() => {
    if (!user) return;

    const fetchNotifications = async () => {
      try {
        const data = await getMyNotifications();
        setNotifications(data);
      } catch (err) {
        console.error("Failed to fetch notifications", err);
      }
    };

    fetchNotifications();
    const intervalId = setInterval(fetchNotifications, 15000);
    return () => clearInterval(intervalId);
  }, [user]);

  const handleMarkAsRead = async (id) => {
    try {
      await markNotificationAsRead(id);
      setNotifications(notifications.map(n => n.id === id ? { ...n, isRead: true } : n));
    } catch (err) {
      console.error("Failed to mark notification as read", err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await markAllNotificationsAsRead();
      setNotifications(notifications.map(n => ({ ...n, isRead: true })));
    } catch (err) {
      console.error("Failed to mark all notifications as read", err);
    }
  };

  const unreadCount = notifications.filter(n => !n.isRead).length;


  return (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-white shadow-md h-16 flex items-center justify-between px-4 md:px-6">

      {/* Left: Hamburger + Logo */}
      <div className="flex items-center gap-3">
        {/* Hamburger - mobile only */}
        <button
          onClick={onMenuClick}
          className="md:hidden text-gray-600 hover:text-[#961d2c] transition"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none"
            viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        {/* Logo */}
        <div className="flex items-center gap-2">
          <img
            src={itiLogo}
            alt="ITI Portsaid Branch"
            className="w-10 h-10 object-contain rounded-lg"
          />
          <span className="font-bold text-[#961d2c] text-lg hidden sm:block">
            {user?.role === "security" ? "بوابة حجوزات ITI بورسعيد" : "ITI Portsaid Booking Portal"}
          </span>
        </div>
      </div>

      {/* Right: User Menu & Notifications */}
      <div className="flex items-center gap-3">
        <ThemeToggle isArabic={user?.role === "security"} />

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => {
              setNotificationsOpen(!notificationsOpen);
              setDropdownOpen(false);
            }}
            className="p-2 text-gray-500 hover:bg-gray-100 rounded-full transition relative"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 h-4 w-4 bg-red-500 rounded-full border-2 border-white text-[10px] text-white flex items-center justify-center font-bold">
                {unreadCount}
              </span>
            )}
          </button>


          {/* Notifications Dropdown */}
          {notificationsOpen && (
            <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-lg border border-gray-100 py-2 z-50">
              <div className="px-4 py-2 border-b border-gray-100 flex justify-between items-center">
                <span className="text-sm font-bold text-gray-800">
                  {user?.role === "security" ? "الإشعارات" : "Notifications"}
                </span>
                <button
                  onClick={handleMarkAllAsRead}
                  className="text-xs text-[#961d2c] hover:underline"
                >
                  {user?.role === "security" ? "تحديد الكل كمقروء" : "Mark all read"}
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-gray-400 text-center">
                    {user?.role === "security" ? "لا توجد إشعارات حالياً" : "No notifications yet"}
                  </p>
                ) : (
                  notifications.map(n => (
                    <div
                      key={n.id}
                      onClick={() => !n.isRead && handleMarkAsRead(n.id)}
                      className={`px-4 py-3 hover:bg-gray-50 border-b border-gray-50 cursor-pointer ${!n.isRead ? "bg-red-50" : ""}`}
                    >
                      <p className={`text-sm ${!n.isRead ? "text-gray-900 font-medium" : "text-gray-600"}`}>
                        {n.message}
                      </p>
                      <span className="text-xs text-gray-400 mt-1 block">
                        {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))
                )}
              </div>

            </div>
          )}
        </div>

        {/* User Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setDropdownOpen(!dropdownOpen);
              setNotificationsOpen(false);
            }}
            className="flex items-center gap-2 hover:bg-gray-100 rounded-lg px-3 py-2 transition"
          >
            {/* Avatar */}
            <div className="w-8 h-8 bg-[#961d2c] rounded-full flex items-center justify-center">
              <span className="text-white font-semibold text-sm">
                {user?.name?.charAt(0).toUpperCase() || "U"}
              </span>
            </div>
            {/* Name + Role */}
            <div className="hidden sm:flex flex-col items-start">
              <span className="text-sm font-semibold text-gray-800 leading-none">
                {user?.name || "User"}
              </span>
              <span className="text-xs text-gray-400 capitalize">
                {user?.role === "security" ? "أمن البوابة" : (user?.role || "role")}
              </span>
            </div>
            {/* Arrow */}
            <svg xmlns="http://www.w3.org/2000/svg"
              className={`w-4 h-4 text-gray-400 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {/* Dropdown Menu */}
          {dropdownOpen && (
            <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-gray-100 py-2 z-50">
              {/* User Info */}
              <div className="px-4 py-2 border-b border-gray-100">
                <p className="text-sm font-semibold text-gray-800">{user?.name}</p>
                <p className="text-xs text-gray-400 capitalize">
                  {user?.role === "security" ? "أمن البوابة" : user?.role}
                </p>
              </div>

              {/* Profile */}
              {/* <button className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none"
                  viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                Profile
              </button> */}

              {/* Logout */}
              <button
                onClick={() => { logout(); setDropdownOpen(false); }}
                className="w-full text-left px-4 py-2 text-sm text-[#961d2c] hover:bg-red-50 transition flex items-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none"
                  viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                {user?.role === "security" ? "تسجيل الخروج" : "Logout"}
              </button>
            </div>
          )
          }
        </div>
      </div>
    </nav>
  );
};

export default Navbar;