import api from "./api";

export const getGateSchedule = async (range = "today", q = "") => {
  const params = new URLSearchParams({ range });
  if (q.trim()) params.set("q", q.trim());
  const response = await api.get(`/Security/schedule?${params.toString()}`);
  return response.data;
};
