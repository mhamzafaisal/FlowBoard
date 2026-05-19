// src/lib/prisma.js
// Single shared Prisma client instance for the whole app.
// Logging is opt-in via PRISMA_LOG=query — by default we only log warnings/errors,
// because serializing every SQL query to stdout adds latency on every request.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient({
  log: process.env.PRISMA_LOG === "query"
    ? ["query", "warn", "error"]
    : ["warn", "error"],
});

export default prisma;
