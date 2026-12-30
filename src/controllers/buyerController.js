import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { getDB } from "../config/db.js";

export const getBuyerDashboard = async (req, res) => {
  try {
    // 1. Get the logged-in user's session.
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    // 2. Make sure the user is logged in.
    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Please log in first.",
      });
    }

    // 3. Make sure the user is a buyer.
    if (session.user.role !== "buyer") {
      return res.status(403).json({
        success: false,
        message: "Only buyers can access this dashboard.",
      });
    }

    const db = getDB();
    const buyerId = new ObjectId(session.user.id);

    // 4. Count the buyer's orders.
    const totalOrders = await db.collection("orders").countDocuments({
      buyerId,
    });

    // 5. Calculate the amount spent on paid orders.
    const spendingResult = await db.collection("orders").aggregate([
      {
        $match: {
          buyerId,
          paymentStatus: "paid",
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$amount" },
        },
      },
    ]).toArray();

    const totalSpent = spendingResult[0]?.total || 0;

    // 6. Count the buyer's wishlist items.
    const wishlistCount = await db.collection("wishlist").countDocuments({
      userId: buyerId,
    });

    // 7. Get the buyer's recent orders.
    const recentOrders = await db.collection("orders").aggregate([
      {
        $match: { buyerId },
      },
      {
        $sort: { createdAt: -1 },
      },
      {
        $limit: 5,
      },
      {
        $lookup: {
          from: "listings",
          localField: "listingId",
          foreignField: "_id",
          as: "listing",
        },
      },
      {
        $unwind: {
          path: "$listing",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $project: {
          amount: 1,
          status: 1,
          paymentStatus: 1,
          createdAt: 1,
          listingTitle: "$listing.title",
          listingImage: { $arrayElemAt: ["$listing.images", 0] },
        },
      },
    ]).toArray();

    // 8. Get the buyer's recent reviews.
    const recentReviews = await db.collection("reviews").aggregate([
      {
        $match: { reviewerId: buyerId },
      },
      {
        $sort: { createdAt: -1 },
      },
      {
        $limit: 5,
      },
      {
        $lookup: {
          from: "listings",
          localField: "listingId",
          foreignField: "_id",
          as: "listing",
        },
      },
      {
        $unwind: {
          path: "$listing",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $project: {
          rating: 1,
          comment: 1,
          createdAt: 1,
          listingTitle: "$listing.title",
        },
      },
    ]).toArray();

    // 9. Send dashboard data to the frontend.
    res.status(200).json({
      success: true,
      data: {
        totalOrders,
        totalSpent,
        wishlistCount,
        recentOrders,
        recentReviews,
      },
    });
  } catch (error) {
    console.error("Buyer dashboard error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to load buyer dashboard.",
    });
  }
};