// src/controllers/task.controller.js
// Create, read, update, delete tasks inside a project.
//
// Performance notes: every endpoint uses explicit `select` so we don't ship
// timestamps, descriptions, or creator metadata the kanban card never reads.

import prisma from "../lib/prisma.js";
import { broadcastTask } from "../socket.js";
import { TASK_CARD_SELECT } from "../lib/selects.js";

// Clients on the kanban page send their /project socket id in this header so
// the server can exclude them from their own broadcast (their optimistic UI
// already reflects the change — re-applying would clobber drag position etc.).
const senderSocketId = (req) => req.headers["x-socket-id"] || null;

// ─────────────────────────────────────────
// POST /api/workspaces/:workspaceId/projects/:projectId/tasks
// ─────────────────────────────────────────
export const createTask = async (req, res) => {
  try {
    const { projectId } = req.params;
    const { title, description, status, priority, dueDate, assigneeId } = req.body;

    const task = await prisma.task.create({
      data: {
        title,
        description,
        status: status || "TODO",
        priority: priority || "MEDIUM",
        dueDate: dueDate ? new Date(dueDate) : null,
        projectId,
        assigneeId: assigneeId || null,
        createdById: req.user.id,
      },
      select: TASK_CARD_SELECT,
    });

    broadcastTask(projectId, "task:created", task, senderSocketId(req));
    res.status(201).json({ success: true, task });
  } catch (error) {
    console.error("CreateTask error:", error);
    res.status(500).json({ message: "Server error creating task." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/projects/:projectId/tasks
// Supports filtering: ?status=TODO&priority=HIGH&assigneeId=xxx
// ─────────────────────────────────────────
export const getTasks = async (req, res) => {
  try {
    const { projectId } = req.params;
    const { status, priority, assigneeId } = req.query;

    const where = { projectId };
    if (status) where.status = status;
    if (priority) where.priority = priority;
    if (assigneeId) where.assigneeId = assigneeId;

    const tasks = await prisma.task.findMany({
      where,
      select: TASK_CARD_SELECT,
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    });

    // Group tasks by status for the kanban board on frontend
    const grouped = { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] };
    for (const t of tasks) grouped[t.status]?.push(t);

    res.status(200).json({ success: true, tasks, grouped });
  } catch (error) {
    console.error("GetTasks error:", error);
    res.status(500).json({ message: "Server error fetching tasks." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/projects/:projectId/tasks/:taskId
// ─────────────────────────────────────────
export const getTask = async (req, res) => {
  try {
    const { taskId } = req.params;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: {
        ...TASK_CARD_SELECT,
        createdBy: { select: { id: true, name: true, email: true } },
        project: { select: { id: true, name: true } },
      },
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found." });
    }

    res.status(200).json({ success: true, task });
  } catch (error) {
    console.error("GetTask error:", error);
    res.status(500).json({ message: "Server error fetching task." });
  }
};

// ─────────────────────────────────────────
// PATCH /api/workspaces/:workspaceId/projects/:projectId/tasks/:taskId
// ─────────────────────────────────────────
export const updateTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { title, description, status, priority, dueDate, assigneeId } = req.body;

    const updateData = {};
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (status !== undefined) updateData.status = status;
    if (priority !== undefined) updateData.priority = priority;
    if (dueDate !== undefined) updateData.dueDate = dueDate ? new Date(dueDate) : null;
    if (assigneeId !== undefined) updateData.assigneeId = assigneeId || null;

    const task = await prisma.task.update({
      where: { id: taskId },
      data: updateData,
      select: TASK_CARD_SELECT,
    });

    broadcastTask(task.projectId, "task:updated", task, senderSocketId(req));
    res.status(200).json({ success: true, task });
  } catch (error) {
    console.error("UpdateTask error:", error);
    res.status(500).json({ message: "Server error updating task." });
  }
};

// ─────────────────────────────────────────
// DELETE /api/workspaces/:workspaceId/projects/:projectId/tasks/:taskId
// ─────────────────────────────────────────
export const deleteTask = async (req, res) => {
  try {
    const { taskId } = req.params;

    // Need projectId for the broadcast — fetch then delete in one transaction.
    const deleted = await prisma.task.delete({
      where: { id: taskId },
      select: { id: true, projectId: true },
    });

    broadcastTask(deleted.projectId, "task:deleted", { id: deleted.id }, senderSocketId(req));
    res.status(200).json({ success: true, message: "Task deleted." });
  } catch (error) {
    console.error("DeleteTask error:", error);
    res.status(500).json({ message: "Server error deleting task." });
  }
};
