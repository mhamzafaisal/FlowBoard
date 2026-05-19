// src/controllers/workspace.controller.js
// Create, read, update, delete workspaces.

import prisma from "../lib/prisma.js";
import { USER_PUBLIC } from "../lib/selects.js";

// ─────────────────────────────────────────
// POST /api/workspaces
// Creates a new workspace and adds the creator as ADMIN.
// ─────────────────────────────────────────
export const createWorkspace = async (req, res) => {
  try {
    const { name, description } = req.body;

    const baseSlug = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

    const workspace = await prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({
        data: { name, slug, description, ownerId: req.user.id },
        select: {
          id: true, name: true, slug: true, description: true,
          ownerId: true, createdAt: true, updatedAt: true,
        },
      });
      await tx.workspaceMember.create({
        data: { workspaceId: ws.id, userId: req.user.id, role: "ADMIN" },
      });
      return ws;
    });

    res.status(201).json({ success: true, workspace });
  } catch (error) {
    console.error("CreateWorkspace error:", error);
    res.status(500).json({ message: "Server error creating workspace." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces
// All workspaces the logged-in user belongs to.
// ─────────────────────────────────────────
export const getMyWorkspaces = async (req, res) => {
  try {
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: req.user.id },
      select: {
        role: true,
        workspace: {
          select: {
            id: true, name: true, slug: true, description: true,
            ownerId: true, createdAt: true, updatedAt: true,
            _count: { select: { members: true, projects: true } },
          },
        },
      },
    });

    const workspaces = memberships.map((m) => ({ ...m.workspace, myRole: m.role }));
    res.status(200).json({ success: true, workspaces });
  } catch (error) {
    console.error("GetMyWorkspaces error:", error);
    res.status(500).json({ message: "Server error fetching workspaces." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId
// Single workspace with members + projects (for the workspace home page).
// ─────────────────────────────────────────
export const getWorkspace = async (req, res) => {
  try {
    const { workspaceId } = req.params;

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        id: true, name: true, slug: true, description: true,
        ownerId: true, createdAt: true, updatedAt: true,
        owner: { select: USER_PUBLIC },
        members: {
          select: {
            id: true, role: true, userId: true, joinedAt: true,
            user: { select: USER_PUBLIC },
          },
          orderBy: { joinedAt: "asc" },
        },
        projects: {
          select: {
            id: true, name: true, description: true,
            createdAt: true, updatedAt: true,
            _count: { select: { tasks: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found." });
    }

    res.status(200).json({ success: true, workspace });
  } catch (error) {
    console.error("GetWorkspace error:", error);
    res.status(500).json({ message: "Server error fetching workspace." });
  }
};

// ─────────────────────────────────────────
// PATCH /api/workspaces/:workspaceId  (admin only)
// ─────────────────────────────────────────
export const updateWorkspace = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const { name, description } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;

    const workspace = await prisma.workspace.update({
      where: { id: workspaceId },
      data: updateData,
      select: {
        id: true, name: true, slug: true, description: true,
        ownerId: true, createdAt: true, updatedAt: true,
      },
    });

    res.status(200).json({ success: true, workspace });
  } catch (error) {
    console.error("UpdateWorkspace error:", error);
    res.status(500).json({ message: "Server error updating workspace." });
  }
};

// ─────────────────────────────────────────
// DELETE /api/workspaces/:workspaceId  (owner only)
// ─────────────────────────────────────────
export const deleteWorkspace = async (req, res) => {
  try {
    const { workspaceId } = req.params;

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { ownerId: true },
    });
    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found." });
    }
    if (workspace.ownerId !== req.user.id) {
      return res.status(403).json({ message: "Only the workspace owner can delete it." });
    }

    await prisma.workspace.delete({ where: { id: workspaceId } });

    res.status(200).json({ success: true, message: "Workspace deleted." });
  } catch (error) {
    console.error("DeleteWorkspace error:", error);
    res.status(500).json({ message: "Server error deleting workspace." });
  }
};
