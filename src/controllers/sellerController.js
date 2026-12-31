
import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { getDB } from "../config/db.js";

export const getSellerDashboard = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        message: "Please log in first.",
      });
    }

    // Pending or rejected applicants should see their application status.
    if (session.user.sellerStatus !== "approved") {
      return res.status(403).json({
        sellerStatus: session.user.sellerStatus,
        message: "Your seller application is not approved yet.",
      });
    }

    if (session.user.role !== "seller") {
      return res.status(403).json({
        message: "Seller access required.",
      });
    }

    const db = getDB();
    const sellerId = new ObjectId(session.user.id);

    const listings = db.collection("listings");
    const orders = db.collection("orders");

    const [
      totalListings,
      activeListings,
      pendingListings,
      soldListings,
      totalOrders,
      revenueResult,
      pendingShipments,
      recentOrders,
    ] = await Promise.all([
      listings.countDocuments({ sellerId }),
      listings.countDocuments({ sellerId, status: "active" }),
      listings.countDocuments({ sellerId, status: "pending" }),
      listings.countDocuments({ sellerId, status: "sold" }),

      orders.countDocuments({ sellerId }),

      orders.aggregate([
        {
          $match: {
            sellerId,
            paymentStatus: "paid",
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: "$amount" },
          },
        },
      ]).toArray(),

      orders.countDocuments({
        sellerId,
        paymentStatus: "paid",
        status: "confirmed",
      }),

      orders.aggregate([
        { $match: { sellerId } },
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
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
          $lookup: {
            from: "user",
            localField: "buyerId",
            foreignField: "_id",
            as: "buyer",
          },
        },
        {
          $unwind: {
            path: "$buyer",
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
            buyerName: "$buyer.name",
            buyerEmail: "$buyer.email",
          },
        },
      ]).toArray(),
    ]);

    return res.status(200).json({
      success: true,
      stats: {
        totalListings,
        activeListings,
        pendingListings,
        soldListings,
        totalOrders,
        totalRevenue: revenueResult[0]?.total || 0,
        pendingShipments,
      },
      recentOrders,
    });
  } catch (error) {
    console.error("Seller dashboard error:", error);

    return res.status(500).json({
      message: "Failed to load seller dashboard.",
    });
  }
};
export const getSellerStatus = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    return res.status(200).json({
      sellerStatus: session.user.sellerStatus || "not_applied",
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to check seller status." });
  }
};

export const getSellerListings = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    const db = getDB();
    const sellerId = new ObjectId(session.user.id);

    const listings = await db
      .collection("listings")
      .find({ sellerId })
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      listings,
    });
  } catch (error) {
    console.error("Get seller listings error:", error);

    return res.status(500).json({
      message: "Failed to load your listings.",
    });
  }
};

export const deleteSellerListing = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    if (!ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ message: "Invalid listing ID." });
    }

    const db = getDB();
    const sellerId = new ObjectId(session.user.id);
    const listingId = new ObjectId(req.params.listingId);

    const listing = await db.collection("listings").findOne({
      _id: listingId,
      sellerId,
    });

    if (!listing) {
      return res.status(404).json({ message: "Listing not found." });
    }

    // Keep listings that have orders so historical records remain intact.
    const hasOrders = await db.collection("orders").findOne({
      listingId,
    });

    if (hasOrders) {
      return res.status(400).json({
        message:
          "This listing has order history and cannot be permanently deleted.",
      });
    }

    await db.collection("listings").deleteOne({
      _id: listingId,
      sellerId,
    });

    return res.status(200).json({
      success: true,
      message: "Listing deleted successfully.",
    });
  } catch (error) {
    console.error("Delete seller listing error:", error);

    return res.status(500).json({
      message: "Failed to delete listing.",
    });
  }
};

export const createSellerListing = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    const {
      title,
      description,
      category,
      condition,
      price,
      location,
      images,
    } = req.body;

    if (
      !title ||
      !description ||
      !category ||
      !condition ||
      !price ||
      !location ||
      !Array.isArray(images) ||
      images.length === 0
    ) {
      return res.status(400).json({
        message: "Please provide all required listing details and at least one image.",
      });
    }

    if (Number(price) <= 0 || !Number.isFinite(Number(price))) {
      return res.status(400).json({
        message: "Please enter a valid price.",
      });
    }

    const db = getDB();

    const newListing = {
      sellerId: new ObjectId(session.user.id),
      title: title.trim(),
      description: description.trim(),
      category,
      condition,
      price: Number(price),
      location: location.trim(),
      images,
      status: "pending",
      views: 0,
      isFeatured: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("listings").insertOne(newListing);

    return res.status(201).json({
      success: true,
      message: "Listing submitted successfully. Waiting for admin approval.",
      listingId: result.insertedId,
    });
  } catch (error) {
    console.error("Create seller listing error:", error);

    return res.status(500).json({
      message: "Failed to create listing.",
    });
  }
};

