// src/lib/autoAcceptInvites.js
// Whenever a user authenticates (register or login), we
// auto-accept any PENDING invites addressed to their email. This is the
// linchpin of the "no friction" invite flow — the user never has to find an
// email link; the moment they sign in, they're already in the workspace.

import prisma from "./prisma.js";

export async function autoAcceptPendingInvites(userId, email) {
  const now = new Date();
  const pending = await prisma.invite.findMany({
    where: { email, status: "PENDING", expiresAt: { gt: now } },
    select: { id: true, workspaceId: true },
  });
  if (pending.length === 0) return [];

  // We do it in a single transaction so we either join every workspace or
  // none (avoids partial state if anything throws).
  const ops = [];
  for (const inv of pending) {
    ops.push(
      prisma.workspaceMember.upsert({
        where: { workspaceId_userId: { workspaceId: inv.workspaceId, userId } },
        create: { workspaceId: inv.workspaceId, userId, role: "MEMBER" },
        update: {}, // already a member: leave the existing membership alone.
      })
    );
  }
  ops.push(
    prisma.invite.updateMany({
      where: { id: { in: pending.map((p) => p.id) } },
      data: { status: "ACCEPTED" },
    })
  );

  await prisma.$transaction(ops);
  return pending.map((p) => p.workspaceId);
}

// Mark all PENDING invites for a given email as EXPIRED so they no longer
// appear in the user's pending list. Used by the explicit "Decline" UI.
export async function declineInvitesForToken(token, userEmail) {
  const invite = await prisma.invite.findUnique({
    where: { token },
    select: { id: true, email: true, status: true, workspaceId: true },
  });
  if (!invite) return { ok: false, code: 404, message: "Invite not found" };
  if (invite.email !== userEmail) {
    return { ok: false, code: 403, message: "This invite was sent to a different email" };
  }
  if (invite.status !== "PENDING") {
    return { ok: false, code: 400, message: `Invite already ${invite.status.toLowerCase()}` };
  }
  await prisma.invite.update({
    where: { id: invite.id },
    data: { status: "CANCELLED" },
  });
  return { ok: true, workspaceId: invite.workspaceId };
}
