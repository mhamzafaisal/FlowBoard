// src/controllers/invite.controller.js
// Workspace invites. Designed to fail soft:
//  - `sendInvite` accepts either { email } or { emails: [...] }; each is
//    processed independently so one bad address doesn't fail the rest.
//  - `acceptInvite` is idempotent for the original recipient: if they're
//    already a member of the workspace, returns 200 with the workspaceId so
//    the UI can just navigate them there.
//  - `getMyInvites` lets the frontend show a "Pending invites" panel in-app
//    so the user doesn't depend on email delivery to find their invitations.

import { Resend } from "resend";
import prisma from "../lib/prisma.js";
import { declineInvitesForToken } from "../lib/autoAcceptInvites.js";

let resend = null;
const getResend = () => {
  if (!process.env.RESEND_API_KEY) return null;
  if (!resend) resend = new Resend(process.env.RESEND_API_KEY);
  return resend;
};

function normalizeEmail(s) {
  return (s || "").toLowerCase().trim();
}

function isValidEmail(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

// ─────────────────────────────────────────
// POST /api/workspaces/:workspaceId/invites
// Body: { email } OR { emails: string[] }
// Returns: { success, results: [{ email, status: 'sent'|'already-member'|'already-pending'|'invalid'|'error', message? }] }
// ─────────────────────────────────────────
export const sendInvite = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const single = req.body?.email ? [req.body.email] : [];
    const many = Array.isArray(req.body?.emails) ? req.body.emails : [];
    const raw = [...single, ...many];

    // Dedupe + normalize.
    const seen = new Set();
    const emails = [];
    for (const e of raw) {
      const n = normalizeEmail(e);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      emails.push(n);
    }

    if (emails.length === 0) {
      return res.status(400).json({ message: "Provide at least one email." });
    }

    // Load workspace + sender names once (used in every email body).
    const [workspace, sender] = await Promise.all([
      prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, name: true },
      }),
      prisma.user.findUnique({
        where: { id: req.user.id },
        select: { name: true, email: true },
      }),
    ]);
    if (!workspace) return res.status(404).json({ message: "Workspace not found." });

    // Pre-fetch existing users / members / pending invites in three batched
    // queries so we don't N+1 over the email list.
    const [usersByEmail, pendingByEmail] = await Promise.all([
      prisma.user.findMany({
        where: { email: { in: emails } },
        select: { id: true, email: true },
      }),
      prisma.invite.findMany({
        where: { workspaceId, email: { in: emails }, status: "PENDING" },
        select: { email: true },
      }),
    ]);
    const userByEmail = new Map(usersByEmail.map((u) => [u.email, u]));
    const existingMembers = await prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        userId: { in: usersByEmail.map((u) => u.id) },
      },
      select: { userId: true },
    });
    const memberUserIds = new Set(existingMembers.map((m) => m.userId));
    const pendingSet = new Set(pendingByEmail.map((p) => p.email));

    const results = [];
    const invitesToCreate = [];

    for (const email of emails) {
      if (!isValidEmail(email)) {
        results.push({ email, status: "invalid", message: "Invalid email address" });
        continue;
      }
      const existingUser = userByEmail.get(email);
      if (existingUser && memberUserIds.has(existingUser.id)) {
        results.push({ email, status: "already-member" });
        continue;
      }
      if (pendingSet.has(email)) {
        results.push({ email, status: "already-pending" });
        continue;
      }
      invitesToCreate.push(email);
    }

    // Create all new invites in a single createMany — but we still need the
    // tokens back for the email links, so we generate UUIDs client-side.
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (invitesToCreate.length > 0) {
      // createMany doesn't return ids; create individually so we can read back
      // the token. Still parallel.
      const created = await Promise.all(
        invitesToCreate.map((email) =>
          prisma.invite.create({
            data: {
              email,
              workspaceId,
              sentById: req.user.id,
              expiresAt,
            },
            select: { token: true, email: true },
          })
        )
      );

      const client = getResend();
      const inviteUrlBase = `${process.env.CLIENT_URL}/invite`;

      // Send emails in parallel (or skip if no Resend key).
      await Promise.all(
        created.map(async (inv) => {
          const inviteUrl = `${inviteUrlBase}/${inv.token}`;
          if (client) {
            try {
              await client.emails.send({
                from: "TaskFlow <onboarding@resend.dev>",
                to: inv.email,
                subject: `You're invited to join ${workspace.name} on TaskFlow`,
                html: emailTemplate({
                  workspaceName: workspace.name,
                  senderName: sender?.name || "A teammate",
                  inviteUrl,
                }),
              });
            } catch (err) {
              console.error("Resend send failed:", err);
            }
          } else {
            console.log(`\n📨 INVITE LINK for ${inv.email}: ${inviteUrl}\n`);
          }
          results.push({ email: inv.email, status: "sent" });
        })
      );
    }

    // Sort results in input order for nice UX (errors first, then sent).
    results.sort((a, b) => emails.indexOf(a.email) - emails.indexOf(b.email));

    res.status(201).json({ success: true, results });
  } catch (error) {
    console.error("SendInvite error:", error);
    res.status(500).json({ message: "Server error sending invites." });
  }
};

