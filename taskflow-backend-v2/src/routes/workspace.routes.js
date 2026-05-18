// src/routes/workspace.routes.js
import { Router } from "express";
import { protect, requireAdmin, requireMember } from "../middleware/auth.js";
import {
  createWorkspace, getMyWorkspaces, getWorkspace,
  updateWorkspace, deleteWorkspace,
} from "../controllers/workspace.controller.js";
import { getMembers, updateMemberRole, removeMember } from "../controllers/member.controller.js";
import { sendInvite, getInvites, cancelInvite } from "../controllers/invite.controller.js";
import { createProject, getProjects, getProject, updateProject, deleteProject } from "../controllers/project.controller.js";
import { createTask, getTasks, getTask, updateTask, deleteTask } from "../controllers/task.controller.js";
import { getDashboard } from "../controllers/dashboard.controller.js";

const router = Router();

// All workspace routes require auth
router.use(protect);

// Workspace CRUD
router.post("/", createWorkspace);
router.get("/", getMyWorkspaces);
router.get("/:workspaceId", requireMember, getWorkspace);
router.patch("/:workspaceId", requireMember, requireAdmin, updateWorkspace);
router.delete("/:workspaceId", requireMember, deleteWorkspace);

// Dashboard
router.get("/:workspaceId/dashboard", requireMember, getDashboard);

// Members
router.get("/:workspaceId/members", requireMember, getMembers);
router.patch("/:workspaceId/members/:userId", requireMember, requireAdmin, updateMemberRole);
router.delete("/:workspaceId/members/:userId", requireMember, removeMember);

// Invites
router.post("/:workspaceId/invites", requireMember, requireAdmin, sendInvite);
router.get("/:workspaceId/invites", requireMember, requireAdmin, getInvites);
router.delete("/:workspaceId/invites/:inviteId", requireMember, requireAdmin, cancelInvite);

// Projects
router.post("/:workspaceId/projects", requireMember, createProject);
router.get("/:workspaceId/projects", requireMember, getProjects);
router.get("/:workspaceId/projects/:projectId", requireMember, getProject);
router.patch("/:workspaceId/projects/:projectId", requireMember, updateProject);
router.delete("/:workspaceId/projects/:projectId", requireMember, deleteProject);

// Tasks
router.post("/:workspaceId/projects/:projectId/tasks", requireMember, createTask);
router.get("/:workspaceId/projects/:projectId/tasks", requireMember, getTasks);
router.get("/:workspaceId/projects/:projectId/tasks/:taskId", requireMember, getTask);
router.patch("/:workspaceId/projects/:projectId/tasks/:taskId", requireMember, updateTask);
router.delete("/:workspaceId/projects/:projectId/tasks/:taskId", requireMember, deleteTask);

export default router;
