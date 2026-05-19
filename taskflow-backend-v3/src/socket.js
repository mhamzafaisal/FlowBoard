// src/socket.js
// Real-time servers attached to the shared HTTP server:
//
//  - `/whiteboard` — collaborative drawing rooms (free strokes, shapes, text)
//    with a presenter role, an "owner" (first-joiner, by user id) who keeps
//    permanent admin privileges even after passing the presenter, and per-user
//    draw permissions. Theme is room-level (whiteboard / chalkboard).
//
//  - `/project` — fan-out channel for kanban task events. Controllers call
//    `broadcastTask(projectId, event, payload, excludeSocketId)` after a
//    mutation; other clients viewing the same project receive the event and
//    update their board live. The originating socket is excluded so the
//    sender's optimistic UI isn't clobbered by their own broadcast.
//
// State is in-memory per process — fine for a single-node dev setup. Going
// multi-node would need a Redis adapter (socket.io-redis).

import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import prisma from "./lib/prisma.js";

const MAX_ELEMENTS_PER_ROOM = 1000;
const MAX_POINTS_PER_STROKE = 2000;
const MAX_TEXT_LENGTH = 1000;
const VALID_THEMES = new Set(["whiteboard", "chalkboard"]);
const VALID_STROKE_TOOLS = new Set(["pen", "highlighter", "eraser"]);
const VALID_SHAPES = new Set(["line", "arrow", "rect", "ellipse"]);

// roomId -> {
//   ownerUserId,             // User.id of the first socket to join (persistent)
//   presenterId,             // socketId of the current presenter
//   drawers: Set<socketId>,  // explicitly-granted draw permissions
//   elements[], participants: Map<socketId, participant>,
//   theme: 'whiteboard'|'chalkboard'
// }
const rooms = new Map();

const roomIdFor = (projectId) => `wb:${projectId}`;

function getOrCreateRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      ownerUserId: null,
      presenterId: null,
      drawers: new Set(),
      elements: [],
      participants: new Map(),
      theme: "whiteboard",
    };
    rooms.set(roomId, room);
  }
  return room;
}

function snapshotParticipants(room) {
  return Array.from(room.participants.values());
}

function isOwner(room, socket) {
  return room.ownerUserId !== null && room.ownerUserId === socket.data.userId;
}

// Read-only check for whether a participant (by socketId) corresponds to the
// room owner. Used to forbid revoking the owner's draw permission.
function socketBelongsToOwner(room, socketId) {
  const p = room.participants.get(socketId);
  return p ? p.id === room.ownerUserId : false;
}

function canDraw(room, socketId) {
  if (room.presenterId === socketId) return true;
  if (room.drawers.has(socketId)) return true;
  return socketBelongsToOwner(room, socketId);
}

function canManage(room, socket) {
  // Presenter and owner can grant/revoke/pass-presenter.
  return room.presenterId === socket.id || isOwner(room, socket);
}

function sanitizeElement(raw, authorSocketId) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.id !== "string" || raw.id.length === 0 || raw.id.length > 80) return null;

  if (raw.type === "shape") {
    if (!VALID_SHAPES.has(raw.shape)) return null;
    if (!raw.from || !raw.to) return null;
    if (typeof raw.color !== "string" || raw.color.length > 32) return null;
    const width = Number(raw.width);
    if (!Number.isFinite(width) || width <= 0 || width > 64) return null;
    return {
      id: raw.id,
      by: authorSocketId,
      type: "shape",
      shape: raw.shape,
      color: raw.color,
      width,
      filled: !!raw.filled,
      from: { x: Number(raw.from.x) || 0, y: Number(raw.from.y) || 0 },
      to: { x: Number(raw.to.x) || 0, y: Number(raw.to.y) || 0 },
    };
  }

  if (raw.type === "text") {
    if (typeof raw.text !== "string" || raw.text.length === 0) return null;
    if (typeof raw.color !== "string" || raw.color.length > 32) return null;
    const size = Number(raw.size);
    if (!Number.isFinite(size) || size <= 0 || size > 256) return null;
    if (!raw.position) return null;
    return {
      id: raw.id,
      by: authorSocketId,
      type: "text",
      color: raw.color,
      size,
      position: { x: Number(raw.position.x) || 0, y: Number(raw.position.y) || 0 },
      text: raw.text.slice(0, MAX_TEXT_LENGTH),
    };
  }

  return null;
}

// JWT handshake auth — reused by both namespaces.
function jwtAuth(socket, next) {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("No token"));
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.data.userId = decoded.id;
    next();
  } catch {
    next(new Error("Invalid token"));
  }
}

// Module-level reference so controller code can call broadcastTask without
// passing the namespace around. Initialized inside initSocket.
let projectNS = null;

