import api from "./api";

export const getAllUsers = async () => {
  const response = await api.get("/Auth/users");
  return response.data;
};

export const createUserByAdmin = async (data) => {
  const response = await api.post("/Auth/users", data);
  return response.data;
};

export const updateUserRole = async (userId, payload) => {
  const body = typeof payload === "string" ? { role: payload } : payload;
  const response = await api.put(`/Auth/users/${userId}/role`, body);
  return response.data;
};

export const resetUserPasswordByAdmin = async (userId, newPassword) => {
  const response = await api.put(`/Auth/users/${userId}/password`, { newPassword });
  return response.data;
};

export const deleteUser = async (userId) => {
  const response = await api.delete(`/Auth/users/${userId}`);
  return response.data;
};

export const changePassword = async (payload) => {
  const response = await api.post("/Auth/change-password", payload);
  return response.data;
};

export const updateSavedRoster = async (payload) => {
  const response = await api.put("/Auth/roster", payload);
  return response.data;
};

export const updateAccountType = async (payload) => {
  const response = await api.put("/Auth/account-type", payload);
  return response.data;
};

export const updateUserColorByAdmin = async (userId, accentColor) => {
  const response = await api.put(`/Auth/users/${userId}/color`, { accentColor });
  return response.data;
};
