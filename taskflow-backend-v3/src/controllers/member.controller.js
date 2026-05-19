// src/controllers/member.controller.js
// Manage workspace members — list, update role, remove

import prisma from "../lib/prisma.js";
import { USER_PUBLIC } from "../lib/selects.js";

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/members
// For admins, also returns the workspace's PENDING invites so the members
// page can render its "Pending invites" section without a separate request.
// ─────────────────────────────────────────
export const getMembers = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const isAdmin = req.membership?.role === "ADMIN";

    const [members, pendingInvites] = await Promise.all([
      prisma.workspaceMember.findMany({
        where: { workspaceId },
        select: {
          id: true,
          role: true,
          userId: true,
          joinedAt: true,
          user: { select: USER_PUBLIC },
        },
        orderBy: { joinedAt: "asc" },
      }),
      isAdmin
        ? prisma.invite.findMany({
            where: { workspaceId, status: "PENDING" },
            select: {
              id: true,
              email: true,
              token: true,
              expiresAt: true,
              createdAt: true,
              sentBy: { select: { id: true, name: true, email: true } },
            },
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve(null),
    ]);

    res.status(200).json({ success: true, members, pendingInvites });
  } catch (error) {
    console.error("GetMembers error:", error);
    res.status(500).json({ message: "Server error fetching members." });
  }
};

// ─────────────────────────────────────────
// PATCH /api/workspaces/:workspaceId/members/:userId
// Change a member's role (admin only)
// ─────────────────────────────────────────
export const updateMemberRole = async (req, res) => {
  try {
    const { workspaceId, userId } = req.params;
    const { role } = req.body;

    if (!["ADMIN", "MEMBER"].includes(role)) {
      return res.status(400).json({ message: "Role must be ADMIN or MEMBER." });
    }

    // Can't change your own role
    if (userId === req.user.id) {
      return res.status(400).json({ message: "You cannot change your own role." });
    }

    const member = await prisma.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId, userId } },
      data: { role },
      include: { user: { select: { id: true, name: true, email: true } } },
    });

    res.status(200).json({ success: true, member });
  } catch (error) {
    console.error("UpdateMemberRole error:", error);
    res.status(500).json({ message: "Server error updating role." });
  }
};

// ─────────────────────────────────────────
// DELETE /api/workspaces/:workspaceId/members/:userId
// Authorized for: (a) the user themselves (leaving), or (b) an ADMIN removing
// another member. The owner can never be removed (they must delete the
// workspace instead).
// ─────────────────────────────────────────
export const removeMember = async (req, res) => {
  try {
    const { workspaceId, userId } = req.params;
    const isSelf = userId === req.user.id;
    const isAdmin = req.membership?.role === "ADMIN";

    if (!isSelf && !isAdmin) {
      return res.status(403).json({
        message: "Only admins can remove other members.",
      });
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { ownerId: true },
    });
    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found." });
    }

    // The owner can't be removed — they must delete the workspace.
    if (workspace.ownerId === userId) {
      const msg = isSelf
        ? "You own this workspace — delete it from Settings instead of leaving."
        : "Cannot remove the workspace owner.";
      return res.status(400).json({ message: msg });
    }

    await prisma.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId, userId } },
    });

    res.status(200).json({ success: true, message: isSelf ? "Left workspace." : "Member removed." });
  } catch (error) {
    console.error("RemoveMember error:", error);
    res.status(500).json({ message: "Server error removing member." });
  }
};
