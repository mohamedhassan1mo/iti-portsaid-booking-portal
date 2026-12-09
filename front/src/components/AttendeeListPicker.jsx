import { getDownloadUrl } from "../services/fileService";

/**
 * Reusable 3-mode attendee list selector supporting:
 * 1. "saved"  -> One-click standing team roster (for Student Activities / recurring teams)
 * 2. "upload" -> Upload a dedicated file for this booking (with optional "Save as fixed roster")
 * 3. "later"  -> Two-stage Event workflow: submit now and upload the final list after Manager approval
 */
const AttendeeListPicker = ({
  user,
  mode,
  setMode,
  file,
  setFile,
  saveAsRoster = false,
  setSaveAsRoster,
  required = false,
}) => {
  const hasSaved = Boolean(user?.hasSavedRoster && user?.savedRosterUrl);

  return (
    <div className="flex flex-col gap-2.5">
      <label className="text-sm font-medium text-gray-700">
        Attendee List{" "}
        {required ? (
          <span className="text-red-600 font-semibold">* (Required)</span>
        ) : (
          <span className="text-gray-400 font-normal text-xs">
            (Optional now — use your team&apos;s fixed roster, upload a file, or upload after approval)
          </span>
        )}
      </label>

      <div className="flex flex-col gap-2">
        {hasSaved && (
          <label
            className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
              mode === "saved"
                ? "border-[#961d2c] bg-red-50/70"
                : "border-gray-200 hover:border-gray-300 bg-white"
            }`}
          >
            <input
              type="radio"
              name="attendeeListMode"
              checked={mode === "saved"}
              onChange={() => {
                setMode("saved");
                setFile(null);
              }}
              className="mt-1 accent-[#961d2c]"
            />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-gray-800">
                  Use Saved Team Roster
                </span>
                <a
                  href={getDownloadUrl(user.savedRosterUrl)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-xs font-semibold text-[#961d2c] hover:underline"
                >
                  View ({user.savedRosterName || "team-roster"})
                </a>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Attaches your fixed team roster automatically without re-uploading or duplicating files.
              </p>
            </div>
          </label>
        )}

        <div
          className={`flex flex-col gap-2 p-3 rounded-xl border transition ${
            mode === "upload"
              ? "border-[#961d2c] bg-red-50/70"
              : "border-gray-200 hover:border-gray-300 bg-white"
          }`}
        >
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="attendeeListMode"
              checked={mode === "upload"}
              onChange={() => setMode("upload")}
              className="mt-1 accent-[#961d2c]"
            />
            <div className="flex-1">
              <span className="text-sm font-semibold text-gray-800 block">
                Upload List for This Booking
              </span>
              <span className="text-xs text-gray-500">
                Upload a specific PDF, Excel (.xlsx, .xls), or CSV attendee list for this session/event (max 4 MB).
              </span>
            </div>
          </label>

          {mode === "upload" && (
            <div className="pl-6 flex flex-col gap-2">
              <input
                type="file"
                accept=".pdf,.xlsx,.xls,.csv"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="text-xs text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:font-semibold file:bg-red-100 file:text-[#961d2c] hover:file:bg-red-200"
              />
              {file && (
                <p className="text-xs text-emerald-700 font-medium">Selected: {file.name}</p>
              )}
              {typeof setSaveAsRoster === "function" && (
                <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={Boolean(saveAsRoster)}
                    onChange={(e) => setSaveAsRoster(e.target.checked)}
                    className="rounded accent-[#961d2c]"
                  />
                  <span>Save this file as my fixed team roster for future bookings</span>
                </label>
              )}
            </div>
          )}
        </div>

        {!required && (
          <label
            className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
              mode === "later"
                ? "border-[#961d2c] bg-red-50/70"
                : "border-gray-200 hover:border-gray-300 bg-white"
            }`}
          >
            <input
              type="radio"
              name="attendeeListMode"
              checked={mode === "later"}
              onChange={() => {
                setMode("later");
                setFile(null);
              }}
              className="mt-1 accent-[#961d2c]"
            />
            <div className="flex-1">
              <span className="text-sm font-semibold text-gray-800 block">
                Upload Later (After Manager Approval)
              </span>
              <p className="text-xs text-gray-500 mt-0.5">
                Ideal for open events: get approval first, then upload the final attendee list from My Requests &amp; Passes before the event.
              </p>
            </div>
          </label>
        )}
      </div>
    </div>
  );
};

export default AttendeeListPicker;
