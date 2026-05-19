// src/lib/selects.js
// Shared Prisma `select` shapes used across multiple controllers.
//
// We prefer explicit `select` over `include` everywhere — `include` returns
// every column on the relation (timestamps, passwords, etc.). Centralizing the
// shared shapes here keeps the kanban payload, member list, and dashboard in
// agreement on what fields the UI actually reads.

// Public user fields safe to ship anywhere: never includes `password`.
export const USER_PUBLIC = { id: true, name: true, email: true, avatar: true };

// Kanban card payload — only fields the UI renders.
export const TASK_CARD_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueDate: true,
  projectId: true,
  assigneeId: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: USER_PUBLIC },
};
