import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { getPublicMeta } from "../services/metaService";
import { createReservation } from "../services/reservationService";
import { uploadAttendeeList } from "../services/fileService";
import { useAuth } from "../contexts/AuthContext";
import AttendeeListPicker from "../components/AttendeeListPicker";

const SPACE_META = {
  Theater: {
    subtitle: "Main Auditorium — Talks, Ceremonies & Large Panels",
    badge: "Ground / Main Hall",
  },
  Cafeteria: {
    subtitle: "Catering, Coffee Breaks & Networking Area",
    badge: "Ground Floor",
  },
  Workspace: {
    subtitle: "Ground-Floor Open Co-Working & Hackathons",
    badge: "Ground Floor",
  },
  Session: {
    subtitle: "Breakout Session / Parallel Track Room",
    badge: "Add-on Room",
  },
  Lab: {
    subtitle: "Hands-on Computer Lab for Technical Tracks",
    badge: "Add-on Room",
  },
  Room: {
    subtitle: "General Purpose Room",
    badge: "Add-on Room",
  },
};

const BookEvent = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [roomTypes, setRoomTypes] = useState([]);
  const [selectedSpaces, setSelectedSpaces] = useState(["Theater", "Cafeteria"]);
  const [formData, setFormData] = useState({
    date: "",
    startTime: "10:00",
    endTime: "16:00",
    expectedAttendees: "100",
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
      .then((meta) => setRoomTypes(meta.roomTypes || []))
      .catch(() => {});
  }, []);

  const toggleSpace = (typeName) => {
    setError("");
    setSelectedSpaces((prev) =>
      prev.includes(typeName) ? prev.filter((item) => item !== typeName) : [...prev, typeName]
    );
  };

  const applyPreset = (spaces) => {
    setError("");
    const availableNames = new Set(roomTypes.map((r) => r.name));
    const filtered = spaces.filter((s) => availableNames.size === 0 || availableNames.has(s));
    setSelectedSpaces(filtered.length > 0 ? filtered : spaces);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (selectedSpaces.length === 0) {
      setError("Please select at least one event space from your Event Package.");
      return;
    }
    if (!formData.date || !formData.startTime || !formData.endTime || !formData.purpose.trim() || !formData.justification.trim()) {
      setError("Please fill in the event title, date, time, and event agenda/details.");
      return;
    }

    const startDt = new Date(`${formData.date}T${formData.startTime}`);
    const endDt = new Date(`${formData.date}T${formData.endTime}`);
    if (startDt <= new Date()) {
      setError("Event start time must be in the future.");
      return;
    }
    const diffMins = (endDt - startDt) / (1000 * 60);
    if (diffMins < 30) {
      setError("Event duration must be at least 30 minutes.");
      return;
    }
    if (diffMins > 12 * 60) {
      setError("Event duration cannot exceed 12 hours in a single day.");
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
        bookingKind: "Event",
        requestedSpaceTypes: selectedSpaces,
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
      setError(data?.error || (typeof data === "string" ? data : err.message) || "Failed to submit event booking.");
    } finally {
      setSubmitting(false);
    }
  };

  const eventSpaces = roomTypes.filter((t) => t.isEventSpace);
  const breakoutSpaces = roomTypes.filter((t) => !t.isEventSpace);

  return (
    <div className="max-w-4xl mx-auto flex flex-col gap-6">
      <div className="bg-gradient-to-r from-[#961d2c] to-[#6e121e] rounded-2xl p-6 text-white">
        <span className="text-xs uppercase tracking-wider text-red-200 font-semibold">
          Event Package Builder
        </span>
        <h1 className="text-2xl font-bold mt-1">Book an Event at ITI Portsaid</h1>
        <p className="text-sm text-red-100 mt-1">
          Bundle all spaces you need for your event in one single request (e.g., Theater + Cafeteria + Ground Workspace) with one Gate Pass.
        </p>
      </div>

      {success ? (
        <div className="bg-white rounded-2xl shadow-sm border border-green-200 p-8 text-center flex flex-col items-center gap-4">
          <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-gray-800">Event Package Submitted!</h2>
          <p className="text-sm text-gray-600 max-w-md">{success.message}</p>
          <div className="px-4 py-2 bg-red-50 rounded-xl font-mono text-sm font-bold text-[#961d2c]">
            Event Reference: {success.referenceCode}
          </div>
          <div className="flex gap-3 mt-2">
            <button
              onClick={() => navigate("/my-reservations")}
              className="px-5 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623]"
            >
              Track Event & Gate Pass
            </button>
            <button
              onClick={() => {
                setSuccess(null);
                setFormData({ ...formData, purpose: "", justification: "" });
                setAttendeeFile(null);
                setSaveAsRoster(false);
                setListMode(user?.hasSavedRoster ? "saved" : "later");
              }}
              className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50"
            >
              Book Another Event
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col gap-6">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl">
              {error}
            </div>
          )}

          {/* Quick Presets */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">Quick Event Presets</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => applyPreset(["Theater", "Cafeteria"])}
                className="px-3.5 py-1.5 rounded-xl bg-gray-100 hover:bg-red-50 hover:text-[#961d2c] text-xs font-semibold text-gray-700 transition"
              >
                Conference (Theater + Cafeteria)
              </button>
              <button
                type="button"
                onClick={() => applyPreset(["Theater", "Cafeteria", "Workspace"])}
                className="px-3.5 py-1.5 rounded-xl bg-gray-100 hover:bg-red-50 hover:text-[#961d2c] text-xs font-semibold text-gray-700 transition"
              >
                Full Tech Summit (Theater + Cafeteria + Ground Workspace)
              </button>
              <button
                type="button"
                onClick={() => applyPreset(["Workspace", "Cafeteria"])}
                className="px-3.5 py-1.5 rounded-xl bg-gray-100 hover:bg-red-50 hover:text-[#961d2c] text-xs font-semibold text-gray-700 transition"
              >
                Hackathon / Meetup (Workspace + Cafeteria)
              </button>
            </div>
          </div>

          {/* Step 1: Primary Event Spaces */}
          <div>
            <label className="text-sm font-bold text-gray-800 block mb-2">
              1. Select Main Event Spaces *{" "}
              <span className="font-normal text-gray-500 text-xs">(Check everything you need together)</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {eventSpaces.map((space) => {
                const selected = selectedSpaces.includes(space.name);
                const info = SPACE_META[space.name] || { subtitle: "Event & Common Area", badge: "Event Space" };
                return (
                  <button
                    type="button"
                    key={space.id}
                    onClick={() => toggleSpace(space.name)}
                    className={`p-4 rounded-2xl border-2 text-left transition flex flex-col gap-1.5 ${
                      selected
                        ? "border-[#961d2c] bg-red-50/70"
                        : "border-gray-200 hover:border-gray-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-600">
                        {info.badge}
                      </span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                          selected ? "bg-[#961d2c] text-white" : "bg-gray-200 text-gray-500"
                        }`}
                      >
                        {selected ? "✓" : "+"}
                      </span>
                    </div>
                    <p className="font-bold text-gray-900 mt-1">{space.name}</p>
                    <p className="text-xs text-gray-500">{info.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Breakout Rooms */}
          {breakoutSpaces.length > 0 && (
            <div>
              <label className="text-sm font-bold text-gray-800 block mb-2">
                2. Optional Add-on Rooms for Parallel Tracks / Workshops
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {breakoutSpaces.map((space) => {
                  const selected = selectedSpaces.includes(space.name);
                  const info = SPACE_META[space.name] || { subtitle: "Add-on Room", badge: "Breakout" };
                  return (
                    <button
                      type="button"
                      key={space.id}
                      onClick={() => toggleSpace(space.name)}
                      className={`p-3.5 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
                        selected
                          ? "border-[#961d2c] bg-red-50"
                          : "border-gray-200 hover:border-gray-300 bg-white"
                      }`}
                    >
                      <div>
                        <p className="font-semibold text-sm text-gray-800">{space.name}</p>
                        <p className="text-[11px] text-gray-500">{info.subtitle}</p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                          selected ? "bg-[#961d2c] text-white" : "bg-gray-200 text-gray-500"
                        }`}
                      >
                        {selected ? "✓" : "+"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Selected Summary Bar */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-2 text-xs">
            <strong className="text-slate-700">Your Event Package ({selectedSpaces.length}):</strong>
            {selectedSpaces.length === 0 ? (
              <span className="text-red-500">None selected</span>
            ) : (
              selectedSpaces.map((s) => (
                <span key={s} className="px-2.5 py-1 rounded-lg bg-[#961d2c] text-white font-semibold">
                  {s}
                </span>
              ))
            )}
          </div>

          {/* Timing & Attendees */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Event Date *</label>
              <input
                type="date"
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Start Time *</label>
              <input
                type="time"
                value={formData.startTime}
                onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">End Time *</label>
              <input
                type="time"
                value={formData.endTime}
                onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Expected Attendees *</label>
              <input
                type="number"
                min="1"
                max="1000"
                value={formData.expectedAttendees}
                onChange={(e) => setFormData({ ...formData, expectedAttendees: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
          </div>

          {/* Title & Agenda */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Event Title *</label>
            <input
              type="text"
              value={formData.purpose}
              onChange={(e) => setFormData({ ...formData, purpose: e.target.value })}
              placeholder="e.g. Portsaid Tech Summit 2026"
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Event Agenda, Speakers & Requirements *</label>
            <textarea
              rows={3}
              value={formData.justification}
              onChange={(e) => setFormData({ ...formData, justification: e.target.value })}
              placeholder="Explain how each selected space will be used, audio/AV needs, catering notes, etc."
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c] resize-none"
            />
          </div>

          {/* Attendee List */}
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
              className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || selectedSpaces.length === 0}
              className="px-6 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] disabled:opacity-50"
            >
              {submitting ? "Submitting Event Package..." : `Submit Event Package (${selectedSpaces.length} Space${selectedSpaces.length === 1 ? "" : "s"})`}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default BookEvent;
