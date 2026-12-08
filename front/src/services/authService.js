import api from "./api";

export const loginUser = async (email, password) => {
  const response = await api.post("/Auth/login", { email, password });
  return response.data;
};

export const registerUser = async (data) => {
  const response = await api.post("/Auth/register", data);
  return response.data;
};

export const getCurrentUser = async () => {
  const response = await api.get("/Auth/me");
  return response.data;
};

export const logoutUser = async () => {
  await api.post("/Auth/logout");
};
