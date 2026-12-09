import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { getPublicMeta } from "../services/metaService";
import { createReservation } from "../services/reservationService";
import { uploadAttendeeList } from "../services/fileService";
import { useAuth } from "../contexts/AuthContext";
import AttendeeListPicker from "../components/AttendeeListPicker";

const SubmitRequest = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [roomTypes, setRoomTypes] = useState([]);
  const [bookingKind, setBookingKind] = useState("Event");
  const [selectedTypes, setSelectedTypes] = useState(["Theater"]);
  const [formData, setFormData] = useState({
    date: "",
    startTime: "09:00",
    endTime: "13:00",
    expectedAttendees: "50",
    purpose: "",
    justification: "",
  });
  const [listMode, setListMode] = useState(user?.hasSavedRoster ? "saved" : "later");
  const [attendeeFile, setAttendeeFile] = useState(null);
  const [saveAsRoster, setSaveAsRoster] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    if (user?.hasSavedRoster) {
      setListMode((prev) => (prev === "later" ? "saved" : prev));
    }
  }, [user?.hasSavedRoster]);

  useEffect(() => {
    getPublicMeta()
      .then((meta) => {
        const types = meta.roomTypes || [];
        setRoomTypes(types);
        if (types.length > 0 && !types.some((t) => t.name === "Theater")) {
          setSelectedTypes([types[0].name]);
        }
      })
      .catch(() => {});
  }, []);

  const toggleType = (name) => {
    setError("");
    setSelectedTypes((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (selectedTypes.length === 0) {
      setError("Please choose at least one required space type.");
      return;
    }
    if (!formData.date || !formData.startTime || !formData.endTime || !formData.purpose.trim() || !formData.justification.trim()) {
      setError("Please fill in date, time, purpose, and justification.");
      return;
    }

    const startDt = new Date(`${formData.date}T${formData.startTime}`);
    const endDt = new Date(`${formData.date}T${formData.endTime}`);
    if (startDt <= new Date()) {
      setError("Start time must be in the future.");
      return;
    }
    const diffMins = (endDt - startDt) / (1000 * 60);
    if (diffMins < 30) {
      setError("Booking must be at least 30 minutes.");
      return;
    }
    if (diffMins > 12 * 60) {
      setError("Booking cannot exceed 12 hours per session.");
      return;
    }

    if (listMode === "upload" && !attendeeFile) {
      setError("Please select an attendee list file, or switch to 'Use Saved Team Roster' / 'Upload Later'.");
      return;
    }

    setSubmitting(true);
    try {
      let uploaded = null;
      if (listMode === "upload" && attendeeFile) {
        uploaded = await uploadAttendeeList(attendeeFile, {
          eventTitle: formData.purpose.trim(),
          eventDate: formData.date,
        });
      }

      const result = await createReservation({
        bookingKind,
        requestedSpaceTypes: selectedTypes,
        startTime: startDt.toISOString(),
        endTime: endDt.toISOString(),
        expectedAttendees: Math.max(Number(formData.expectedAttendees || 1), 1),
        purpose: formData.purpose.trim(),
        justification: formData.justification.trim(),
        useSavedRoster: listMode === "saved",
        saveAsDefaultRoster: listMode === "upload" && saveAsRoster && Boolean(uploaded),
        attendeeListUrl: uploaded?.url || null,
        attendeeListName: uploaded?.fileName || null,
      });

      if (listMode === "upload" && saveAsRoster && uploaded) {
        await refreshUser();
      }
      setSuccess(result);
    } catch (err) {
      const data = err.response?.data;
      setError(data?.error || (typeof data === "string" ? data : err.message) || "Failed to submit request.");
    } finally {
      setSubmitting(false);
    }
  };

  const eventSpaces = roomTypes.filter((t) => t.isEventSpace);
  const roomSpaces = roomTypes.filter((t) => !t.isEventSpace);

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Submit Booking / Event Request</h1>
        <p className="text-gray-500 text-sm mt-1">
          Specify your event or session needs. The ITI Manager will check building availability, assign suitable space(s), and approve your request.
        </p>
      </div>

      {success ? (
        <div className="bg-white rounded-2xl shadow-sm border border-green-200 p-8 text-center flex flex-col items-center gap-4">
          <div className="w-14 h-14 bg-green-100 text-green-600 rounded-full flex items-center justify-center">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-gray-800">Request Submitted!</h2>
          <p className="text-sm text-gray-600">{success.message}</p>
          <div className="px-4 py-2 bg-gray-100 rounded-xl font-mono text-sm font-bold text-[#961d2c]">
            Reference Code: {success.referenceCode}
          </div>
          <div className="flex gap-3 mt-2">
            <button
              onClick={() => navigate("/my-reservations")}
              className="px-5 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition"
            >
              Track My Requests
            </button>
            <button
              onClick={() => {
                setSuccess(null);
                setFormData({ ...formData, purpose: "", justification: "" });
                setAttendeeFile(null);
                setSaveAsRoster(false);
                setListMode(user?.hasSavedRoster ? "saved" : "later");
              }}
              className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition"
            >
              Submit Another
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100 flex flex-col gap-5">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl">
              {error}
            </div>
          )}

          {/* Request Kind */}
          <div>
            <label className="text-sm font-semibold text-gray-700 block mb-2">Request Type *</label>
            <div className="grid grid-cols-2 gap-3">
              {[
                { key: "Event", title: "Event / Gathering", desc: "Theater, Cafeteria, Ground Workspace, or multiple spaces" },
                { key: "Regular", title: "Session / Training", desc: "Computer Lab or Room" },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.key}
                  onClick={() => setBookingKind(opt.key)}
                  className={`p-3.5 rounded-xl border text-left transition ${
                    bookingKind === opt.key
                      ? "border-[#961d2c] bg-red-50"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <p className="font-semibold text-sm text-gray-800">{opt.title}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Space Types (Multi-select) */}
          <div>
            <label className="text-sm font-semibold text-gray-700 block mb-2">
              Required Space Type(s) * <span className="font-normal text-gray-400">(Select one or more for multi-space events)</span>
            </label>

            {eventSpaces.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1.5">Event & Ground-Floor Spaces</p>
                <div className="flex flex-wrap gap-2">
                  {eventSpaces.map((t) => (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => toggleType(t.name)}
                      className={`px-4 py-2 rounded-xl text-sm font-medium border transition ${
                        selectedTypes.includes(t.name)
                          ? "bg-[#961d2c] text-white border-[#961d2c]"
                          : "bg-white text-gray-700 border-gray-300 hover:border-[#961d2c]"
                      }`}
                    >
                      {selectedTypes.includes(t.name) ? "✓ " : ""}{t.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {roomSpaces.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1.5">Training & Session Rooms</p>
                <div className="flex flex-wrap gap-2">
                  {roomSpaces.map((t) => (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => toggleType(t.name)}
                      className={`px-4 py-2 rounded-xl text-sm font-medium border transition ${
                        selectedTypes.includes(t.name)
                          ? "bg-[#961d2c] text-white border-[#961d2c]"
                          : "bg-white text-gray-700 border-gray-300 hover:border-[#961d2c]"
                      }`}
                    >
                      {selectedTypes.includes(t.name) ? "✓ " : ""}{t.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Date, Time & Attendees */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Date *</label>
              <input
                type="date"
                name="date"
                value={formData.date}
                onChange={handleChange}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Start Time *</label>
              <input
                type="time"
                name="startTime"
                value={formData.startTime}
                onChange={handleChange}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">End Time *</label>
              <input
                type="time"
                name="endTime"
                value={formData.endTime}
                onChange={handleChange}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Expected Attendees *</label>
              <input
                type="number"
                min="1"
                max="1000"
                name="expectedAttendees"
                value={formData.expectedAttendees}
                onChange={handleChange}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
          </div>

          {/* Purpose & Justification */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Event / Session Title & Purpose *</label>
            <input
              type="text"
              name="purpose"
              value={formData.purpose}
              onChange={handleChange}
              placeholder="e.g. Portsaid AI Career Day / Workshop"
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Details & Justification *</label>
            <textarea
              name="justification"
              rows={3}
              value={formData.justification}
              onChange={handleChange}
              placeholder="Describe the agenda, equipment needed, and why this space is requested..."
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c] resize-none"
            />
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
            required={false}
          />

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit Request to ITI Manager"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default SubmitRequest;
