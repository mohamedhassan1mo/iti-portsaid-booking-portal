import "dotenv/config";
import express from "express";
import cors from "cors";
import { ensureDbReady } from "./db.js";
import authRoutes from "./routes/auth.js";
import metaRoutes from "./routes/meta.js";
import roomRoutes from "./routes/rooms.js";
import reservationRoutes from "./routes/reservations.js";
import notificationRoutes from "./routes/notifications.js";
import reportRoutes from "./routes/reports.js";
import securityRoutes from "./routes/security.js";
import fileRoutes from "./routes/files.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Security response headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

// Scoped CORS in production using APP_URL; permissive in local dev/test
const allowedOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || process.env.NODE_ENV !== "production" || !allowedOrigin) {
        return callback(null, true);
      }
      if (origin === allowedOrigin) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "6mb" }));

// Sliding-window rate limiter on auth endpoints (brute-force protection)
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 25;
const authAttempts = new Map();

function authRateLimiter(req, res, next) {
  if (process.env.NODE_ENV === "test" || process.env.DISABLE_RATE_LIMIT === "true") {
    return next();
  }
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  const now = Date.now();
  const timestamps = (authAttempts.get(ip) || []).filter((t) => now - t < AUTH_WINDOW_MS);
  if (timestamps.length >= AUTH_MAX_ATTEMPTS) {
    return res.status(429).json({
      error: "Too many login or registration attempts. Please wait 15 minutes and try again.",
    });
  }
  timestamps.push(now);
  authAttempts.set(ip, timestamps);
  if (authAttempts.size > 1000) {
    authAttempts.clear();
  }
  return next();
}

app.use(["/api/Auth/login", "/api/auth/login", "/api/Auth/register", "/api/auth/register"], authRateLimiter);

// Ensure database schema and seed accounts exist on cold start
app.use(async (_req, res, next) => {
  try {
    await ensureDbReady();
    return next();
  } catch (err) {
    console.error("Database initialization failed:", err);
    return res.status(500).json({ error: "Database initialization failed." });
  }
});

app.get("/api/health", (_req, res) => {
  res.status(200).send("Healthy");
});

app.use("/api/Auth", authRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/Meta", metaRoutes);
app.use("/api/meta", metaRoutes);
app.use("/api/Room", roomRoutes);
app.use("/api/room", roomRoutes);
app.use("/api/Reservation", reservationRoutes);
app.use("/api/reservation", reservationRoutes);
app.use("/api/Notification", notificationRoutes);
app.use("/api/notification", notificationRoutes);
app.use("/api/Reports", reportRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/Security", securityRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/Files", fileRoutes);
app.use("/api/files", fileRoutes);

app.use((err, _req, res, _next) => {
  if (err?.message === "Origin not allowed by CORS") {
    return res.status(403).json({ error: "Origin not allowed by CORS." });
  }
  console.error("Unhandled API error:", err);
  return res.status(500).json({ error: "Internal server error." });
});

export default app;