function emailTemplate({ workspaceName, senderName, inviteUrl }) {
  return `
    <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;">
      <h2 style="margin:0 0 16px;font-size:22px;color:#111;">You've been invited!</h2>
      <p style="color:#444;line-height:1.6;">
        <strong>${senderName}</strong> has invited you to join
        <strong>${workspaceName}</strong> on TaskFlow.
      </p>
      <a href="${inviteUrl}" style="display:inline-block;margin:24px 0;padding:12px 28px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">Accept Invite</a>
      <p style="color:#999;font-size:13px;">Or sign in to TaskFlow with this email and the invitation will be added automatically. Expires in 7 days.</p>
    </div>
  `;
}

// ─────────────────────────────────────────
// POST /api/invites/:token/accept (protected)
// Idempotent: if the user is already a member of the invite's workspace,
// returns 200 with the workspaceId instead of an error. This makes the
// auto-accept-on-login flow "just work" — the click-through from the email
// always lands at the workspace, whether the invite was redeemed by the
// click or by the prior login.
// ─────────────────────────────────────────
export const acceptInvite = async (req, res) => {
  try {
    const { token } = req.params;

    const [invite, me] = await Promise.all([
      prisma.invite.findUnique({
        where: { token },
        select: {
          token: true,
          email: true,
          status: true,
          expiresAt: true,
          workspaceId: true,
          workspace: { select: { name: true } },
        },
      }),
      prisma.user.findUnique({
        where: { id: req.user.id },
        select: { email: true },
      }),
    ]);

    if (!invite) return res.status(404).json({ message: "Invalid invite link." });
    if (me?.email !== invite.email) {
      return res.status(403).json({ message: "This invite was sent to a different email address." });
    }

    // Already redeemed (e.g. auto-accepted at login). Treat as success so the
    // UI can just route them to the workspace.
    if (invite.status === "ACCEPTED") {
      const member = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId: invite.workspaceId, userId: req.user.id },
        },
        select: { id: true },
      });
      if (member) {
        return res.status(200).json({
          success: true,
          alreadyAccepted: true,
          workspaceId: invite.workspaceId,
          message: `You're already in ${invite.workspace.name}.`,
        });
      }
    }

    if (invite.status !== "PENDING") {
      return res.status(400).json({ message: `This invite was ${invite.status.toLowerCase()}.` });
    }
    if (new Date() > invite.expiresAt) {
      await prisma.invite.update({ where: { token }, data: { status: "EXPIRED" } });
      return res.status(400).json({ message: "This invite has expired." });
    }

    await prisma.$transaction([
      prisma.workspaceMember.upsert({
        where: {
          workspaceId_userId: { workspaceId: invite.workspaceId, userId: req.user.id },
        },
        create: {
          workspaceId: invite.workspaceId,
          userId: req.user.id,
          role: "MEMBER",
        },
        update: {},
      }),
      prisma.invite.update({ where: { token }, data: { status: "ACCEPTED" } }),
    ]);

    res.status(200).json({
      success: true,
      message: `You have joined ${invite.workspace.name}!`,
      workspaceId: invite.workspaceId,
    });
  } catch (error) {
    console.error("AcceptInvite error:", error);
    res.status(500).json({ message: "Server error accepting invite." });
  }
};

// ─────────────────────────────────────────
// POST /api/invites/:token/decline (protected)
// ─────────────────────────────────────────
export const declineInvite = async (req, res) => {
  try {
    const { token } = req.params;
    const me = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { email: true },
    });
    if (!me) return res.status(401).json({ message: "Not authenticated" });

    const result = await declineInvitesForToken(token, me.email);
    if (!result.ok) return res.status(result.code).json({ message: result.message });

    res.status(200).json({ success: true, workspaceId: result.workspaceId });
  } catch (error) {
    console.error("DeclineInvite error:", error);
    res.status(500).json({ message: "Server error declining invite." });
  }
};

// ─────────────────────────────────────────
// GET /api/invites/mine (protected)
// All PENDING (non-expired) invites addressed to the caller's email.
// ─────────────────────────────────────────
export const getMyInvites = async (req, res) => {
  try {
    const me = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { email: true },
    });
    if (!me) return res.status(401).json({ message: "Not authenticated" });

    const invites = await prisma.invite.findMany({
      where: {
        email: me.email,
        status: "PENDING",
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        token: true,
        email: true,
        createdAt: true,
        expiresAt: true,
        workspace: { select: { id: true, name: true, description: true } },
        sentBy: { select: { id: true, name: true, email: true, avatar: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json({ success: true, invites });
  } catch (error) {
    console.error("GetMyInvites error:", error);
    res.status(500).json({ message: "Server error fetching invites." });
  }
};

// ─────────────────────────────────────────
// GET /api/workspaces/:workspaceId/invites  (admin)
// List PENDING invites for a workspace.
// ─────────────────────────────────────────
export const getInvites = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const invites = await prisma.invite.findMany({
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
    });
    res.status(200).json({ success: true, invites });
  } catch (error) {
    res.status(500).json({ message: "Server error fetching invites." });
  }
};

// ─────────────────────────────────────────
// DELETE /api/workspaces/:workspaceId/invites/:inviteId  (admin)
// ─────────────────────────────────────────
export const cancelInvite = async (req, res) => {
  try {
    const { inviteId } = req.params;
    await prisma.invite.update({
      where: { id: inviteId },
      data: { status: "CANCELLED" },
    });
    res.status(200).json({ success: true, message: "Invite cancelled." });
  } catch (error) {
    res.status(500).json({ message: "Server error cancelling invite." });
  }
};
