import { useState, useEffect } from "react";
import {
  getAllReservations,
  getReservationAvailability,
  approveReservation,
  rejectReservation,
  cancelReservationByAdmin,
} from "../services/reservationService";
import { getDownloadUrl } from "../services/fileService";

const statusStyles = {
  approved: "bg-green-100 text-green-700",
  pending: "bg-yellow-100 text-yellow-700",
  rejected: "bg-red-100 text-red-700",
  cancelled: "bg-gray-100 text-gray-600",
};

const ReservationRequests = () => {
  const [activeTab, setActiveTab] = useState("pending");
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  // Manager Review & Room Assignment Modal
  const [reviewingReq, setReviewingReq] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [selectedRoomIds, setSelectedRoomIds] = useState([]);
  const [showAllRooms, setShowAllRooms] = useState(false);
  const [adminNotes, setAdminNotes] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [processing, setProcessing] = useState(false);

  const fetchRequests = async () => {
    try {
      const all = await getAllReservations();
      setRequests(Array.isArray(all) ? all : []);
    } catch (err) {
      console.error("Failed to fetch requests", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, []);

  const openReviewModal = async (request) => {
    setReviewingReq(request);
    setAvailability(null);
    setSelectedRoomIds(request.assignedRoomIds || []);
    setShowAllRooms(false);
    setAdminNotes("");
    setReviewError("");
    setLoadingAvail(true);
    try {
      const data = await getReservationAvailability(request.id);
      setAvailability(data);
    } catch (err) {
      setReviewError(err.response?.data?.error || "Failed to check room availability.");
    } finally {
      setLoadingAvail(false);
    }
  };

  const toggleAssignRoom = (roomId) => {
    setReviewError("");
    setSelectedRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  };

  const handleConfirmApprove = async () => {
    if (selectedRoomIds.length === 0) {
      setReviewError("Please select at least one available room/space to assign.");
      return;
    }
    setProcessing(true);
    setReviewError("");
    try {
      await approveReservation(reviewingReq.id, {
        assignedRoomIds: selectedRoomIds,
        adminNotes: adminNotes.trim() || undefined,
      });
      setReviewingReq(null);
      await fetchRequests();
    } catch (err) {
      setReviewError(err.response?.data?.error || "Failed to approve request.");
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async (id) => {
    const reason = window.prompt("Optional rejection reason (leave blank to reject without a reason):");
    if (reason === null) return;
    try {
      await rejectReservation(id, { rejectionReason: reason.trim() || "" });
      if (reviewingReq?.id === id) setReviewingReq(null);
      await fetchRequests();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to reject request.");
    }
  };

  const handleAdminCancel = async (id) => {
    const reason = window.prompt("Cancel this approved booking? Provide reason for the organizer & security:");
    if (reason === null) return;
    try {
      await cancelReservationByAdmin(id, reason.trim() || "Cancelled by ITI Administration");
      await fetchRequests();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to cancel booking.");
    }
  };

  const tabs = [
    { key: "pending", label: "Pending" },
    { key: "approved", label: "Approved" },
    { key: "rejected", label: "Rejected" },
    { key: "cancelled", label: "Cancelled" },
  ];

  const filteredRequests = requests.filter((r) => r.status.toLowerCase() === activeTab);

  if (loading) return <div className="text-center p-12 text-gray-500">Loading requests...</div>;

  const displayedRooms = availability?.rooms
    ? showAllRooms
      ? availability.rooms
      : availability.rooms.filter((r) => r.matchesRequestedType)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Manager Review & Approval Queue</h1>
        <p className="text-gray-500 text-sm mt-1">
          Inspect live room availability, assign suitable spaces, approve/decline requests, or override confirmed bookings.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 flex-wrap">
        {tabs.map((tab) => {
          const count = requests.filter((r) => r.status.toLowerCase() === tab.key).length;
          return (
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
              <span
                className={`ml-2 text-xs px-2 py-0.5 rounded-full ${
                  activeTab === tab.key ? "bg-white text-[#961d2c]" : "bg-gray-100 text-gray-500"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {filteredRequests.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-sm p-12 text-center text-gray-500">
          No {activeTab} requests.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {filteredRequests.map((request) => {
            const st = request.status.toLowerCase();
            return (
              <div key={request.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 flex flex-col gap-4">
                {/* Top */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-red-50 text-[#961d2c]">
                        {request.referenceCode}
                      </span>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${statusStyles[st]}`}>
                        {request.status}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                        {request.entityName}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {request.bookingKind}
                      </span>
                      {request.hasAttendeeList ? (
                        <a
                          href={getDownloadUrl(request.attendeeListUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold hover:underline"
                        >
                          ✓ List Ready: {request.attendeeListName}
                        </a>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">
                          ⏳ List Pending
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-gray-900 text-lg mt-2">{request.purpose}</h3>
                    <p className="text-xs text-gray-500">
                      By <strong>{request.studentName}</strong> ({request.requesterPosition || "Organizer"}) • {request.studentEmail}
                      {request.requesterPhone ? ` • Tel: ${request.requesterPhone}` : ""}
                    </p>
                  </div>

                  {request.actionByName && (
                    <div className="text-xs text-gray-400 sm:text-right">
                      <p className="font-medium text-gray-600">Actioned by: {request.actionByName}</p>
                      {request.actionedAt && <p>{new Date(request.actionedAt).toLocaleString()}</p>}
                    </div>
                  )}
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-gray-50 rounded-xl p-3.5 text-sm">
                  <div>
                    <p className="text-xs text-gray-400">Space(s)</p>
                    <p className="font-semibold text-gray-800">{request.roomName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">Expected Attendees</p>
                    <p className="font-semibold text-gray-800">{request.expectedAttendees} people</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">Date</p>
                    <p className="font-semibold text-gray-800">{new Date(request.startTime).toLocaleDateString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">Time</p>
                    <p className="font-semibold text-gray-800">
                      {new Date(request.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} -{" "}
                      {new Date(request.endTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                </div>

                {request.justification && (
                  <p className="text-sm text-gray-700 bg-gray-50 rounded-xl p-3">
                    <span className="text-xs font-semibold text-gray-400 block mb-0.5">Justification / Details</span>
                    {request.justification}
                  </p>
                )}

                {request.rejectionReason && (
                  <p className="text-xs text-red-700 bg-red-50 rounded-xl p-3">
                    <strong>Reason:</strong> {request.rejectionReason}
                  </p>
                )}

                {/* Actions */}
                <div className="flex flex-wrap gap-3">
                  {st === "pending" && (
                    <>
                      <button
                        onClick={() => openReviewModal(request)}
                        className="flex-1 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition"
                      >
                        Review Live Availability & Assign Space
                      </button>
                      <button
                        onClick={() => handleReject(request.id)}
                        className="px-5 py-2.5 border border-red-300 text-red-600 rounded-xl text-sm font-semibold hover:bg-red-50 transition"
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {st === "approved" && (
                    <button
                      onClick={() => handleAdminCancel(request.id)}
                      className="px-4 py-2 border border-red-300 text-red-600 rounded-xl text-xs font-semibold hover:bg-red-50 transition"
                    >
                      Cancel Approved Booking (Admin Override)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manager Live Availability & Assignment Modal */}
      {reviewingReq && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between border-b pb-3">
              <div>
                <span className="font-mono text-xs font-bold text-[#961d2c]">{reviewingReq.referenceCode}</span>
                <h2 className="text-xl font-bold text-gray-900">{reviewingReq.purpose}</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {new Date(reviewingReq.startTime).toLocaleDateString()} •{" "}
                  {new Date(reviewingReq.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} -{" "}
                  {new Date(reviewingReq.endTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} •{" "}
                  <strong>{reviewingReq.expectedAttendees} attendees</strong>
                </p>
              </div>
              <button onClick={() => setReviewingReq(null)} className="text-gray-400 hover:text-gray-700 font-bold text-lg">
                ✕
              </button>
            </div>

            {reviewError && <div className="bg-red-50 text-red-600 text-sm px-4 py-2.5 rounded-xl">{reviewError}</div>}

            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-gray-700">
                Live Space Availability ({reviewingReq.requestedSpaceTypes?.length > 0 ? `Requested: ${reviewingReq.requestedSpaceTypes.join(", ")}` : "All Spaces"})
              </p>
              <label className="text-xs text-gray-600 flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAllRooms}
                  onChange={(e) => setShowAllRooms(e.target.checked)}
                />
                Show all building spaces
              </label>
            </div>

            {loadingAvail ? (
              <div className="py-8 text-center text-gray-500 text-sm">Checking real-time room conflicts...</div>
            ) : (
              <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto pr-1">
                {displayedRooms.length === 0 ? (
                  <p className="text-sm text-gray-500 text-center py-6">
                    No active spaces match the requested type. Check "Show all building spaces" above.
                  </p>
                ) : (
                  displayedRooms.map((rm) => {
                    const checked = selectedRoomIds.includes(rm.id);
                    return (
                      <div
                        key={rm.id}
                        onClick={() => rm.isAvailable && toggleAssignRoom(rm.id)}
                        className={`p-3.5 rounded-xl border transition ${
                          !rm.isAvailable
                            ? "border-red-200 bg-red-50/40 opacity-80 cursor-not-allowed"
                            : checked
                              ? "border-[#961d2c] bg-red-50 cursor-pointer"
                              : "border-gray-200 hover:border-gray-300 cursor-pointer"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!rm.isAvailable}
                              onChange={() => {}}
                              className="mt-1"
                            />
                            <div>
                              <p className="font-bold text-sm text-gray-800">
                                {rm.name}{" "}
                                <span className="font-normal text-xs text-gray-500">
                                  ({rm.type} • Floor {rm.floor} • Cap: {rm.capacity} • {rm.entityName})
                                </span>
                              </p>
                              {/* Smart Warnings */}
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                {rm.isAvailable ? (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                                    ✓ Available
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                                    ✕ Booked
                                  </span>
                                )}
                                {rm.exceedsCapacity && (
                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                    ⚠ Capacity Warning ({reviewingReq.expectedAttendees} &gt; {rm.capacity})
                                  </span>
                                )}
                                {rm.hasTightTurnaround && (
                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">
                                    ⚠ Tight Turnaround (&lt;30 min adjacent booking)
                                  </span>
                                )}
                              </div>

                              {!rm.isAvailable && rm.conflicts?.length > 0 && (
                                <p className="text-xs text-red-600 mt-1">
                                  Conflict: "{rm.conflicts[0].purpose}" ({rm.conflicts[0].organizationName}) —{" "}
                                  {new Date(rm.conflicts[0].startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} to{" "}
                                  {new Date(rm.conflicts[0].endTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-700">Manager Note (Optional — sent to organizer)</label>
              <input
                type="text"
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="e.g. Please upload attendee list 24 hours before event"
                className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => handleReject(reviewingReq.id)}
                disabled={processing}
                className="px-4 py-2.5 border border-red-300 text-red-600 rounded-xl text-sm font-semibold hover:bg-red-50"
              >
                Reject
              </button>
              <button
                onClick={() => setReviewingReq(null)}
                disabled={processing}
                className="px-4 py-2.5 border border-gray-300 text-gray-600 rounded-xl text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmApprove}
                disabled={processing || selectedRoomIds.length === 0}
                className="flex-1 py-2.5 bg-green-600 text-white rounded-xl text-sm font-semibold hover:bg-green-700 disabled:opacity-50"
              >
                {processing ? "Approving..." : `✓ Approve & Assign (${selectedRoomIds.length} space${selectedRoomIds.length === 1 ? "" : "s"})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReservationRequests;
