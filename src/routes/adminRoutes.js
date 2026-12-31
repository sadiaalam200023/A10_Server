import express from "express";

import {
  getAdminDashboard,
  getAllUsers,
  getAdminUserDetails,
getAdminSellers,
getAdminSellerDetails,
reviewSellerApplication,
getAdminOrders, getAdminTransactions,
getAdminListings,
updateListingStatus,
toggleFeaturedListing,} from "../controllers/adminController.js";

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
router.get("/listings", getAdminListings);
router.patch("/listings/:listingId/status", updateListingStatus);
router.patch("/listings/:listingId/feature", toggleFeaturedListing);
router.get("/transactions", getAdminTransactions);
router.get("/orders", getAdminOrders);
export default router;

