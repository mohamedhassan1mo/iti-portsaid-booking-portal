import api from "./api";

export const getAllRooms = async () => {
  const response = await api.get("/Room/Get_All_Rooms");
  console.log("Rooms response:", response.data);
  return response.data;
};

export const getRoomById = async (id) => {
  const response = await api.get(`/Room/Get_Room_By_Id?id=${id}`);
  return response.data;
};

export const getRoomsByType = async (type) => {
  const response = await api.get(`/Room/Get_Rooms_By_Type?type=${type}`);
  return response.data;
};

export const createRoom = async (data) => {
  const response = await api.post("/Room/Create_Room", data);
  return response.data;
};

export const updateRoom = async (data) => {
  const response = await api.put(`/Room/Update_Room?Id=${data.id}`, data);
  return response.data;
};

export const deleteRoom = async (id) => {
  const response = await api.delete(`/Room/Delete_Room?id=${id}`);
  return response.data;
};

export const toggleRoomStatus = async (id) => {
  const response = await api.patch(`/Room/ToggleStatus/${id}`);
  return response.data;
};
