// src/routes/invite.routes.js
import { Router } from "express";
import { protect } from "../middleware/auth.js";
import {
  acceptInvite,
  declineInvite,
  getMyInvites,
} from "../controllers/invite.controller.js";

const router = Router();

// All routes require a logged-in user.
router.use(protect);

// IMPORTANT: register `/mine` before any `/:token/...` route so the latter
// doesn't accidentally match. (Distinct verbs would also work, but this is
// more defensive against future additions.)
router.get("/mine", getMyInvites);
router.post("/:token/accept", acceptInvite);
router.post("/:token/decline", declineInvite);

export default router;
