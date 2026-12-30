import express from "express";
import {
  getFeaturedListings,
  getListingById,
  getAllListings,
} from "../controllers/listingController.js";



const router = express.Router();

router.get("/featured", getFeaturedListings);
router.get("/:id", getListingById);



router.get("/", getAllListings);

export default router;
