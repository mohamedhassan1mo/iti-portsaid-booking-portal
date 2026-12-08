import { createContext, useContext, useState, useEffect } from "react";
import api from "../services/api";

const AuthContext = createContext();

function normalizeUser(data) {
  if (!data) return null;
  return {
    ...data,
    name: data.fullName || data.name || data.userName || "User",
    userName: data.userName || data.fullName || "",
    role: data.role?.toLowerCase() || "requester",
    rawRole: data.role || "Requester",
    assignedRoomIds: Array.isArray(data.assignedRoomIds) ? data.assignedRoomIds : [],
    isEntityVerified: Boolean(data.isEntityVerified),
  };
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem("token") || null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    if (!localStorage.getItem("token")) {
      setUser(null);
      return;
    }
    try {
      const response = await api.get("/Auth/me");
      const normalized = normalizeUser(response.data);
      setUser(normalized);
      localStorage.setItem("user", JSON.stringify(normalized));
    } catch {
      logout();
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      if (token) {
        await refreshUser();
      }
      setLoading(false);
    };
    initAuth();
  }, []);

  const login = (userData, userToken) => {
    const normalized = normalizeUser(userData);
    setUser(normalized);
    setToken(userToken);
    localStorage.setItem("token", userToken);
    localStorage.setItem("user", JSON.stringify(normalized));
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    localStorage.removeItem("token");
    localStorage.removeItem("user");
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, refreshUser, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
