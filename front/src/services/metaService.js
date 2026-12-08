import api from "./api";

export const getPublicMeta = async () => {
  const response = await api.get("/Meta/public");
  return response.data;
};

export const createEntity = async (data) => {
  const response = await api.post("/Meta/entities", data);
  return response.data;
};

export const updateEntity = async (id, data) => {
  const response = await api.put(`/Meta/entities/${id}`, data);
  return response.data;
};

export const deleteEntity = async (id) => {
  const response = await api.delete(`/Meta/entities/${id}`);
  return response.data;
};

export const createRoomType = async (data) => {
  const response = await api.post("/Meta/room-types", data);
  return response.data;
};

export const deleteRoomType = async (id) => {
  const response = await api.delete(`/Meta/room-types/${id}`);
  return response.data;
};
