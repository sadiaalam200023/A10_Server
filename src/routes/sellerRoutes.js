import express from "express";
import { getSellerDashboard, getSellerStatus ,deleteSellerListing,  createSellerListing,getSellerListings,getSellerListingDetails,
updateSellerListing, getSellerSales,
markOrderAsShipped,} from "../controllers/sellerController.js";
//import { getSellerDashboard, getSellerStatus } from "../controllers/sellerController.js";
const router = express.Router();

router.get("/dashboard", getSellerDashboard);
router.get("/status", getSellerStatus);
router.get("/listings", getSellerListings);
router.delete("/listings/:listingId", deleteSellerListing); router.post("/listings", createSellerListing);
router.get("/listings/:listingId", getSellerListingDetails);
router.put("/listings/:listingId", updateSellerListing);
router.get("/sales", getSellerSales);
router.patch("/sales/:orderId/ship", markOrderAsShipped);
export default router;



