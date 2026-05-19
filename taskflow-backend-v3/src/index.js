// src/index.js
// TaskFlow Backend — Entry Point.
// Starts Express + Socket.IO (whiteboard namespace) on the same HTTP server.

import express from "express";
import cors from "cors";
import compression from "compression";
import dotenv from "dotenv";
import { createServer } from "http";
import authRoutes from "./routes/auth.routes.js";
import workspaceRoutes from "./routes/workspace.routes.js";
import inviteRoutes from "./routes/invite.routes.js";
import { initSocket } from "./socket.js";

dotenv.config();

const app = express();
app.disable("x-powered-by");
const PORT = process.env.PORT || 5000;

// ─────────────────────────────────────────
// MIDDLEWARE
// ─────────────────────────────────────────
// CORS — in development we reflect any origin so localhost / 127.0.0.1 /
// [::1] / a LAN IP all work without manual config. The frontend may be
// opened on any of these, and on Windows `localhost` often resolves via
// IPv6, so a single hard-coded origin silently breaks CORS — browsers then
// block the response and the frontend sees a network error (toast falls
// back to "Login failed"). In production, restrict to CLIENT_URL.
const isProd = process.env.NODE_ENV === "production";
const allowedOrigins = new Set(
  [
    process.env.CLIENT_URL,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ].filter(Boolean)
);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (!isProd) return cb(null, true);
      cb(null, allowedOrigins.has(origin));
    },
    credentials: true,
  })
);
// gzip JSON responses — typically 3-8× smaller payloads. Skipped for bodies
// under ~1 KB (compression's default threshold).
app.use(compression());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use("/api/auth", authRoutes);
app.use("/api/workspaces", workspaceRoutes);
app.use("/api/invites", inviteRoutes);

// 404
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.path} not found.` });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({
    message: "An unexpected error occurred.",
    ...(process.env.NODE_ENV === "development" && { error: err.message }),
  });
});

// ─────────────────────────────────────────
// HTTP + Socket.IO (shared port)
// ─────────────────────────────────────────
const httpServer = createServer(app);
initSocket(httpServer);

httpServer.listen(PORT, () => {
  console.log(`
  ✅ TaskFlow API running
  ─────────────────────────
  Local:        http://localhost:${PORT}
  Health:       http://localhost:${PORT}/health
  Whiteboard:   ws://localhost:${PORT}/whiteboard
  Env:          ${process.env.NODE_ENV || "development"}
  `);
});
