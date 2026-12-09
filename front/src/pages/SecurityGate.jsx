import { useState, useEffect } from "react";
import { getGateSchedule } from "../services/securityService";
import { getDownloadUrl } from "../services/fileService";

const bookingKindArabic = {
  Event: "فعالية / إيفينت",
  EntityList: "جدول جهة (قوائم)",
  Regular: "حجز قاعة",
};

const SecurityGate = () => {
  const [range, setRange] = useState("today");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  const loadSchedule = async (activeRange = range, query = search, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await getGateSchedule(activeRange, query);
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Failed to load gate schedule", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadSchedule(range, search);
    }, 200);
    return () => clearTimeout(timer);
  }, [range, search]);

  // Auto-refresh every 20 seconds so manager approvals appear immediately
  useEffect(() => {
    const intervalId = setInterval(() => {
      loadSchedule(range, search, true);
    }, 20000);
    return () => clearInterval(intervalId);
  }, [range, search]);

  const copyPhone = (id, phone) => {
    if (!phone) return;
    navigator.clipboard?.writeText(phone);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const tabs = [
    { key: "today", label: "اليوم" },
    { key: "tomorrow", label: "غداً" },
    { key: "upcoming", label: "كل القادم" },
    { key: "all", label: "السجل الكامل" },
  ];

  const formatArDate = (iso) =>
    new Date(iso).toLocaleDateString("ar-EG", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

  const formatArTime = (iso) =>
    new Date(iso).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });

  return (
    <div dir="rtl" className="flex flex-col gap-6 text-right">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-400 font-semibold">بوابة الدخول — معهد تكنولوجيا المعلومات (فرع بورسعيد)</p>
          <h1 className="text-2xl font-bold mt-1">لوحة متابعة الأمن والبوابة</h1>
          <p className="text-sm text-slate-300 mt-1">
            تظهر هنا فقط الحجوزات والفعاليات المعتمدة من مدير ITI وجداول الجهات المؤكدة.
          </p>
        </div>

        <div className="flex items-center gap-3 text-center">
          <div className="bg-slate-800 px-4 py-2.5 rounded-xl min-w-[85px]">
            <p className="text-2xl font-bold">{items.length}</p>
            <p className="text-[11px] text-slate-300">حجز معتمد</p>
          </div>
        </div>
      </div>

      {/* Filter Tabs + Search + Refresh */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex gap-2 flex-wrap">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setRange(tab.key)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
                range === tab.key
                  ? "bg-[#961d2c] text-white"
                  : "bg-white text-gray-700 hover:bg-red-50 hover:text-[#961d2c] shadow-sm"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث بكود التصريح (ITI-...) أو اسم الجهة أو المسؤول أو الموبايل..."
            className="w-full lg:w-96 px-4 py-2 bg-white border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
          />
          <button
            onClick={() => loadSchedule(range, search)}
            className="px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-xl text-sm font-semibold hover:bg-gray-50 shrink-0"
          >
            تحديث
          </button>
        </div>
      </div>

      {/* Cards List */}
      {loading ? (
        <div className="text-center p-12 text-gray-500">جارٍ تحميل جدول البوابة...</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-sm p-12 text-center text-gray-500">
          لا توجد حجوزات معتمدة أو أنشطة جهات في هذا النطاق الزمني.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="flex flex-col gap-2">
                {/* Badges */}
                <div className="flex flex-wrap items-center gap-2">
                  <span dir="ltr" className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-red-50 text-[#961d2c]">
                    {item.referenceCode}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-800">
                    الجهة: {item.entityName}
                  </span>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-gray-100 text-gray-700">
                    {bookingKindArabic[item.bookingKind] || item.bookingKind}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">
                    العدد المتوقع: {item.expectedAttendees} فرد
                  </span>
                  {item.hasAttendeeList ? (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700">
                      ✓ كشف الحضور جاهز
                    </span>
                  ) : (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                      ⚠️ بانتظار رفع كشف الحضور
                    </span>
                  )}
                </div>

                <h3 className="font-bold text-gray-900 text-lg">{item.purpose}</h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm text-gray-700 bg-gray-50 rounded-xl p-3">
                  <div>
                    <span className="text-xs text-gray-400 block">المكان المخصص</span>
                    <strong>{item.roomName}</strong>
                  </div>
                  <div>
                    <span className="text-xs text-gray-400 block">التاريخ</span>
                    <strong>{formatArDate(item.startTime)}</strong>
                  </div>
                  <div>
                    <span className="text-xs text-gray-400 block">الموعد</span>
                    <strong>من {formatArTime(item.startTime)} إلى {formatArTime(item.endTime)}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-gray-600">
                  <span>
                    <strong>المسؤول:</strong> {item.studentName}
                    {item.requesterPosition ? ` (${item.requesterPosition})` : ""}
                  </span>
                  {item.requesterPhone && (
                    <button
                      onClick={() => copyPhone(item.id, item.requesterPhone)}
                      className="text-blue-600 hover:underline font-semibold"
                    >
                      موبايل: <span dir="ltr">{item.requesterPhone}</span>{" "}
                      {copiedId === item.id ? "(تم النسخ ✓)" : "(نسخ الرقم)"}
                    </button>
                  )}
                </div>
              </div>

              {/* Actions */}
              {item.hasAttendeeList && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={getDownloadUrl(item.attendeeListUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-xs font-bold hover:bg-red-50 transition"
                  >
                    تحميل قائمة الحضور ({item.attendeeListName})
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SecurityGate;
