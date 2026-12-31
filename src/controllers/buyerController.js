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


export const getBuyerOrders = async (req, res) => {
  try {
    // Verify logged-in buyer
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Please log in first.",
      });
    }

    if (session.user.role !== "buyer") {
      return res.status(403).json({
        success: false,
        message: "Only buyers can view their orders.",
      });
    }

    const db = getDB();
    const buyerId = new ObjectId(session.user.id);

    // Fetch only this buyer's orders
    const orders = await db.collection("orders").aggregate([
      {
        $match: { buyerId },
      },
      {
        $sort: { createdAt: -1 },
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
          currency: 1,
          status: 1,
          paymentStatus: 1,
          createdAt: 1,
          listingTitle: "$listing.title",
        },
      },
    ]).toArray();

    return res.status(200).json({
      success: true,
      data: orders,
    });
  } catch (error) {
    console.error("Buyer orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load orders.",
    });
  }
};


export const markOrderAsDelivered = async (req, res) => {
  try {
    // Verify buyer session
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Please log in first.",
      });
    }

    if (session.user.role !== "buyer") {
      return res.status(403).json({
        success: false,
        message: "Only buyers can confirm delivery.",
      });
    }

    const db = getDB();
    const buyerId = new ObjectId(session.user.id);
    const orderId = req.params.orderId;

    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    // Update only if the order belongs to this buyer
    // and its current status is shipped
    const result = await db.collection("orders").updateOne(
      {
        _id: new ObjectId(orderId),
        buyerId,
        status: "shipped",
        paymentStatus: "paid",
      },
      {
        $set: {
          status: "delivered",
          deliveredAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(400).json({
        success: false,
        message: "Order not found or it has not been shipped yet.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order marked as delivered successfully.",
    });
  } catch (error) {
    console.error("Mark delivered error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update order status.",
    });
  }
};

export const createBuyerReview = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Please log in first.",
      });
    }

    if (session.user.role !== "buyer") {
      return res.status(403).json({
        success: false,
        message: "Only buyers can leave reviews.",
      });
    }

    const { orderId, rating, comment } = req.body;

    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const numericRating = Number(rating);

    if (
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be between 1 and 5.",
      });
    }

    if (!comment || !comment.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please write a review comment.",
      });
    }

    const db = getDB();
    const buyerId = new ObjectId(session.user.id);
    const orderObjectId = new ObjectId(orderId);

    // Find this buyer's delivered order
    const order = await db.collection("orders").findOne({
      _id: orderObjectId,
      buyerId,
      status: "delivered",
      paymentStatus: "paid",
    });

    if (!order) {
      return res.status(400).json({
        success: false,
        message: "You can only review orders you have received.",
      });
    }

    // Prevent duplicate reviews
    const existingReview = await db.collection("reviews").findOne({
      orderId: orderObjectId,
    });

    if (existingReview) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this order.",
      });
    }

    // Get the seller from the actual listing, not the request body
    const listing = await db.collection("listings").findOne({
      _id: order.listingId,
    });

    if (!listing) {
      return res.status(404).json({
        success: false,
        message: "Listing not found.",
      });
    }

    const review = {
      orderId: orderObjectId,
      reviewerId: buyerId,
      sellerId: listing.sellerId,
      listingId: order.listingId,
      rating: numericRating,
      comment: comment.trim(),
      createdAt: new Date(),
    };

    const result = await db.collection("reviews").insertOne(review);

    return res.status(201).json({
      success: true,
      message: "Review submitted successfully.",
      data: {
        _id: result.insertedId,
        ...review,
      },
    });
  } catch (error) {
    console.error("Create review error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit review.",
    });
  }
};


// Get all reviews submitted by the logged-in buyer
export const getBuyerReviews = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Please log in first.",
      });
    }

    if (session.user.role !== "buyer") {
      return res.status(403).json({
        success: false,
        message: "Only buyers can view their reviews.",
      });
    }

    const db = getDB();
    const buyerId = new ObjectId(session.user.id);

    const reviews = await db.collection("reviews").aggregate([
      {
        $match: {
          reviewerId: buyerId,
        },
      },
      {
        $sort: {
          createdAt: -1,
        },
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
          orderId: 1,
          listingId: 1,
          rating: 1,
          comment: 1,
          createdAt: 1,
          listingTitle: "$listing.title",
        },
      },
    ]).toArray();

    return res.status(200).json({
      success: true,
      data: reviews,
    });
  } catch (error) {
    console.error("Get buyer reviews error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load reviews.",
    });
  }
};