export const getSellerListingDetails = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    if (!ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ message: "Invalid listing ID." });
    }

    const db = getDB();

    const listing = await db.collection("listings").findOne({
      _id: new ObjectId(req.params.listingId),
      sellerId: new ObjectId(session.user.id),
    });

    if (!listing) {
      return res.status(404).json({ message: "Listing not found." });
    }

    return res.status(200).json({
      success: true,
      listing,
    });
  } catch (error) {
    console.error("Get seller listing details error:", error);
    return res.status(500).json({
      message: "Failed to load listing details.",
    });
  }
};


export const updateSellerListing = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    if (!ObjectId.isValid(req.params.listingId)) {
      return res.status(400).json({ message: "Invalid listing ID." });
    }

    const {
      title,
      description,
      category,
      condition,
      price,
      location,
      images,
    } = req.body;

    if (
      !title?.trim() ||
      !description?.trim() ||
      !category ||
      !condition ||
      !location?.trim() ||
      !Array.isArray(images) ||
      images.length === 0 ||
      !Number.isFinite(Number(price)) ||
      Number(price) <= 0
    ) {
      return res.status(400).json({
        message: "Please provide all required listing details.",
      });
    }

    const db = getDB();

    const listingId = new ObjectId(req.params.listingId);
    const sellerId = new ObjectId(session.user.id);

    const listing = await db.collection("listings").findOne({
      _id: listingId,
      sellerId,
    });

    if (!listing) {
      return res.status(404).json({ message: "Listing not found." });
    }

    const hasActiveOrders = await db.collection("orders").findOne({
      listingId,
      status: { $in: ["confirmed", "shipped"] },
    });

    if (hasActiveOrders) {
      return res.status(400).json({
        message: "This listing has an active order and cannot be edited.",
      });
    }

    await db.collection("listings").updateOne(
      { _id: listingId, sellerId },
      {
        $set: {
          title: title.trim(),
          description: description.trim(),
          category,
          condition,
          price: Number(price),
          location: location.trim(),
          images,
          status: "pending",
          isFeatured: false,
          updatedAt: new Date(),
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "Listing updated and submitted for admin approval.",
    });
  } catch (error) {
    console.error("Update seller listing error:", error);
    return res.status(500).json({
      message: "Failed to update listing.",
    });
  }
};

export const getSellerSales = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    const db = getDB();
    const sellerId = new ObjectId(session.user.id);

    const sales = await db.collection("orders").aggregate([
      {
        $match: { sellerId },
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
        $lookup: {
          from: "user",
          localField: "buyerId",
          foreignField: "_id",
          as: "buyer",
        },
      },
      {
        $unwind: {
          path: "$buyer",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $project: {
          _id: 1,
          amount: 1,
          currency: 1,
          paymentStatus: 1,
          status: 1,
          createdAt: 1,
          shippedAt: 1,
          deliveredAt: 1,
          listingTitle: "$listing.title",
          buyerName: "$buyer.name",
          buyerEmail: "$buyer.email",
        },
      },
      {
        $sort: { createdAt: -1 },
      },
    ]).toArray();

    return res.status(200).json({
      success: true,
      sales,
    });
  } catch (error) {
    console.error("Get seller sales error:", error);

    return res.status(500).json({
      message: "Failed to load seller sales.",
    });
  }
};

export const markOrderAsShipped = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    if (
      session.user.role !== "seller" ||
      session.user.sellerStatus !== "approved"
    ) {
      return res.status(403).json({
        message: "Approved seller access required.",
      });
    }

    if (!ObjectId.isValid(req.params.orderId)) {
      return res.status(400).json({ message: "Invalid order ID." });
    }

    const db = getDB();

    const result = await db.collection("orders").updateOne(
      {
        _id: new ObjectId(req.params.orderId),
        sellerId: new ObjectId(session.user.id),
        status: "confirmed",
        paymentStatus: "paid",
      },
      {
        $set: {
          status: "shipped",
          shippedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(400).json({
        message: "Order not found or not eligible for shipping.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order marked as shipped.",
    });
  } catch (error) {
    console.error("Mark order as shipped error:", error);

    return res.status(500).json({
      message: "Failed to update order status.",
    });
  }
};
