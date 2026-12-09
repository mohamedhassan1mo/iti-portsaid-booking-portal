import { useState, useEffect } from "react";
import { useAuth } from "../contexts/AuthContext";
import { changePassword, updateAccountType, updateSavedRoster } from "../services/userService";
import { uploadAttendeeList, getDownloadUrl } from "../services/fileService";

const Profile = () => {
  const { user, refreshUser } = useAuth();
  const isSecurity = user?.role === "security";
  const isAdmin = user?.role === "admin";
  const isRequester = user?.role === "requester";
  const isInternalManaged = ["security", "instructor", "entityrep"].includes(user?.role);

  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [rosterSaving, setRosterSaving] = useState(false);
  const [rosterMsg, setRosterMsg] = useState("");
  const [rosterErr, setRosterErr] = useState("");
  const [categoryType, setCategoryType] = useState(user?.accountType || "ExternalEvent");
  const [orgInput, setOrgInput] = useState(user?.organizationName || "");
  const [catSaving, setCatSaving] = useState(false);
  const [catMsg, setCatMsg] = useState("");
  const [catErr, setCatErr] = useState("");

  useEffect(() => {
    setCategoryType(user?.accountType || "ExternalEvent");
    setOrgInput(user?.organizationName || "");
  }, [user?.accountType, user?.organizationName]);

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    setCatErr("");
    setCatMsg("");
    if (!orgInput.trim()) {
      setCatErr("Organization / Student Activity name is required.");
      return;
    }
    setCatSaving(true);
    try {
      const res = await updateAccountType({
        accountType: categoryType,
        organizationName: orgInput.trim(),
      });
      await refreshUser();
      setCatMsg(res.message || "Account category updated.");
    } catch (err) {
      setCatErr(err.response?.data?.error || "Failed to update account category.");
    } finally {
      setCatSaving(false);
    }
  };

  const handleRosterUpload = async (file) => {
    if (!file) return;
    setRosterErr("");
    setRosterMsg("");
    setRosterSaving(true);
    try {
      const stored = await uploadAttendeeList(file, {
        eventTitle: `${user?.organizationName || user?.entityName || user?.name || "Team"}-Standing-Roster`,
      });
      const res = await updateSavedRoster({
        savedRosterUrl: stored.url,
        savedRosterName: stored.fileName,
      });
      await refreshUser();
      setRosterMsg(res.message || "Standing team roster saved.");
    } catch (err) {
      setRosterErr(err.response?.data?.error || err.message || "Failed to save standing roster.");
    } finally {
      setRosterSaving(false);
    }
  };

  const handleRosterRemove = async () => {
    setRosterErr("");
    setRosterMsg("");
    setRosterSaving(true);
    try {
      const res = await updateSavedRoster({ clear: true });
      await refreshUser();
      setRosterMsg(res.message || "Standing team roster removed.");
    } catch (err) {
      setRosterErr(err.response?.data?.error || "Failed to remove standing roster.");
    } finally {
      setRosterSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!isAdmin && !form.currentPassword) {
      setError("Please enter your current password.");
      return;
    }
    if (!form.newPassword || form.newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      await changePassword(
        isAdmin
          ? { newPassword: form.newPassword }
          : { currentPassword: form.currentPassword, newPassword: form.newPassword }
      );
      setSuccess("Password updated successfully.");
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      setError(err.response?.data?.error || "Failed to update password.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div dir={isSecurity ? "rtl" : "ltr"} className={`max-w-2xl mx-auto flex flex-col gap-6 ${isSecurity ? "text-right" : ""}`}>
      <div>
        <h1 className="text-2xl font-bold text-gray-800">
          {isSecurity ? "بيانات الحساب وكلمة المرور" : "Account & Security"}
        </h1>
        <p className="text-gray-500 text-sm mt-1">
          {isSecurity ? "عرض بيانات الحساب المسجل" : "View your account information and credentials policy"}
        </p>
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div>
          <p className="text-xs text-gray-400">{isSecurity ? "الاسم" : "Full Name"}</p>
          <p className="font-semibold text-gray-800">{user?.name}</p>
        </div>
        <div>
          <p className="text-xs text-gray-400">{isSecurity ? "البريد الإلكتروني" : "Email"}</p>
          <p dir="ltr" className="font-semibold text-gray-800">{user?.email}</p>
        </div>
        <div>
          <p className="text-xs text-gray-400">{isSecurity ? "رقم الهاتف" : "Phone"}</p>
          <p dir="ltr" className="font-semibold text-gray-800">{user?.phoneNumber || "—"}</p>
        </div>
        <div>
          <p className="text-xs text-gray-400">{isSecurity ? "الصلاحية" : "Role"}</p>
          <p className="font-semibold text-[#961d2c] capitalize">
            {isSecurity ? "أمن البوابة" : (user?.rawRole || user?.role)}
          </p>
        </div>
        <div>
          <p className="text-xs text-gray-400">{isSecurity ? "الجهة" : "Entity / Organization"}</p>
          <p className="font-semibold text-gray-800">{user?.entityName || user?.organizationName || "External"}</p>
        </div>
        <div>
          <p className="text-xs text-gray-400">{isSecurity ? "المسمى الوظيفي" : "Position / Responsibility"}</p>
          <p className="font-semibold text-gray-800">{user?.positionTitle || "—"}</p>
        </div>
      </div>

      {isRequester && (
        <form onSubmit={handleSaveCategory} className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100 flex flex-col gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-800">Account Category &amp; Drive Folder</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Student Activities get their own dedicated folder on Google Drive (<code>Student Activities/&lt;Activity Name&gt;/</code>) separate from <code>External Events/</code>.
            </p>
          </div>

          {catErr && <div className="bg-red-50 text-red-600 text-sm px-4 py-2.5 rounded-xl">{catErr}</div>}
          {catMsg && <div className="bg-green-50 text-green-700 text-sm px-4 py-2.5 rounded-xl">{catMsg}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { key: "ExternalEvent", label: "External Event Organizer", sub: "Folder: External Events/" },
              { key: "StudentActivity", label: "Student Activity / Club", sub: `Folder: Student Activities/${orgInput.trim() || "<Name>"}/` },
            ].map((opt) => (
              <button
                type="button"
                key={opt.key}
                onClick={() => setCategoryType(opt.key)}
                className={`p-3 rounded-xl border text-left transition ${
                  categoryType === opt.key
                    ? "border-[#961d2c] bg-red-50/70"
                    : "border-gray-200 hover:border-gray-300 bg-white"
                }`}
              >
                <p className="text-sm font-semibold text-gray-800">{opt.label}</p>
                <p className="text-xs text-gray-500 mt-0.5">{opt.sub}</p>
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1 flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-700">
                {categoryType === "StudentActivity" ? "Student Activity Name" : "Organization / Team Name"}
              </label>
              <input
                type="text"
                value={orgInput}
                onChange={(e) => setOrgInput(e.target.value)}
                placeholder="e.g. Enactus Portsaid"
                className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <button
              type="submit"
              disabled={catSaving}
              className="px-5 py-2 bg-[#961d2c] text-white rounded-xl text-xs font-semibold hover:bg-[#7a1623] transition disabled:opacity-50"
            >
              {catSaving ? "Saving..." : "Save Category"}
            </button>
          </div>
        </form>
      )}

      {!isSecurity && (
        <div className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100 flex flex-col gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-800">Fixed / Standing Team Roster</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              For Student Activities &amp; recurring teams: upload your fixed members list once and reuse it in one click on any future booking without re-uploading.
            </p>
          </div>

          {rosterErr && <div className="bg-red-50 text-red-600 text-sm px-4 py-2.5 rounded-xl">{rosterErr}</div>}
          {rosterMsg && <div className="bg-green-50 text-green-700 text-sm px-4 py-2.5 rounded-xl">{rosterMsg}</div>}

          {user?.hasSavedRoster ? (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-emerald-800">Active Standing Roster</p>
                <p className="text-sm font-bold text-gray-800">{user.savedRosterName || "team-roster"}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={getDownloadUrl(user.savedRosterUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-white border border-emerald-300 text-emerald-700 rounded-lg text-xs font-semibold hover:bg-emerald-100 transition"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={handleRosterRemove}
                  disabled={rosterSaving}
                  className="px-3 py-1.5 bg-white border border-red-200 text-red-600 rounded-lg text-xs font-semibold hover:bg-red-50 transition disabled:opacity-50"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
              No standing team roster uploaded yet.
            </p>
          )}

          <div>
            <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#961d2c] text-white rounded-xl text-xs font-semibold hover:bg-[#7a1623] transition cursor-pointer">
              {rosterSaving
                ? "Saving Roster..."
                : user?.hasSavedRoster
                  ? "Replace Standing Roster (PDF / Excel / CSV)"
                  : "Upload Standing Roster (PDF / Excel / CSV)"}
              <input
                type="file"
                accept=".pdf,.xlsx,.xls,.csv"
                className="hidden"
                disabled={rosterSaving}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  handleRosterUpload(f);
                }}
              />
            </label>
          </div>
        </div>
      )}

      {isInternalManaged ? (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 text-sm text-slate-700">
          {isSecurity ? (
            <>
              <h2 className="font-bold text-slate-900 mb-1">إدارة كلمة المرور</h2>
              <p>يتم تغيير كلمة المرور الخاصة بحسابات الأمن والجهات الداخلية من خلال مدير فرع ITI فقط عبر لوحة الإدارة.</p>
            </>
          ) : (
            <>
              <h2 className="font-bold text-slate-900 mb-1">Password Management</h2>
              <p>
                Passwords for internal accounts (ITI Instructors, Creativa, NTI, Security) are managed exclusively by the <strong>ITI Manager</strong>. Contact Administration if you need a password reset.
              </p>
            </>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-sm p-6 border border-gray-100 flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-bold text-gray-800">Change Password</h2>
            {isAdmin && (
              <p className="text-xs text-gray-500 mt-0.5">
                As ITI Manager, you can update your password directly without entering your old password.
              </p>
            )}
          </div>

          {error && <div className="bg-red-50 text-red-600 text-sm px-4 py-2.5 rounded-xl">{error}</div>}
          {success && <div className="bg-green-50 text-green-700 text-sm px-4 py-2.5 rounded-xl">{success}</div>}

          {!isAdmin && (
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Current Password</label>
              <input
                type="password"
                value={form.currentPassword}
                onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
                className="px-4 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">New Password</label>
              <input
                type="password"
                value={form.newPassword}
                onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                className="px-4 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Confirm New Password</label>
              <input
                type="password"
                value={form.confirmPassword}
                onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                className="px-4 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition disabled:opacity-50"
            >
              {saving ? "Updating..." : "Update Password"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default Profile;
