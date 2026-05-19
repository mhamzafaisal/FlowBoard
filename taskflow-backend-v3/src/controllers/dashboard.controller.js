// src/controllers/dashboard.controller.js
// Aggregate stats for the dashboard page.
//
// Performance notes:
// - All queries run in parallel.
// - Every relation uses `select` (not `include`) so we ship only the fields
//   the dashboard renders. `include` returns every column on the relation,
//   which on Task means dragging the `description` field along for every row
//   in every list — wasted bandwidth.

import prisma from "../lib/prisma.js";

const PROJECT_REF = { id: true, name: true };
const USER_REF = { id: true, name: true, avatar: true };

// Slim Task select for dashboard lists — the UI only renders title / priority
// / dueDate / project / assignee. No description, no createdById, no
// timestamps beyond what's actually shown.
const TASK_SUMMARY_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  dueDate: true,
  projectId: true,
  project: { select: PROJECT_REF },
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/dashboard
// Returns all stats needed for the dashboard in one request.
// ─────────────────────────────────────────
export const getDashboard = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const now = new Date();
    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      totalProjects,
      totalMembers,
      tasksByStatus,
      overdueTasks,
      upcomingTasks,
      recentTasks,
      myTasks,
    ] = await Promise.all([
      prisma.project.count({ where: { workspaceId } }),

      prisma.workspaceMember.count({ where: { workspaceId } }),

      prisma.task.groupBy({
        by: ["status"],
        where: { project: { workspaceId } },
        _count: { status: true },
      }),

      prisma.task.findMany({
        where: {
          project: { workspaceId },
          dueDate: { lt: now },
          status: { not: "DONE" },
        },
        select: {
          ...TASK_SUMMARY_SELECT,
          assignee: { select: USER_REF },
        },
        orderBy: { dueDate: "asc" },
        take: 5,
      }),

      prisma.task.findMany({
        where: {
          project: { workspaceId },
          dueDate: { gte: now, lte: in7Days },
          status: { not: "DONE" },
        },
        select: {
          ...TASK_SUMMARY_SELECT,
          assignee: { select: USER_REF },
        },
        orderBy: { dueDate: "asc" },
        take: 5,
      }),

      prisma.task.findMany({
        where: { project: { workspaceId } },
        select: {
          ...TASK_SUMMARY_SELECT,
          createdBy: { select: USER_REF },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),

      prisma.task.findMany({
        where: {
          project: { workspaceId },
          assigneeId: req.user.id,
          status: { not: "DONE" },
        },
        select: TASK_SUMMARY_SELECT,
        orderBy: { dueDate: "asc" },
        take: 10,
      }),
    ]);

    const taskCounts = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    for (const g of tasksByStatus) taskCounts[g.status] = g._count.status;

    const totalTasks = taskCounts.TODO + taskCounts.IN_PROGRESS + taskCounts.IN_REVIEW + taskCounts.DONE;
    const completionRate = totalTasks > 0
      ? Math.round((taskCounts.DONE / totalTasks) * 100)
      : 0;

    res.status(200).json({
      success: true,
      dashboard: {
        stats: {
          totalProjects,
          totalMembers,
          totalTasks,
          completionRate,
          taskCounts,
        },
        overdueTasks,
        upcomingTasks,
        recentTasks,
        myTasks,
      },
    });
  } catch (error) {
    console.error("GetDashboard error:", error);
    res.status(500).json({ message: "Server error fetching dashboard." });
  }
};
