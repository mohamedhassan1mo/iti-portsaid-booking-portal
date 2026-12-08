import { useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { changePassword } from "../services/userService";

const Profile = () => {
  const { user } = useAuth();
  const isSecurity = user?.role === "security";
  const isAdmin = user?.role === "admin";
  const isInternalManaged = ["security", "instructor", "entityrep"].includes(user?.role);

  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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
