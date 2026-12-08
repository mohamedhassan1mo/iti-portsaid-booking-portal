import api from "./api";

export const getMyReservations = async () => {
  const response = await api.get("/Reservation/me");
  return response.data;
};

export const getPendingReservations = async () => {
  const response = await api.get("/Reservation/pending");
  return response.data;
};

export const getRejectedReservations = async () => {
  const response = await api.get("/Reservation/rejected");
  return response.data;
};

export const getAllReservations = async () => {
  const response = await api.get("/Reservation/all");
  return response.data;
};

export const getReservationAvailability = async (id) => {
  const response = await api.get(`/Reservation/${id}/availability`);
  return response.data;
};

export const createReservation = async (data) => {
  const response = await api.post("/Reservation", data);
  return response.data;
};

export const updateReservation = async (id, data) => {
  const response = await api.put(`/Reservation/${id}`, data);
  return response.data;
};

export const cancelReservation = async (id) => {
  const response = await api.delete(`/Reservation/${id}`);
  return response.data;
};

export const cancelReservationByAdmin = async (id, reason) => {
  const response = await api.post(`/Reservation/cancel-admin/${id}`, { reason });
  return response.data;
};

export const approveReservation = async (id, data = {}) => {
  const response = await api.post(`/Reservation/approve/${id}`, data);
  return response.data;
};

export const rejectReservation = async (id, data) => {
  const response = await api.post(`/Reservation/reject/${id}`, data);
  return response.data;
};

export const updateReservationAttendeeList = async (id, data) => {
  const response = await api.put(`/Reservation/${id}/attendee-list`, data);
  return response.data;
};
