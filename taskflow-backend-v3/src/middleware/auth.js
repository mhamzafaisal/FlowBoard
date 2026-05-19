// src/middleware/auth.js
// Verifies JWT and authorizes workspace access.
//
// Performance notes:
// - `protect` does NOT re-fetch the user from the DB. The JWT is signed by us and
//   already proves identity; we attach `req.user = { id }` and let downstream
//   handlers fetch what they actually need. This saves one round-trip per
//   authenticated request.
// - `requireMember` caches the membership on `req.membership` so `requireAdmin`
//   (when chained after it) can reuse it without a second query.

import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";

export const protect = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Not authorized. No token provided." });
    }

    const decoded = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET);
    req.user = { id: decoded.id };
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Token expired. Please log in again." });
    }
    return res.status(401).json({ message: "Invalid token." });
  }
};

// Loads the caller's membership once and stashes it on `req.membership`.
// Subsequent role checks read from there — no extra queries.
export const requireMember = async (req, res, next) => {
  try {
    if (req.membership) return next();

    const { workspaceId } = req.params;
    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: req.user.id } },
      select: { id: true, role: true, workspaceId: true, userId: true },
    });

    if (!membership) {
      return res.status(403).json({ message: "You are not a member of this workspace." });
    }

    req.membership = membership;
    next();
  } catch (error) {
    console.error("requireMember error:", error);
    res.status(500).json({ message: "Server error checking membership." });
  }
};

export const requireAdmin = async (req, res, next) => {
  // If requireMember ran first (the normal case), reuse its result.
  if (req.membership) {
    if (req.membership.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required." });
    }
    return next();
  }

  // Fallback: standalone use.
  try {
    const { workspaceId } = req.params;
    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: req.user.id } },
      select: { id: true, role: true, workspaceId: true, userId: true },
    });
    if (!membership || membership.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required." });
    }
    req.membership = membership;
    next();
  } catch (error) {
    console.error("requireAdmin error:", error);
    res.status(500).json({ message: "Server error checking permissions." });
  }
};
