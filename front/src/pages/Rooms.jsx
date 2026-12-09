import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import RoomCard from "../components/RoomCard";
import { getAllRooms, getRoomById } from "../services/roomService";
import { createReservation } from "../services/reservationService";
import { getApprovedReservationsReport } from "../services/reportService";
import { getPublicMeta } from "../services/metaService";
import { uploadAttendeeList, getDownloadUrl } from "../services/fileService";
import { useAuth } from "../contexts/AuthContext";
import AttendeeListPicker from "../components/AttendeeListPicker";
import { Calendar, dateFnsLocalizer } from "react-big-calendar";
import format from "date-fns/format";
import parse from "date-fns/parse";
import startOfWeek from "date-fns/startOfWeek";
import getDay from "date-fns/getDay";
import "react-big-calendar/lib/css/react-big-calendar.css";
import enUS from "date-fns/locale/en-US";

const locales = { "en-US": enUS };
const localizer = dateFnsLocalizer({ format, parse, startOfWeek, getDay, locales });
const WEEKDAYS = [
  { key: 0, label: "Sun" },
  { key: 1, label: "Mon" },
  { key: 2, label: "Tue" },
  { key: 3, label: "Wed" },
  { key: 4, label: "Thu" },
  { key: 5, label: "Fri" },
  { key: 6, label: "Sat" },
];

