import { useState, useEffect } from "react";
import {
  getMyReservations,
  cancelReservation,
  updateReservationAttendeeList,
} from "../services/reservationService";
import { uploadAttendeeList, getDownloadUrl } from "../services/fileService";
import { useAuth } from "../contexts/AuthContext";

const statusStyles = {
  approved: "bg-green-100 text-green-700",
  pending: "bg-yellow-100 text-yellow-700",
  rejected: "bg-red-100 text-red-700",
  cancelled: "bg-gray-100 text-gray-600",
};

const MyReservations = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("all");
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploadingId, setUploadingId] = useState(null);
  const [passModal, setPassModal] = useState(null);

  const fetchReservations = async () => {
    try {
      const data = await getMyReservations();
      setReservations(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Failed to load reservations", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReservations();
  }, []);

  const canModify = (startTimeIso) => {
    const diffHours = (new Date(startTimeIso) - new Date()) / (1000 * 60 * 60);
    return diffHours >= 24;
  };

  const handleCancel = async (id) => {
    if (!window.confirm("Are you sure you want to cancel this booking?")) return;
    try {
      await cancelReservation(id);
      fetchReservations();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to cancel reservation.");
    }
  };

  const handleAttendeeUpload = async (reservation, file) => {
    if (!file || !reservation) return;
    setUploadingId(reservation.id);
    try {
      const stored = await uploadAttendeeList(file, {
        eventTitle: reservation.purpose,
        eventDate: reservation.startTime ? reservation.startTime.slice(0, 10) : "",
      });
      await updateReservationAttendeeList(reservation.id, {
        attendeeListUrl: stored.url,
        attendeeListName: stored.fileName,
      });
      await fetchReservations();
    } catch (err) {
      alert(err.response?.data?.error || err.message || "Failed to upload attendee list.");
    } finally {
      setUploadingId(null);
    }
  };

  const tabs = [
    { key: "all", label: "All" },
    { key: "approved", label: "Approved" },
    { key: "pending", label: "Pending" },
    { key: "rejected", label: "Rejected" },
    { key: "cancelled", label: "Cancelled" },
  ];

  const filtered =
    activeTab === "all"
      ? reservations
      : reservations.filter((r) => r.status.toLowerCase() === activeTab);

  if (loading) return <div className="text-center p-12 text-gray-500">Loading your reservations...</div>;

  const handleUseSavedRoster = async (reservation) => {
    if (!reservation) return;
    setUploadingId(reservation.id);
    try {
      await updateReservationAttendeeList(reservation.id, { useSavedRoster: true });
      await fetchReservations();
    } catch (err) {
      alert(err.response?.data?.error || err.message || "Failed to attach saved team roster.");
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">My Requests & Gate Passes</h1>
        <p className="text-gray-500 text-sm mt-1">
          Track status, upload/update attendee lists, and print approved Gate Passes
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 flex-wrap">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
              activeTab === tab.key
                ? "bg-[#961d2c] text-white"
                : "bg-white text-gray-600 hover:bg-red-50 hover:text-[#961d2c] shadow-sm"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-sm p-12 text-center text-gray-500">
          No {activeTab === "all" ? "" : activeTab} requests found.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {filtered.map((res) => {
            const st = res.status.toLowerCase();
            return (
              <div key={res.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-red-50 text-[#961d2c]">
                        {res.referenceCode}
                      </span>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${statusStyles[st]}`}>
                        {res.status}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {res.bookingKind}
                      </span>
                      {res.hasAttendeeList ? (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">
                          List Uploaded
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">
                          No List Yet
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-gray-800 text-lg mt-2">{res.purpose}</h3>
                    <p className="text-sm text-gray-600">
                      {res.roomName} • {res.expectedAttendees} attendees
                    </p>
                  </div>

                  <div className="text-sm text-gray-600 sm:text-right shrink-0">
                    <p className="font-semibold text-gray-800">
                      {new Date(res.startTime).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-gray-500">
                      {new Date(res.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} -{" "}
                      {new Date(res.endTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                </div>

                {st === "approved" && !res.hasAttendeeList && (
                  <p className="text-xs bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 rounded-xl">
                    <strong>Action Needed:</strong> Approved! Please upload your final attendee list (or attach your saved team roster) before the event so Gate Security can admit attendees smoothly.
                  </p>
                )}

                {res.adminNotes && (
                  <p className="text-xs bg-blue-50 text-blue-800 px-3 py-2 rounded-xl">
                    <strong>Manager Note:</strong> {res.adminNotes}
                  </p>
                )}

                {res.rejectionReason && (
                  <p className="text-xs bg-red-50 text-red-700 px-3 py-2 rounded-xl">
                    <strong>Reason:</strong> {res.rejectionReason}
                  </p>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                  <div className="flex flex-wrap items-center gap-3">
                    {res.hasAttendeeList && (
                      <a
                        href={getDownloadUrl(res.attendeeListUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-[#961d2c] hover:underline"
                      >
                        Download List ({res.attendeeListName})
                      </a>
                    )}

                    {(st === "pending" || st === "approved") && (
                      <>
                        {user?.hasSavedRoster && !res.hasAttendeeList && (
                          <button
                            type="button"
                            disabled={uploadingId === res.id}
                            onClick={() => handleUseSavedRoster(res)}
                            className="text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50"
                          >
                            {uploadingId === res.id ? "Attaching..." : "Use Saved Team Roster"}
                          </button>
                        )}
                        <label className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer">
                          {uploadingId === res.id
                            ? "Uploading..."
                            : res.hasAttendeeList
                              ? "Update Attendee List"
                              : "+ Upload Attendee List"}
                          <input
                            type="file"
                            accept=".pdf,.xlsx,.xls,.csv"
                            className="hidden"
                            disabled={uploadingId === res.id}
                            onChange={(e) => handleAttendeeUpload(res, e.target.files?.[0])}
                          />
                        </label>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {st === "approved" && (
                      <button
                        onClick={() => setPassModal(res)}
                        className="px-3.5 py-1.5 bg-[#961d2c] text-white rounded-lg text-xs font-semibold hover:bg-[#7a1623] transition"
                      >
                        View / Print Gate Pass
                      </button>
                    )}

                    {(st === "pending" || st === "approved") && canModify(res.startTime) && (
                      <button
                        onClick={() => handleCancel(res.id)}
                        className="px-3 py-1.5 border border-red-200 text-red-600 rounded-lg text-xs font-semibold hover:bg-red-50 transition"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Printable Gate Pass Modal */}
      {passModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 flex flex-col gap-4 border-t-8 border-[#961d2c]">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400">ITI Portsaid Branch</p>
                <h2 className="text-xl font-bold text-gray-900">Approved Gate Pass</h2>
              </div>
              <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">
                APPROVED
              </span>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-center">
              <p className="text-[11px] text-gray-500 uppercase">Reference Code (Show to Gate Security)</p>
              <p className="font-mono text-2xl font-extrabold text-[#961d2c] tracking-wider mt-0.5">
                {passModal.referenceCode}
              </p>
            </div>

            <div className="text-sm text-gray-700 flex flex-col gap-2">
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Event / Session</span>
                <span className="font-semibold text-right">{passModal.purpose}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Assigned Space(s)</span>
                <span className="font-semibold text-right">{passModal.roomName}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Entity / Org</span>
                <span className="font-semibold text-right">{passModal.entityName}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Organizer</span>
                <span className="font-semibold text-right">{passModal.studentName}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Date</span>
                <span className="font-semibold">{new Date(passModal.startTime).toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Time</span>
                <span className="font-semibold">
                  {new Date(passModal.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} -{" "}
                  {new Date(passModal.endTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100">
                <span className="text-gray-400">Expected Attendees</span>
                <span className="font-semibold">{passModal.expectedAttendees}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-gray-400">Attendee List</span>
                <span className={`font-semibold ${passModal.hasAttendeeList ? "text-green-700" : "text-amber-600"}`}>
                  {passModal.hasAttendeeList ? "Uploaded & Ready" : "Not Uploaded Yet"}
                </span>
              </div>
            </div>

            <div className="flex gap-3 pt-2 print:hidden">
              <button
                onClick={() => setPassModal(null)}
                className="flex-1 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50"
              >
                Close
              </button>
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623]"
              >
                Print Pass
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MyReservations;