export function broadcastTask(projectId, event, payload, excludeSocketId) {
  if (!projectNS || !projectId) return;
  let emitter = projectNS.to(`proj:${projectId}`);
  if (excludeSocketId) emitter = emitter.except(excludeSocketId);
  emitter.emit(event, payload);
}

export function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL || "http://localhost:3000",
      credentials: true,
    },
    maxHttpBufferSize: 2 * 1024 * 1024,
  });

  // ────────────────────────────────────────────────────────────────────────
  //   /project — kanban real-time fanout
  // ────────────────────────────────────────────────────────────────────────
  projectNS = io.of("/project");
  projectNS.use(jwtAuth);
  projectNS.on("connection", (socket) => {
    socket.on("join", async ({ projectId }) => {
      try {
        if (typeof projectId !== "string" || !projectId) return;
        const project = await prisma.project.findUnique({
          where: { id: projectId },
          select: { workspaceId: true },
        });
        if (!project) return;
        const membership = await prisma.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId: project.workspaceId,
              userId: socket.data.userId,
            },
          },
          select: { id: true },
        });
        if (!membership) return;
        socket.join(`proj:${projectId}`);
        socket.emit("joined", { projectId, socketId: socket.id });
      } catch (err) {
        console.error("project join error:", err);
      }
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  //   /whiteboard — collaborative drawing
  // ────────────────────────────────────────────────────────────────────────
  const ns = io.of("/whiteboard");
  ns.use(jwtAuth);

  ns.on("connection", (socket) => {
    socket.on("join", async ({ projectId }) => {
      try {
        if (!projectId) return socket.emit("wb:error", "Missing projectId");

        const project = await prisma.project.findUnique({
          where: { id: projectId },
          select: { id: true, workspaceId: true, name: true },
        });
        if (!project) return socket.emit("wb:error", "Project not found");

        const membership = await prisma.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId: project.workspaceId, userId: socket.data.userId } },
          select: { id: true },
        });
        if (!membership) return socket.emit("wb:error", "Not a member of this workspace");

        const user = await prisma.user.findUnique({
          where: { id: socket.data.userId },
          select: { id: true, name: true, email: true, avatar: true },
        });
        if (!user) return socket.emit("wb:error", "User not found");

        const roomId = roomIdFor(projectId);
        socket.join(roomId);
        socket.data.roomId = roomId;

        const room = getOrCreateRoom(roomId);
        const participant = {
          socketId: socket.id,
          id: user.id,
          name: user.name,
          email: user.email,
          avatar: user.avatar,
        };
        room.participants.set(socket.id, participant);

        // First socket in the room becomes both presenter AND permanent owner.
        // Subsequent reconnects of the owning user (e.g. a refresh) regain
        // owner privileges automatically (owner is tracked by userId).
        if (!room.ownerUserId) room.ownerUserId = user.id;
        if (!room.presenterId) room.presenterId = socket.id;

        socket.emit("wb:state", {
          me: socket.id,
          projectName: project.name,
          presenterId: room.presenterId,
          ownerUserId: room.ownerUserId,
          drawers: Array.from(room.drawers),
          theme: room.theme,
          elements: room.elements,
          participants: snapshotParticipants(room),
        });
        socket.to(roomId).emit("wb:peer-joined", participant);
      } catch (err) {
        console.error("wb join error:", err);
        socket.emit("wb:error", "Server error joining whiteboard");
      }
    });

    // ─── Free strokes (incremental) ────────────────────────────────────────
    socket.on("wb:stroke-start", ({ id, point, color, width, tool }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room || !canDraw(room, socket.id)) return;
      if (typeof id !== "string" || !point) return;

      const safeTool = VALID_STROKE_TOOLS.has(tool) ? tool : "pen";
      const w = Number(width);
      const element = {
        id,
        by: socket.id,
        type: "stroke",
        tool: safeTool,
        color: typeof color === "string" ? color.slice(0, 32) : "#1f2937",
        width: Number.isFinite(w) && w > 0 && w <= 64 ? w : 4,
        points: [{ x: Number(point.x) || 0, y: Number(point.y) || 0 }],
      };
      room.elements.push(element);
      if (room.elements.length > MAX_ELEMENTS_PER_ROOM) room.elements.shift();
      socket.to(socket.data.roomId).emit("wb:stroke-start", element);
    });

    socket.on("wb:stroke-point", ({ id, point }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room || !canDraw(room, socket.id)) return;
      const stroke = room.elements.find(
        (e) => e.id === id && e.by === socket.id && e.type === "stroke",
      );
      if (!stroke) return;
      if (stroke.points.length >= MAX_POINTS_PER_STROKE) return;
      stroke.points.push({ x: Number(point.x) || 0, y: Number(point.y) || 0 });
      socket.to(socket.data.roomId).emit("wb:stroke-point", { id, point: stroke.points[stroke.points.length - 1] });
    });

    socket.on("wb:stroke-end", ({ id }) => {
      socket.to(socket.data.roomId).emit("wb:stroke-end", { id });
    });

    // ─── One-shot elements (shapes / text) ─────────────────────────────────
    socket.on("wb:element-add", (raw) => {
      const room = rooms.get(socket.data.roomId);
      if (!room || !canDraw(room, socket.id)) return;
      const element = sanitizeElement(raw, socket.id);
      if (!element) return;
      room.elements.push(element);
      if (room.elements.length > MAX_ELEMENTS_PER_ROOM) room.elements.shift();
      socket.to(socket.data.roomId).emit("wb:element-add", element);
    });

    socket.on("wb:cursor", ({ x, y }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room || !canDraw(room, socket.id)) return;
      socket.to(socket.data.roomId).emit("wb:cursor", { socketId: socket.id, x, y });
    });

    // ─── Presenter actions ─────────────────────────────────────────────────
    socket.on("wb:clear", () => {
      const room = rooms.get(socket.data.roomId);
      if (!room) return;
      // Presenter or owner can clear.
      if (!canManage(room, socket)) return;
      room.elements = [];
      ns.to(socket.data.roomId).emit("wb:clear");
    });

    socket.on("wb:theme", ({ theme }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room) return;
      if (!canManage(room, socket)) return;
      if (!VALID_THEMES.has(theme)) return;
      if (room.theme === theme) return;
      room.theme = theme;
      ns.to(socket.data.roomId).emit("wb:theme", { theme });
    });

    socket.on("wb:undo-mine", () => {
      const room = rooms.get(socket.data.roomId);
      if (!room) return;
      for (let i = room.elements.length - 1; i >= 0; i--) {
        if (room.elements[i].by === socket.id) {
          const [removed] = room.elements.splice(i, 1);
          ns.to(socket.data.roomId).emit("wb:element-remove", { id: removed.id });
          return;
        }
      }
    });

    socket.on("wb:presenter-pass", ({ to }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room) return;
      if (!canManage(room, socket)) return;
      if (!room.participants.has(to)) return;
      room.presenterId = to;
      // Reset explicit draw grants — the new presenter decides who can draw.
      // (Owner remains implicitly allowed regardless.)
      room.drawers.clear();
      ns.to(socket.data.roomId).emit("wb:presenter", to);
      ns.to(socket.data.roomId).emit("wb:drawers", []);
    });

    // ─── Drawing permissions ───────────────────────────────────────────────
    socket.on("wb:grant-draw", ({ to }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room) return;
      if (!canManage(room, socket)) return;
      if (!room.participants.has(to) || to === room.presenterId) return;
      // No need to grant the owner — they're always allowed.
      if (socketBelongsToOwner(room, to)) return;
      if (!room.drawers.has(to)) {
        room.drawers.add(to);
        ns.to(socket.data.roomId).emit("wb:drawers", Array.from(room.drawers));
      }
    });

    socket.on("wb:revoke-draw", ({ from }) => {
      const room = rooms.get(socket.data.roomId);
      if (!room) return;
      if (!canManage(room, socket)) return;
      // The owner's draw permission is implicit and can never be revoked.
      if (socketBelongsToOwner(room, from)) return;
      if (room.drawers.delete(from)) {
        ns.to(socket.data.roomId).emit("wb:drawers", Array.from(room.drawers));
      }
    });

    socket.on("wb:request-draw", () => {
      const room = rooms.get(socket.data.roomId);
      if (!room || !room.presenterId) return;
      if (canDraw(room, socket.id)) return;
      const requester = room.participants.get(socket.id);
      if (!requester) return;
      // Notify the presenter AND any owner sockets (they can both grant).
      const targets = new Set([room.presenterId]);
      if (room.ownerUserId) {
        for (const [sid, p] of room.participants) {
          if (p.id === room.ownerUserId) targets.add(sid);
        }
      }
      for (const sid of targets) {
        ns.to(sid).emit("wb:draw-request", { from: socket.id, name: requester.name });
      }
    });

    // ─── Cleanup ───────────────────────────────────────────────────────────
    socket.on("disconnect", () => {
      const roomId = socket.data.roomId;
      if (!roomId) return;
      const room = rooms.get(roomId);
      if (!room) return;

      room.participants.delete(socket.id);
      const wasDrawer = room.drawers.delete(socket.id);

      if (room.presenterId === socket.id) {
        const next = room.participants.keys().next().value || null;
        room.presenterId = next;
        room.drawers.clear();
        if (next) {
          ns.to(roomId).emit("wb:presenter", next);
          ns.to(roomId).emit("wb:drawers", []);
        }
      } else if (wasDrawer) {
        ns.to(roomId).emit("wb:drawers", Array.from(room.drawers));
      }

      ns.to(roomId).emit("wb:peer-left", { socketId: socket.id });

      // Last participant out destroys the room; next joiner becomes owner.
      if (room.participants.size === 0) rooms.delete(roomId);
    });
  });

  return io;
}