const Rooms = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ floor: "", type: "", bookingMode: "", minCapacity: "" });
  const [viewMode, setViewMode] = useState("list");
  const [calendarView, setCalendarView] = useState("week");
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedEvent, setSelectedEvent] = useState(null);

  // Booking Modal State
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [resFormData, setResFormData] = useState({
    date: "",
    startTime: "09:00",
    endTime: "11:00",
    expectedAttendees: "20",
    purpose: "",
    justification: "",
    recurrenceFrequency: "none",
    recurrenceWeeks: "2",
    daysOfWeek: [],
  });
  const [listMode, setListMode] = useState("later");
  const [attendeeFile, setAttendeeFile] = useState(null);
  const [saveAsRoster, setSaveAsRoster] = useState(false);
  const [resError, setResError] = useState("");
  const [resSuccess, setResSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [detailRoom, setDetailRoom] = useState(null);

  const fetchData = async () => {
    try {
      const [roomsData, calendarData, metaData] = await Promise.all([
        getAllRooms(),
        getApprovedReservationsReport(),
        getPublicMeta(),
      ]);
      setRooms(Array.isArray(roomsData) ? roomsData : []);
      setRoomTypes(metaData?.roomTypes || []);

      const formattedEvents = (Array.isArray(calendarData) ? calendarData : []).map((res) => ({
        ...res,
        title: `${res.roomName} — ${res.purpose}`,
        start: new Date(res.startTime),
        end: new Date(res.endTime),
      }));
      setEvents(formattedEvents);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load room data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const clearFilters = () => {
    setFilters({ floor: "", type: "", bookingMode: "", minCapacity: "" });
    setSearch("");
  };

  const filteredRooms = rooms.filter((room) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      room.name?.toLowerCase().includes(q) ||
      String(room.id).includes(q) ||
      room.type?.toLowerCase().includes(q) ||
      room.entityName?.toLowerCase().includes(q) ||
      room.amenities?.toLowerCase().includes(q);
    const matchFloor = filters.floor !== "" ? room.floor === parseInt(filters.floor) : true;
    const matchType = filters.type ? room.type?.toLowerCase() === filters.type.toLowerCase() : true;
    const matchMode = filters.bookingMode ? room.bookingMode === filters.bookingMode : true;
    const matchCapacity = filters.minCapacity ? room.capacity >= parseInt(filters.minCapacity) : true;
    return matchSearch && matchFloor && matchType && matchMode && matchCapacity;
  });

  const handleReserveClick = (room) => {
    setSelectedRoom(room);
    setResFormData({
      date: "",
      startTime: "09:00",
      endTime: "11:00",
      expectedAttendees: String(Math.min(room.capacity, 25)),
      purpose: "",
      justification: "",
      recurrenceFrequency: "none",
      recurrenceWeeks: "2",
      daysOfWeek: [],
    });
    const requiresList = user?.role === "entityrep" && room?.bookingMode === "ListOnly";
    setListMode(user?.hasSavedRoster ? "saved" : requiresList ? "upload" : "later");
    setAttendeeFile(null);
    setSaveAsRoster(false);
    setResError("");
    setResSuccess("");
  };

  const toggleWeekday = (dow) => {
    setResFormData((prev) => ({
      ...prev,
      daysOfWeek: prev.daysOfWeek.includes(dow)
        ? prev.daysOfWeek.filter((d) => d !== dow)
        : [...prev.daysOfWeek, dow],
    }));
  };

  const handleViewDetails = async (room) => {
    try {
      const fullRoom = await getRoomById(room.id);
      setDetailRoom(fullRoom);
    } catch {
      setDetailRoom(room);
    }
  };

  const handleReserveSubmit = async () => {
    if (submittingRef.current) return;
    setResError("");
    setResSuccess("");

    if (!resFormData.date || !resFormData.startTime || !resFormData.endTime || !resFormData.purpose.trim()) {
      setResError("Please fill in date, start/end time, and purpose.");
      return;
    }

    const startDt = new Date(`${resFormData.date}T${resFormData.startTime}`);
    const endDt = new Date(`${resFormData.date}T${resFormData.endTime}`);
    if (startDt <= new Date()) {
      setResError("Start time must be in the future.");
      return;
    }
    const diffMins = (endDt - startDt) / (1000 * 60);
    if (diffMins < 30) {
      setResError("Reservation must be at least 30 minutes.");
      return;
    }
    if (diffMins > 12 * 60) {
      setResError("Reservation cannot exceed 12 hours per session.");
      return;
    }

    const requiresList = user?.role === "entityrep" && selectedRoom?.bookingMode === "ListOnly";
    if (requiresList && listMode !== "saved" && !attendeeFile) {
      setResError("An attendee list file (PDF / Excel / CSV) or saved team roster is required for this List-Only room.");
      return;
    }
    if (listMode === "upload" && !attendeeFile) {
      setResError("Please select an attendee list file or choose another option.");
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      let uploaded = null;
      if (listMode === "upload" && attendeeFile) {
        uploaded = await uploadAttendeeList(attendeeFile, {
          eventTitle: resFormData.purpose.trim(),
          eventDate: resFormData.date,
        });
      }

      const payload = {
        roomId: selectedRoom.id,
        bookingKind: requiresList ? "EntityList" : "Regular",
        startTime: startDt.toISOString(),
        endTime: endDt.toISOString(),
        expectedAttendees: Math.max(Number(resFormData.expectedAttendees || 1), 1),
        purpose: resFormData.purpose.trim(),
        justification: resFormData.justification.trim(),
        useSavedRoster: listMode === "saved",
        saveAsDefaultRoster: listMode === "upload" && saveAsRoster && Boolean(uploaded),
        attendeeListUrl: uploaded?.url || null,
        attendeeListName: uploaded?.fileName || null,
        recurrence:
          resFormData.recurrenceFrequency !== "none"
            ? {
                frequency: resFormData.recurrenceFrequency,
                weeks: Number(resFormData.recurrenceWeeks || 1),
                occurrences: Number(resFormData.recurrenceWeeks || 1),
                daysOfWeek: resFormData.daysOfWeek,
              }
            : undefined,
      };

      const res = await createReservation(payload);
      if (listMode === "upload" && saveAsRoster && uploaded) {
        await refreshUser();
      }
      setResSuccess(res.message || "Booking confirmed!");
      await fetchData();
      setTimeout(() => {
        setSelectedRoom(null);
        submittingRef.current = false;
        setSubmitting(false);
      }, 1600);
    } catch (err) {
      setResError(err.response?.data?.error || err.message || "Failed to create reservation.");
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="p-12 text-center text-gray-500">Loading rooms & calendar...</div>;
  }

  if (error) {
    return (
      <div className="bg-white rounded-2xl shadow-sm p-12 text-center">
        <p className="text-red-500 font-medium">{error}</p>
      </div>
    );
  }

  const pageTitle =
    user?.role === "admin"
      ? "All Building Spaces & Calendar"
      : user?.role === "instructor"
        ? "My Assigned ITI Rooms"
        : `${user?.entityName || "Entity"} Rooms & Schedule`;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">{pageTitle}</h1>
          <p className="text-gray-500 text-sm mt-1">
            {user?.role === "instructor"
              ? "Bookings on your assigned ITI rooms are auto-accepted immediately."
              : user?.role === "entityrep"
                ? "Submit schedules and attendee lists for your entity's rooms."
                : "Full live overview of every space, lab, theater, cafeteria, and workspace."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-gray-200/70 p-1 rounded-xl flex gap-1">
            <button
              onClick={() => setViewMode("list")}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition ${
                viewMode === "list" ? "bg-white shadow-sm text-gray-800" : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Rooms ({filteredRooms.length})
            </button>
            <button
              onClick={() => setViewMode("calendar")}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition ${
                viewMode === "calendar" ? "bg-white shadow-sm text-gray-800" : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Calendar View
            </button>
          </div>
        </div>
      </div>

      {viewMode === "list" ? (
        <>
          <input
            type="text"
            placeholder="Search by room name, ID, type, entity, or amenities..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-4 py-2.5 bg-white border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-[#961d2c] text-sm"
          />

          <div className="flex flex-col lg:flex-row gap-6">
            {/* Filters */}
            <div className="w-full lg:w-64 bg-white rounded-2xl shadow-sm border border-gray-100 p-5 h-fit flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-gray-800">Filters</h2>
                <button onClick={clearFilters} className="text-xs text-[#961d2c] hover:underline">
                  Clear all
                </button>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1.5">Floor</label>
                <select
                  value={filters.floor}
                  onChange={(e) => setFilters({ ...filters, floor: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                >
                  <option value="">All Floors</option>
                  <option value="0">Ground Floor</option>
                  <option value="1">First Floor</option>
                  <option value="2">Second Floor</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1.5">Space Type</label>
                <select
                  value={filters.type}
                  onChange={(e) => setFilters({ ...filters, type: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                >
                  <option value="">All Types</option>
                  {roomTypes.map((t) => (
                    <option key={t.id} value={t.name}>{t.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1.5">Booking Policy</label>
                <select
                  value={filters.bookingMode}
                  onChange={(e) => setFilters({ ...filters, bookingMode: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                >
                  <option value="">All Policies</option>
                  <option value="RequiresApproval">Requires Approval</option>
                  <option value="ListOnly">Auto-Accept (List Only)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1.5">Min Capacity</label>
                <input
                  type="number"
                  value={filters.minCapacity}
                  onChange={(e) => setFilters({ ...filters, minCapacity: e.target.value })}
                  placeholder="e.g. 25"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>
            </div>

            {/* Grid */}
            <div className="flex-1">
              {filteredRooms.length === 0 ? (
                <div className="bg-white rounded-2xl shadow-sm p-12 text-center">
                  <p className="text-gray-500 font-medium">No rooms assigned or matching your filters.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredRooms.map((room) => (
                    <RoomCard
                      key={room.id}
                      room={room}
                      onReserve={handleReserveClick}
                      onViewDetails={handleViewDetails}
                      onEdit={user?.role === "admin" ? (r) => navigate(`/admin?editRoom=${r.id}`) : undefined}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-[620px]">
          <Calendar
            localizer={localizer}
            events={events}
            startAccessor="start"
            endAccessor="end"
            style={{ height: "100%" }}
            view={calendarView}
            onView={setCalendarView}
            date={calendarDate}
            onNavigate={setCalendarDate}
            views={["week", "day", "agenda"]}
            min={new Date(2020, 1, 1, 7, 0, 0)}
            max={new Date(2020, 1, 1, 23, 0, 0)}
            onSelectEvent={(evt) => setSelectedEvent(evt)}
            eventPropGetter={(event) => ({
              className: `${
                event.status === "Pending" ? "bg-amber-500" : "bg-[#961d2c]"
              } text-white rounded border-none text-[11px] px-1.5 py-0.5 cursor-pointer`,
            })}
          />
        </div>
      )}

      {/* Calendar Event Details Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-mono font-bold text-[#961d2c]">{selectedEvent.referenceCode}</span>
                <h2 className="text-lg font-bold text-gray-800">{selectedEvent.purpose}</h2>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  selectedEvent.status === "Approved" ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"
                }`}
              >
                {selectedEvent.status}
              </span>
            </div>
            <div className="text-sm text-gray-600 flex flex-col gap-2 bg-gray-50 rounded-xl p-4">
              <p><strong>Space(s):</strong> {selectedEvent.roomName}</p>
              <p><strong>Organizer:</strong> {selectedEvent.studentName} ({selectedEvent.entityName})</p>
              <p><strong>Phone:</strong> {selectedEvent.requesterPhone || "—"}</p>
              <p><strong>Date:</strong> {new Date(selectedEvent.startTime).toLocaleDateString()}</p>
              <p>
                <strong>Time:</strong>{" "}
                {new Date(selectedEvent.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} -{" "}
                {new Date(selectedEvent.endTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </p>
              <p><strong>Expected Attendees:</strong> {selectedEvent.expectedAttendees}</p>
              {selectedEvent.hasAttendeeList && (
                <a
                  href={getDownloadUrl(selectedEvent.attendeeListUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#961d2c] font-semibold hover:underline mt-1 inline-block"
                >
                  Download Attendee List ({selectedEvent.attendeeListName})
                </a>
              )}
            </div>
            <button
              onClick={() => setSelectedEvent(null)}
              className="w-full py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Direct Booking / Entity List Modal (with Recurrence & File Upload) */}
      {selectedRoom && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-bold text-gray-800">
                {user?.role === "entityrep" && selectedRoom.bookingMode === "ListOnly"
                  ? `Submit Schedule & List — ${selectedRoom.name}`
                  : `Book ${selectedRoom.name}`}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {selectedRoom.entityName} • Capacity: {selectedRoom.capacity} •{" "}
                {user?.role === "instructor"
                  ? "Auto-Accepted immediately"
                  : selectedRoom.bookingMode === "ListOnly"
                    ? "Auto-Accept (List Only — attendee file required)"
                    : "Manager review"}
              </p>
            </div>

            {resError && <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">{resError}</p>}
            {resSuccess && <p className="text-sm text-green-700 bg-green-50 px-3 py-2 rounded-lg">{resSuccess}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-600">Date *</label>
                <input
                  type="date"
                  value={resFormData.date}
                  onChange={(e) => setResFormData({ ...resFormData, date: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-600">Start Time *</label>
                <input
                  type="time"
                  value={resFormData.startTime}
                  onChange={(e) => setResFormData({ ...resFormData, startTime: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-600">End Time *</label>
                <input
                  type="time"
                  value={resFormData.endTime}
                  onChange={(e) => setResFormData({ ...resFormData, endTime: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-600">Session / Track Title *</label>
                <input
                  type="text"
                  value={resFormData.purpose}
                  onChange={(e) => setResFormData({ ...resFormData, purpose: e.target.value })}
                  placeholder="e.g. Full-Stack Track Lab / NTI Cybersecurity"
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-600">Attendees</label>
                <input
                  type="number"
                  min="1"
                  value={resFormData.expectedAttendees}
                  onChange={(e) => setResFormData({ ...resFormData, expectedAttendees: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>
            </div>

            {/* Recurrence */}
            <div className="bg-gray-50 rounded-xl p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs font-semibold text-gray-700">Repeat Schedule (Optional)</label>
                <select
                  value={resFormData.recurrenceFrequency}
                  onChange={(e) => setResFormData({ ...resFormData, recurrenceFrequency: e.target.value })}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs bg-white outline-none focus:ring-2 focus:ring-[#961d2c]"
                >
                  <option value="none">One-time only</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly (Select weekdays)</option>
                </select>
              </div>

              {resFormData.recurrenceFrequency !== "none" && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-gray-600">
                      {resFormData.recurrenceFrequency === "daily" ? "Number of days (max 30):" : "Number of weeks (max 12):"}
                    </span>
                    <input
                      type="number"
                      min="1"
                      max={resFormData.recurrenceFrequency === "daily" ? "30" : "12"}
                      value={resFormData.recurrenceWeeks}
                      onChange={(e) => setResFormData({ ...resFormData, recurrenceWeeks: e.target.value })}
                      className="w-20 px-2 py-1 border border-gray-300 rounded-lg bg-white text-xs"
                    />
                  </div>
                  {resFormData.recurrenceFrequency === "weekly" && (
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map((d) => (
                        <button
                          type="button"
                          key={d.key}
                          onClick={() => toggleWeekday(d.key)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                            resFormData.daysOfWeek.includes(d.key)
                              ? "bg-[#961d2c] text-white border-[#961d2c]"
                              : "bg-white text-gray-600 border-gray-300"
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Attendee List Upload */}
            <AttendeeListPicker
              user={user}
              mode={listMode}
              setMode={setListMode}
              file={attendeeFile}
              setFile={setAttendeeFile}
              saveAsRoster={saveAsRoster}
              setSaveAsRoster={setSaveAsRoster}
              required={user?.role === "entityrep" && selectedRoom.bookingMode === "ListOnly"}
            />

            <div className="flex gap-3 mt-1">
              <button
                onClick={() => setSelectedRoom(null)}
                disabled={submitting}
                className="flex-1 py-2.5 border border-gray-300 text-gray-600 rounded-xl text-sm hover:bg-gray-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleReserveSubmit}
                disabled={submitting || Boolean(resSuccess)}
                className="flex-1 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition disabled:opacity-50"
              >
                {submitting ? "Saving..." : "Confirm Booking"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Room Details Modal */}
      {detailRoom && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-xl font-bold text-gray-800">{detailRoom.name}</h2>
                <p className="text-xs text-gray-400">#{detailRoom.id} • {detailRoom.entityName} • {detailRoom.type}</p>
              </div>
              <button onClick={() => setDetailRoom(null)} className="text-gray-400 hover:text-gray-700 font-bold text-lg">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm bg-gray-50 rounded-xl p-4">
              <div><span className="text-gray-400 text-xs block">Floor</span><strong>{detailRoom.floor}</strong></div>
              <div><span className="text-gray-400 text-xs block">Capacity</span><strong>{detailRoom.capacity} people</strong></div>
              <div><span className="text-gray-400 text-xs block">Policy</span><strong>{detailRoom.bookingMode === "ListOnly" ? "List Only" : "Requires Approval"}</strong></div>
              <div><span className="text-gray-400 text-xs block">Status</span><strong>{detailRoom.isActive ? "Active" : "Inactive"}</strong></div>
            </div>
            {detailRoom.amenities && (
              <div className="flex flex-wrap gap-2">
                {detailRoom.amenities.split(",").map((a, i) => (
                  <span key={i} className="px-2.5 py-1 bg-gray-100 rounded-lg text-xs text-gray-700">{a.trim()}</span>
                ))}
              </div>
            )}
            <div className="flex gap-3">
              <button onClick={() => setDetailRoom(null)} className="flex-1 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm">
                Close
              </button>
              {detailRoom.isActive && (
                <button
                  onClick={() => {
                    const rm = detailRoom;
                    setDetailRoom(null);
                    handleReserveClick(rm);
                  }}
                  className="flex-1 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623]"
                >
                  Book This Space
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Rooms;
