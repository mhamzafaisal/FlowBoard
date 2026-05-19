// src/controllers/auth.controller.js
// Handles user registration, login (email/password), profile fetch, and
// profile update. Every successful auth path also auto-accepts any pending
// workspace invites for that user's email.

import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";
import { autoAcceptPendingInvites } from "../lib/autoAcceptInvites.js";

const signToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });

const sendAuthResponse = (res, statusCode, user, token, extras = {}) =>
  res.status(statusCode).json({
    success: true,
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
      createdAt: user.createdAt,
    },
    ...extras,
  });

// ─────────────────────────────────────────
// POST /api/auth/register
// ─────────────────────────────────────────
export const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required." });
    }
    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      return res.status(400).json({ message: "Email already in use." });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { name, email: normalizedEmail, password: hashedPassword },
    });

    // Auto-accept invites is a "nice to have" side-effect — never let it
    // block the actual sign-in path. If it throws, log and continue.
    let acceptedWorkspaceIds = [];
    try {
      acceptedWorkspaceIds = await autoAcceptPendingInvites(user.id, user.email);
    } catch (err) {
      console.error("autoAcceptPendingInvites failed (non-fatal):", err);
    }

    const token = signToken(user.id);
    sendAuthResponse(res, 201, user, token, {
      acceptedInvites: acceptedWorkspaceIds.length,
      firstWorkspaceId: acceptedWorkspaceIds[0] || null,
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ message: "Server error during registration." });
  }
};

// ─────────────────────────────────────────
// POST /api/auth/login
// ─────────────────────────────────────────
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = (email || "").toLowerCase().trim();

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || !user.password) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ message: "Invalid email or password." });

    // Auto-accept invites is a "nice to have" side-effect — never let it
    // block the actual sign-in path. If it throws, log and continue.
    let acceptedWorkspaceIds = [];
    try {
      acceptedWorkspaceIds = await autoAcceptPendingInvites(user.id, user.email);
    } catch (err) {
      console.error("autoAcceptPendingInvites failed (non-fatal):", err);
    }

    const token = signToken(user.id);
    sendAuthResponse(res, 200, user, token, {
      acceptedInvites: acceptedWorkspaceIds.length,
      firstWorkspaceId: acceptedWorkspaceIds[0] || null,
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error during login." });
  }
};

// ─────────────────────────────────────────
// GET /api/auth/me  (protected)
// ─────────────────────────────────────────
export const getMe = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
        createdAt: true,
      },
    });
    res.status(200).json({ success: true, user });
  } catch (error) {
    console.error("GetMe error:", error);
    res.status(500).json({ message: "Server error fetching profile." });
  }
};

// ─────────────────────────────────────────
// PATCH /api/auth/me  (protected)
// ─────────────────────────────────────────
export const updateMe = async (req, res) => {
  try {
    const { name, avatar } = req.body;
    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (avatar !== undefined) updateData.avatar = avatar;

    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: updateData,
      select: { id: true, name: true, email: true, avatar: true },
    });
    res.status(200).json({ success: true, user });
  } catch (error) {
    console.error("UpdateMe error:", error);
    res.status(500).json({ message: "Server error updating profile." });
  }
};
