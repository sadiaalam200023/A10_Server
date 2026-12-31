
import express from "express";
import {
  getMyProfile,
  updateMyProfile,
} from "../controllers/profileController.js";

const router = express.Router();

router.get("/", getMyProfile);
router.patch("/", updateMyProfile);

export default router;
