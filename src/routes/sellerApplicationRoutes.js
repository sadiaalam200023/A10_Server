import express from "express";

import {
  getSellerApplication,
  createSellerApplication,
} from "../controllers/sellerApplicationController.js";

const router = express.Router();

router.get("/", getSellerApplication);
router.post("/", createSellerApplication);

export default router;