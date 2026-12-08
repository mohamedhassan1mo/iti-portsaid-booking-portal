import api from "./api";

export const getApprovedReservationsReport = async () => {
  const response = await api.get("/Reports/reservations_report");
  return response.data;
};

export const getRoomUsageReport = async () => {
  const response = await api.get("/Reports/room_usage_report");
  return response.data;
};

export const downloadCsvReport = async () => {
  const response = await api.get("/Reports/export-csv", { responseType: "blob" });
  const blobUrl = window.URL.createObjectURL(new Blob([response.data], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = blobUrl;
  link.setAttribute("download", `iti-reservations-report-${new Date().toISOString().split("T")[0]}.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
};
