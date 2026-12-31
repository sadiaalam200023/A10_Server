import express from "express";
import { getBuyerDashboard , getBuyerOrders, getBuyerReviews, createBuyerReview, markOrderAsDelivered } from "../controllers/buyerController.js";

const router = express.Router();

router.get("/dashboard", getBuyerDashboard); router.get("/orders", getBuyerOrders);
router.patch("/orders/:orderId/deliver", markOrderAsDelivered);
router.post("/reviews", createBuyerReview);

router.get("/reviews", getBuyerReviews);
export default router;

