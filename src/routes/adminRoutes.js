import express from "express";

import {
  getAdminDashboard,
  getAllUsers,
  getAdminUserDetails,
getAdminSellers,
getAdminSellerDetails,
reviewSellerApplication} from "../controllers/adminController.js";

const router = express.Router();

router.get("/dashboard", getAdminDashboard);

// User management
router.get("/users", getAllUsers);
router.get("/users/:userId", getAdminUserDetails);

// Seller management
router.get("/sellers", getAdminSellers);
router.get("/sellers/:applicationId", getAdminSellerDetails);
router.patch(
  "/sellers/:applicationId/review",
  reviewSellerApplication
);
export default router;

