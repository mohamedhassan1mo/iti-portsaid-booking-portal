import { useAuth } from "../contexts/AuthContext";

const typeColors = {
  session: "bg-blue-100 text-blue-700",
  lab: "bg-green-100 text-green-700",
  room: "bg-yellow-100 text-yellow-700",
  theater: "bg-purple-100 text-purple-700",
  cafeteria: "bg-orange-100 text-orange-700",
  workspace: "bg-teal-100 text-teal-700",
};

const floorLabel = (floor) => {
  if (floor === 0) return "Ground Floor";
  if (floor === 1) return "First Floor";
  if (floor === 2) return "Second Floor";
  return `Floor ${floor}`;
};

const RoomCard = ({ room, onReserve, onViewDetails, onEdit }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const isListOnly = room.bookingMode === "ListOnly";

  const amenitiesList = room.amenities
    ? room.amenities.split(",").map((a) => a.trim()).filter(Boolean)
    : [];

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 flex flex-col gap-3.5 hover:shadow-md transition">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-bold text-gray-800 text-lg leading-tight">
            {room.name || `Room ${room.id}`}
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            #{room.id} • {floorLabel(room.floor)} • {room.entityName}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span
            className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${
              typeColors[room.type?.toLowerCase()] || "bg-gray-100 text-gray-600"
            }`}
          >
            {room.type}
          </span>
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
              room.isActive ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
            }`}
          >
            {room.isActive ? "Active" : "Inactive"}
          </span>
        </div>
      </div>

      {/* Policy & Capacity */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-gray-600 font-medium">Capacity: {room.capacity} people</span>
        <span
          className={`px-2 py-0.5 rounded-full font-semibold ${
            user?.role === "instructor"
              ? "bg-emerald-100 text-emerald-700"
              : isListOnly
                ? "bg-indigo-100 text-indigo-700"
                : "bg-amber-100 text-amber-700"
          }`}
        >
          {user?.role === "instructor"
            ? "Auto-Accept (ITI)"
            : isListOnly
              ? "Auto-Accept (List Only)"
              : "Requires Approval"}
        </span>
      </div>

      {/* Amenities */}
      {amenitiesList.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {amenitiesList.map((amenity, index) => (
            <span key={index} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-lg">
              {amenity}
            </span>
          ))}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex gap-2 mt-auto pt-2">
        <button
          onClick={() => onViewDetails(room)}
          className="flex-1 py-2 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-medium hover:bg-red-50 transition"
        >
          Details
        </button>

        {room.isActive && (
          <button
            onClick={() => onReserve(room)}
            className="flex-1 py-2 bg-[#961d2c] text-white rounded-xl text-sm font-medium hover:bg-[#7a1623] transition"
          >
            {isListOnly && !isAdmin ? "Submit List" : "Book"}
          </button>
        )}

        {isAdmin && onEdit && (
          <button
            onClick={() => onEdit(room)}
            className="px-3 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition"
          >
            Edit
          </button>
        )}
      </div>
    </div>
  );
};

export default RoomCard;
