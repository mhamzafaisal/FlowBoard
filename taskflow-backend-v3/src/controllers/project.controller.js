// src/controllers/project.controller.js
// Create, read, update, delete projects inside a workspace.
//
// Performance notes:
// - Selects are field-explicit. `include` pulls every column on the relation
//   (including timestamps, password, etc.), which is wasted bandwidth.
// - `getProject` runs project, tasks, and workspace members in parallel and
//   returns `members` in the same payload so the kanban page only needs one
//   round-trip instead of three.

import prisma from "../lib/prisma.js";
import { USER_PUBLIC, TASK_CARD_SELECT } from "../lib/selects.js";

const PROJECT_LIST_SELECT = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  createdById: true,
  workspaceId: true,
  _count: { select: { tasks: true } },
};

// ─────────────────────────────────────────
// POST /api/workspaces/:workspaceId/projects
// ─────────────────────────────────────────
export const createProject = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const { name, description } = req.body;

    const project = await prisma.project.create({
      data: { name, description, workspaceId, createdById: req.user.id },
      select: PROJECT_LIST_SELECT,
    });

    res.status(201).json({ success: true, project });
  } catch (error) {
    console.error("CreateProject error:", error);
    res.status(500).json({ message: "Server error creating project." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/projects
// ─────────────────────────────────────────
export const getProjects = async (req, res) => {
  try {
    const { workspaceId } = req.params;

    const projects = await prisma.project.findMany({
      where: { workspaceId },
      select: PROJECT_LIST_SELECT,
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ success: true, projects });
  } catch (error) {
    console.error("GetProjects error:", error);
    res.status(500).json({ message: "Server error fetching projects." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/projects/:projectId
// Returns the project, its tasks (grouped kanban-style), AND the workspace
// member list — the kanban page needs all three to render, so we return them
// in one round-trip.
// ─────────────────────────────────────────
export const getProject = async (req, res) => {
  try {
    const { workspaceId, projectId } = req.params;

    const [project, tasks, members] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          name: true,
          description: true,
          workspaceId: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.task.findMany({
        where: { projectId },
        select: TASK_CARD_SELECT,
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      }),
      prisma.workspaceMember.findMany({
        where: { workspaceId },
        select: {
          id: true,
          role: true,
          userId: true,
          user: { select: USER_PUBLIC },
        },
        orderBy: { joinedAt: "asc" },
      }),
    ]);

    if (!project) {
      return res.status(404).json({ message: "Project not found." });
    }

    const grouped = { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] };
    for (const t of tasks) grouped[t.status]?.push(t);

    res.status(200).json({
      success: true,
      project: { ...project, tasks, grouped },
      members,
    });
  } catch (error) {
    console.error("GetProject error:", error);
    res.status(500).json({ message: "Server error fetching project." });
  }
};

// ─────────────────────────────────────────
// PATCH /api/workspaces/:workspaceId/projects/:projectId
// ─────────────────────────────────────────
export const updateProject = async (req, res) => {
  try {
    const { projectId } = req.params;
    const { name, description } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;

    const project = await prisma.project.update({
      where: { id: projectId },
      data: updateData,
      select: PROJECT_LIST_SELECT,
    });

    res.status(200).json({ success: true, project });
  } catch (error) {
    console.error("UpdateProject error:", error);
    res.status(500).json({ message: "Server error updating project." });
  }
};

// ─────────────────────────────────────────
// DELETE /api/workspaces/:workspaceId/projects/:projectId
// ─────────────────────────────────────────
export const deleteProject = async (req, res) => {
  try {
    const { projectId } = req.params;

    // All tasks cascade-delete via Prisma schema
    await prisma.project.delete({ where: { id: projectId } });

    res.status(200).json({ success: true, message: "Project deleted." });
  } catch (error) {
    console.error("DeleteProject error:", error);
    res.status(500).json({ message: "Server error deleting project." });
  }
};
