import api from "./api";

export const getMyNotifications = async () => {
  const response = await api.get("/Notification");
  return response.data;
};

export const markNotificationAsRead = async (id) => {
  await api.put(`/Notification/${id}/read`);
};

export const markAllNotificationsAsRead = async () => {
  await api.put("/Notification/mark-all-read");
};

export const getManagerAlertSettings = async () => {
  const response = await api.get("/Notification/manager-alert-settings");
  return response.data;
};

export const saveManagerAlertSettings = async (payload) => {
  const response = await api.put("/Notification/manager-alert-settings", payload);
  return response.data;
};

export const sendTestManagerAlert = async () => {
  const response = await api.post("/Notification/manager-alert-settings/test");
  return response.data;
};

export const detectTelegramChat = async (telegramBotToken = "") => {
  const response = await api.post("/Notification/manager-alert-settings/detect-telegram", {
    telegramBotToken,
  });
  return response.data;
};
