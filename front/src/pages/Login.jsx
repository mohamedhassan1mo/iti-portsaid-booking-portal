import { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import api from "../services/api";
import Input from "../components/Input";
import Button from "../components/Button";
import ThemeToggle from "../components/ThemeToggle";
import itiLogo from "../assets/images/iti-portsaid-logo.png";

const extractErrorMessage = (error, fallback) => {
  const data = error.response?.data;
  if (typeof data === "string" && data.trim()) return data;
  if (data?.error) return data.error;
  if (data?.message) return data.message;
  return fallback;
};

const Login = () => {
  const [formData, setFormData] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState("");

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isConfirmed = new URLSearchParams(location.search).get("confirmed") === "true";

  const validate = () => {
    const newErrors = {};
    if (!formData.email) newErrors.email = "Email is required";
    if (!formData.password) newErrors.password = "Password is required";
    return newErrors;
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setErrors({ ...errors, [e.target.name]: "" });
    setServerError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    setLoading(true);
    try {
      const response = await api.post("/Auth/login", {
        email: formData.email,
        password: formData.password,
      });
      const { token, ...userProfile } = response.data;
      login(userProfile, token);
      navigate(userProfile.role?.toLowerCase() === "security" ? "/gate" : "/");
    } catch (error) {
      setServerError(extractErrorMessage(error, "Login failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 flex">
      {/* Left Side - Branding */}
      <div className="hidden lg:flex w-1/2 bg-[#961d2c] flex-col items-center justify-center p-12 text-white">
        <div className="w-80 h-80 bg-[#f0f1f5] rounded-2xl flex items-center justify-center mb-6 overflow-hidden">
          <img
            src={itiLogo}
            alt="ITI Logo"
            className="w-full h-full object-contain p-2"
          />
        </div>
        <h1 className="text-3xl font-bold mb-2 text-center">ITI PortSaid Booking Portal</h1>
        <p className="text-red-200 text-center max-w-sm">
          ITI PortSaid Branch — Unified Space, Event & Gate Management
        </p>
      </div>

      {/* Right Side - Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center px-6 py-12 relative">
        <div className="absolute top-5 right-5">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-md">
          {/* Mobile Logo */}
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-16 h-16 rounded-xl flex items-center justify-center">
              <img src={itiLogo} alt="ITI Logo" className="w-full h-full object-contain p-2" />
            </div>
            <span className="font-bold text-[#961d2c] text-lg">ITI PortSaid Booking Portal</span>
          </div>

          <h2 className="text-3xl font-bold text-[#961d2c] flex justify-center mb-2">Welcome back!</h2>
          <p className="text-gray-500 text-center mb-8">Sign in to your account to continue</p>

          {serverError && (
            <div className="bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl mb-4">
              {serverError}
            </div>
          )}

          {isConfirmed && !serverError && (
            <div className="bg-green-50 border border-green-200 text-green-600 text-sm px-4 py-3 rounded-xl mb-4">
              Email confirmed successfully! You can now sign in.
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Input
              label="Email"
              type="email"
              name="email"
              placeholder="you@example.com"
              value={formData.email}
              onChange={handleChange}
              error={errors.email}
            />
            <Input
              label="Password"
              type="password"
              name="password"
              placeholder="••••••••"
              value={formData.password}
              onChange={handleChange}
              error={errors.password}
            />
            <Button type="submit" loading={loading} fullWidth>
              Sign In
            </Button>
          </form>

          <p className="text-center text-sm text-gray-500 mt-6">
            Want to request a space or event?{" "}
            <Link to="/register" className="text-[#961d2c] font-semibold hover:underline">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;
