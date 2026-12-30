import express from "express";
import { getBuyerDashboard } from "../controllers/buyerController.js";

const router = express.Router();

router.get("/dashboard", getBuyerDashboard);

export default router;