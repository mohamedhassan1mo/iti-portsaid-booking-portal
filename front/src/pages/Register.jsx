import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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

const Register = () => {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phoneNumber: "",
    organizationName: "",
    positionTitle: "",
    accountType: "ExternalEvent",
    password: "",
    confirmPassword: "",
  });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState("");
  const [successInfo, setSuccessInfo] = useState(null);

  const navigate = useNavigate();

  const validate = () => {
    const newErrors = {};
    if (!formData.name.trim()) newErrors.name = "Full name is required";
    if (!formData.email.trim()) newErrors.email = "Email is required";
    if (!formData.phoneNumber.trim()) newErrors.phoneNumber = "Phone number is required";
    if (!formData.organizationName.trim()) newErrors.organizationName = "Organization / Team / Event name is required";
    if (!formData.positionTitle.trim()) newErrors.positionTitle = "Your role/position is required";
    if (!formData.password) newErrors.password = "Password is required";
    if (formData.password.length < 6) newErrors.password = "Password must be at least 6 characters";
    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match";
    }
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
      const response = await api.post("/Auth/register", {
        fullName: formData.name.trim(),
        email: formData.email.trim(),
        phoneNumber: formData.phoneNumber.trim(),
        organizationName: formData.organizationName.trim(),
        positionTitle: formData.positionTitle.trim(),
        accountType: formData.accountType,
        password: formData.password,
        userName: formData.email.split("@")[0],
      });

      setSuccessInfo({
        message: response.data?.message || "Account created! You can now sign in.",
      });
    } catch (error) {
      setServerError(extractErrorMessage(error, "Registration failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 flex">
      {/* Left Side - Branding */}
      <div className="hidden lg:flex w-5/12 bg-[#961d2c] flex-col items-center justify-center p-12 text-white">
        <div className="w-72 h-72 bg-[#f0f1f5] rounded-2xl flex items-center justify-center mb-6 overflow-hidden">
          <img src={itiLogo} alt="ITI Logo" className="w-full h-full object-contain p-2" />
        </div>
        <h1 className="text-3xl font-bold mb-2 text-center">ITI Portsaid Booking Portal</h1>
        <p className="text-red-200 text-center text-sm max-w-sm">
          Create a requester account to book events (Theater, Cafeteria, Workspace) or request spaces at ITI Portsaid.
        </p>
      </div>

      {/* Right Side - Form */}
      <div className="w-full lg:w-7/12 flex items-center justify-center px-6 py-8 overflow-y-auto relative">
        <div className="absolute top-5 right-5">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-lg">
          {/* Mobile Logo */}
          <div className="lg:hidden flex items-center gap-3 mb-6">
            <div className="w-14 h-14 rounded-xl flex items-center justify-center">
              <img src={itiLogo} alt="ITI Logo" className="w-full h-full object-contain p-1" />
            </div>
            <span className="font-bold text-[#961d2c] text-lg">ITI Portsaid Booking Portal</span>
          </div>

          <h2 className="text-3xl font-bold text-[#961d2c] text-center mb-1">Create an account</h2>
          <p className="text-gray-500 text-center text-sm mb-4">
            Register as an Event Organizer or External Requester
          </p>

          <div className="bg-slate-50 border border-slate-200 text-slate-600 text-xs px-4 py-2.5 rounded-xl mb-5 text-center">
            Internal staff & resident entities (<strong>ITI Instructors, Creativa, NTI, Security</strong>) sign in using credentials issued directly by ITI Administration.
          </div>

          {serverError && (
            <div className="bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl mb-4">
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Full Name *"
                type="text"
                name="name"
                placeholder="Mohamed Hassan"
                value={formData.name}
                onChange={handleChange}
                error={errors.name}
              />
              <Input
                label="Phone Number *"
                type="tel"
                name="phoneNumber"
                placeholder="010XXXXXXXX"
                value={formData.phoneNumber}
                onChange={handleChange}
                error={errors.phoneNumber}
              />
            </div>

            <Input
              label="Email *"
              type="email"
              name="email"
              placeholder="you@example.com"
              value={formData.email}
              onChange={handleChange}
              error={errors.email}
            />

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-gray-700">Account Category *</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  {
                    key: "ExternalEvent",
                    title: "External Event Organizer",
                    desc: "Conferences, meetups, workshops, external companies",
                  },
                  {
                    key: "StudentActivity",
                    title: "Student Activity / Club",
                    desc: "Dedicated folder (Enactus, IEEE, GDG, etc.) + fixed team roster",
                  },
                ].map((opt) => (
                  <button
                    type="button"
                    key={opt.key}
                    onClick={() => setFormData({ ...formData, accountType: opt.key })}
                    className={`p-3 rounded-xl border text-left transition ${
                      formData.accountType === opt.key
                        ? "border-[#961d2c] bg-red-50/70"
                        : "border-gray-200 hover:border-gray-300 bg-white"
                    }`}
                  >
                    <p className="font-semibold text-xs text-gray-800">{opt.title}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label={formData.accountType === "StudentActivity" ? "Student Activity Name *" : "Organization / Event / Team *"}
                type="text"
                name="organizationName"
                placeholder={formData.accountType === "StudentActivity" ? "e.g. Enactus Portsaid / IEEE / GDG" : "e.g. Portsaid Developers / Tech Summit"}
                value={formData.organizationName}
                onChange={handleChange}
                error={errors.organizationName}
              />
              <Input
                label="Your Role / Responsibility *"
                type="text"
                name="positionTitle"
                placeholder={formData.accountType === "StudentActivity" ? "e.g. President, HR Head, Team Lead" : "e.g. Event Organizer, Coordinator"}
                value={formData.positionTitle}
                onChange={handleChange}
                error={errors.positionTitle}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Password *"
                type="password"
                name="password"
                placeholder="••••••••"
                value={formData.password}
                onChange={handleChange}
                error={errors.password}
              />
              <Input
                label="Confirm Password *"
                type="password"
                name="confirmPassword"
                placeholder="••••••••"
                value={formData.confirmPassword}
                onChange={handleChange}
                error={errors.confirmPassword}
              />
            </div>

            <div className="mt-1">
              <Button type="submit" loading={loading} fullWidth>
                Create Account
              </Button>
            </div>
          </form>

          <p className="text-center text-sm text-gray-500 mt-5">
            Already have an account?{" "}
            <Link to="/login" className="text-[#961d2c] font-semibold hover:underline">
              Sign in here
            </Link>
          </p>
        </div>
      </div>

      {/* Success Modal */}
      {successInfo && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-8 text-center flex flex-col gap-5">
            <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div>
              <h3 className="text-xl font-bold text-gray-800">Account Created!</h3>
              <p className="text-gray-600 text-sm mt-2">{successInfo.message}</p>
            </div>
            <Button onClick={() => navigate("/login")} fullWidth>
              Go to Sign In
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Register;
