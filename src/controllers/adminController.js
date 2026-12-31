import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { getDB } from "../config/db.js";
import { ObjectId } from "mongodb";

export const getAdminDashboard = async (req, res) => {
  try {
    // Verify admin session
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Please log in first.",
      });
    }

    if (session.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin access required.",
      });
    }

    const db = getDB();

    const usersCollection = db.collection("user");
    const sellersCollection = db.collection("sellerApplications");
    const listingsCollection = db.collection("listings");
    const ordersCollection = db.collection("orders");

    // Get the start of the month, five months ago
    const startDate = new Date();
    startDate.setDate(1);
    startDate.setHours(0, 0, 0, 0);
    startDate.setMonth(startDate.getMonth() - 5);

    // Run dashboard statistics in parallel
    const [
      totalUsers,
      approvedSellers,
      pendingApplications,
      listingStats,
      totalOrders,
      revenueResult,
      monthlyListings,
      monthlyOrders,
    ] = await Promise.all([
      // Total registered users, including admins
      usersCollection.countDocuments(),

      // Approved sellers
      usersCollection.countDocuments({
        role: "seller",
        sellerStatus: "approved",
      }),

      // Pending seller applications
      sellersCollection.countDocuments({
        status: "pending",
      }),

      // Listings grouped by status
      listingsCollection.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]).toArray(),

      // Total orders
      ordersCollection.countDocuments(),

      // Total revenue from paid orders
      ordersCollection.aggregate([
        {
          $match: {
            paymentStatus: "paid",
          },
        },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: "$amount" },
          },
        },
      ]).toArray(),

      // Monthly listing trends
      listingsCollection.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: "$createdAt",
              },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]).toArray(),

      // Monthly order trends
      ordersCollection.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: "$createdAt",
              },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]).toArray(),
    ]);

    // Convert listing aggregation into a simple object
    const listingCounts = {
      active: 0,
      pending: 0,
      sold: 0,
    };

    listingStats.forEach((item) => {
      if (Object.prototype.hasOwnProperty.call(listingCounts, item._id)) {
        listingCounts[item._id] = item.count;
      }
    });

    // Prepare six months, including months with zero activity
    const monthlyTrends = [];

    for (let i = 0; i < 6; i++) {
      const date = new Date(startDate);
      date.setMonth(startDate.getMonth() + i);

      const monthKey = `${date.getFullYear()}-${String(
        date.getMonth() + 1
      ).padStart(2, "0")}`;

      const listingData = monthlyListings.find(
        (item) => item._id === monthKey
      );

      const orderData = monthlyOrders.find(
        (item) => item._id === monthKey
      );

      monthlyTrends.push({
        month: monthKey,
        listings: listingData?.count || 0,
        orders: orderData?.count || 0,
      });
    }

    const totalRevenue = revenueResult[0]?.totalRevenue || 0;

    return res.status(200).json({
      success: true,
      statistics: {
        totalUsers,
        totalSellers: approvedSellers + pendingApplications,
        approvedSellers,
        pendingSellers: pendingApplications,
        totalListings:
          listingCounts.active +
          listingCounts.pending +
          listingCounts.sold,
        listings: listingCounts,
        totalOrders,
        totalRevenue,
      },
      monthlyTrends,
    });
  } catch (error) {
    console.error("Admin dashboard error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load admin dashboard.",
    });
  }
};

// Check whether the logged-in user is an admin
const verifyAdmin = async (req) => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });

  if (!session) {
    return { error: "Please log in first.", status: 401 };
  }

  if (session.user.role !== "admin") {
    return { error: "Admin access required.", status: 403 };
  }

  return { session };
};


// 1. Get all registered users and search by name or email
export const getAllUsers = async (req, res) => {
  try {
    const admin = await verifyAdmin(req);

    if (admin.error) {
      return res.status(admin.status).json({
        success: false,
        message: admin.error,
      });
    }

    const db = getDB();
    const search = req.query.search?.trim();

    const filter = {};

    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$or = [
        { name: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    const users = await db
      .collection("user")
      .find(filter, {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          accountType: 1,
          sellerStatus: 1,
          createdAt: 1,
          emailVerified: 1,
        },
      })
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Get all users error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load users.",
    });
  }
};


// 2. Get one user's details and related orders
export const getAdminUserDetails = async (req, res) => {
  try {
    const admin = await verifyAdmin(req);

    if (admin.error) {
      return res.status(admin.status).json({
        success: false,
        message: admin.error,
      });
    }

    const { userId } = req.params;

    if (!ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    const db = getDB();
    const userObjectId = new ObjectId(userId);

    const user = await db.collection("user").findOne(
      { _id: userObjectId },
      {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          accountType: 1,
          sellerStatus: 1,
          createdAt: 1,
          emailVerified: 1,
        },
      }
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    // Find orders where this user is the buyer or seller
    const orders = await db
      .collection("orders")
      .aggregate([
        {
          $match: {
            $or: [
              { buyerId: userObjectId },
              { sellerId: userObjectId },
            ],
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
          $sort: { createdAt: -1 },
        },
        {
          $project: {
            _id: 1,
            buyerId: 1,
            sellerId: 1,
            listingId: 1,
            listingTitle: "$listing.title",
            amount: 1,
            currency: 1,
            status: 1,
            paymentStatus: 1,
            createdAt: 1,
          },
        },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      user,
      orders,
    });
  } catch (error) {
    console.error("Get user details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load user details.",
    });
  }
};

// Get seller applications with optional status filter
export const getAdminSellers = async (req, res) => {
  try {
    const admin = await verifyAdmin(req);

    if (admin.error) {
      return res.status(admin.status).json({
        success: false,
        message: admin.error,
      });
    }

    const db = getDB();
    const { status } = req.query;

    const filter = {};

    if (
      status &&
      ["pending", "approved", "rejected"].includes(status)
    ) {
      filter.status = status;
    }

    const applications = await db
      .collection("sellerApplications")
      .aggregate([
        { $match: filter },
        {
          $lookup: {
            from: "user",
            localField: "userId",
            foreignField: "_id",
            as: "user",
          },
        },
        { $unwind: "$user" },
        { $sort: { createdAt: -1 } },
        {
          $project: {
            businessName: 1,
            businessDescription: 1,
            status: 1,
            createdAt: 1,
            reviewedAt: 1,
            userId: 1,
            "user.name": 1,
            "user.email": 1,
            "user.role": 1,
            "user.sellerStatus": 1,
          },
        },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      applications,
    });
  } catch (error) {
    console.error("Get admin sellers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load seller applications.",
    });
  }
};


// Get one seller application, seller details, listings and sales
export const getAdminSellerDetails = async (req, res) => {
  try {
    const admin = await verifyAdmin(req);

    if (admin.error) {
      return res.status(admin.status).json({
        success: false,
        message: admin.error,
      });
    }

    const { applicationId } = req.params;

    if (!ObjectId.isValid(applicationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid application ID.",
      });
    }

    const db = getDB();

    const application = await db
      .collection("sellerApplications")
      .findOne({ _id: new ObjectId(applicationId) });

    if (!application) {
      return res.status(404).json({
        success: false,
        message: "Seller application not found.",
      });
    }

    const seller = await db.collection("user").findOne(
      { _id: application.userId },
      {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          sellerStatus: 1,
          createdAt: 1,
        },
      }
    );

    if (!seller) {
      return res.status(404).json({
        success: false,
        message: "Applicant account not found.",
      });
    }

    const listings = await db
      .collection("listings")
      .find({ sellerId: application.userId })
      .sort({ createdAt: -1 })
      .toArray();

    const sales = await db
      .collection("orders")
      .find({ sellerId: application.userId })
      .sort({ createdAt: -1 })
      .toArray();

    const paidSales = sales
      .filter((order) => order.paymentStatus === "paid")
      .reduce((total, order) => total + (Number(order.amount) || 0), 0);

    return res.status(200).json({
      success: true,
      application,
      seller,
      listings,
      sales,
      totalSales: sales.length,
      paidRevenue: paidSales,
    });
  } catch (error) {
    console.error("Get admin seller details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load seller details.",
    });
  }
};


// Approve or reject a seller application
export const reviewSellerApplication = async (req, res) => {
  try {
    const admin = await verifyAdmin(req);

    if (admin.error) {
      return res.status(admin.status).json({
        success: false,
        message: admin.error,
      });
    }

    const { applicationId } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(applicationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid application ID.",
      });
    }

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected.",
      });
    }

    const db = getDB();
    const applicationObjectId = new ObjectId(applicationId);

    const application = await db
      .collection("sellerApplications")
      .findOne({
        _id: applicationObjectId,
        status: "pending",
      });

    if (!application) {
      return res.status(404).json({
        success: false,
        message: "Pending application not found. It may already be reviewed.",
      });
    }

    const userUpdate = await db.collection("user").updateOne(
      { _id: application.userId },
      {
        $set: {
          role: status === "approved" ? "seller" : "buyer",
          accountType: status === "approved" ? "seller" : "buyer",
          sellerStatus: status,
        },
      }
    );

    if (userUpdate.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Applicant account not found.",
      });
    }

    await db.collection("sellerApplications").updateOne(
      {
        _id: applicationObjectId,
        status: "pending",
      },
      {
        $set: {
          status,
          reviewedBy: new ObjectId(admin.session.user.id),
          reviewedAt: new Date(),
        },
      }
    );

    return res.status(200).json({
      success: true,
      message:
        status === "approved"
          ? "Seller application approved successfully."
          : "Seller application rejected.",
    });
  } catch (error) {
    console.error("Review seller application error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review seller application.",
    });
  }
};


export const getAdminListings = async (req, res) => {
  try {
    const authResult = await verifyAdmin(req);

    if (authResult.error) {
      return res.status(authResult.status).json({
        message: authResult.error,
      });
    }

    const db = getDB();
    const { status } = req.query;

    const filter = {};

    if (["pending", "active", "rejected", "sold"].includes(status)) {
      filter.status = status;
    }

    const listings = await db.collection("listings")
      .aggregate([
        { $match: filter },
        {
          $lookup: {
            from: "user",
            localField: "sellerId",
            foreignField: "_id",
            as: "seller",
          },
        },
        {
          $unwind: {
            path: "$seller",
            preserveNullAndEmptyArrays: true,
          },
        },
        { $sort: { createdAt: -1 } },
        {
          $project: {
            title: 1,
            description: 1,
            price: 1,
            condition: 1,
            category: 1,
            images: 1,
            status: 1,
            isFeatured: 1,
            createdAt: 1,
            sellerId: 1,
            sellerName: "$seller.name",
            sellerEmail: "$seller.email",
          },
        },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      listings,
    });
  } catch (error) {
    console.error("Get admin listings error:", error);
    return res.status(500).json({
      message: "Failed to fetch listings.",
    });
  }
};

export const updateListingStatus = async (req, res) => {
  try {
    const authResult = await verifyAdmin(req);

    if (authResult.error) {
      return res.status(authResult.status).json({
        message: authResult.error,
      });
    }

    const { listingId } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(listingId)) {
      return res.status(400).json({
        message: "Invalid listing ID.",
      });
    }

    if (!["active", "rejected"].includes(status)) {
      return res.status(400).json({
        message: "Invalid listing status.",
      });
    }

    const db = getDB();

    const result = await db.collection("listings").updateOne(
      {
        _id: new ObjectId(listingId),
        status: "pending",
      },
      {
        $set: {
          status,
          reviewedBy: new ObjectId(authResult.session.user.id),
          reviewedAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: "Pending listing not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Listing ${status} successfully.`,
    });
  } catch (error) {
    console.error("Update listing status error:", error);
    return res.status(500).json({
      message: "Failed to update listing status.",
    });
  }
};

export const toggleFeaturedListing = async (req, res) => {
  try {
    const authResult = await verifyAdmin(req);

    if (authResult.error) {
      return res.status(authResult.status).json({
        message: authResult.error,
      });
    }

    const { listingId } = req.params;
    const { isFeatured } = req.body;

    if (!ObjectId.isValid(listingId)) {
      return res.status(400).json({
        message: "Invalid listing ID.",
      });
    }

    if (typeof isFeatured !== "boolean") {
      return res.status(400).json({
        message: "isFeatured must be true or false.",
      });
    }

    const db = getDB();

    const result = await db.collection("listings").updateOne(
      {
        _id: new ObjectId(listingId),
        status: "active",
      },
      {
        $set: {
          isFeatured,
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: "Active listing not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: isFeatured
        ? "Listing featured successfully."
        : "Listing removed from featured listings.",
    });
  } catch (error) {
    console.error("Toggle featured listing error:", error);
    return res.status(500).json({
      message: "Failed to update featured listing.",
    });
  }
};



export const getAdminOrders = async (req, res) => {
  try {
    const authResult = await verifyAdmin(req);

    if (authResult.error) {
      return res.status(authResult.status).json({
        message: authResult.error,
      });
    }

    const db = getDB();
    const { status, paymentStatus } = req.query;

    const filter = {};

    if (
      ["pending", "confirmed", "shipped", "delivered", "cancelled"].includes(status)
    ) {
      filter.status = status;
    }

    if (["paid", "unpaid", "refunded"].includes(paymentStatus)) {
      filter.paymentStatus = paymentStatus;
    }

    const orders = await db.collection("orders")
      .aggregate([
        { $match: filter },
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
          $lookup: {
            from: "user",
            localField: "sellerId",
            foreignField: "_id",
            as: "seller",
          },
        },
        {
          $unwind: {
            path: "$seller",
            preserveNullAndEmptyArrays: true,
          },
        },
        { $sort: { createdAt: -1 } },
        {
          $project: {
            listingId: 1,
            buyerId: 1,
            sellerId: 1,
            amount: 1,
            currency: 1,
            status: 1,
            paymentStatus: 1,
            createdAt: 1,
            checkoutSessionId: 1,
            transactionId: 1,
            listingTitle: "$listing.title",
            buyerName: "$buyer.name",
            buyerEmail: "$buyer.email",
            sellerName: "$seller.name",
            sellerEmail: "$seller.email",
          },
        },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      orders,
    });
  } catch (error) {
    console.error("Get admin orders error:", error);

    return res.status(500).json({
      message: "Failed to fetch orders.",
    });
  }
};
export const getAdminTransactions = async (req, res) => {
  try {
    const authResult = await verifyAdmin(req);

    if (authResult.error) {
      return res.status(authResult.status).json({
        message: authResult.error,
      });
    }

    const db = getDB();
    const { status } = req.query;

    const pipeline = [
      {
        $lookup: {
          from: "orders",
          localField: "orderId",
          foreignField: "_id",
          as: "order",
        },
      },
      {
        $unwind: {
          path: "$order",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $addFields: {
          buyerId: { $ifNull: ["$buyerId", "$order.buyerId"] },
          sellerId: { $ifNull: ["$sellerId", "$order.sellerId"] },
          paymentStatus: {
            $ifNull: ["$paymentStatus", "$status"],
          },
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
        $sort: { createdAt: -1 },
      },
      {
        $project: {
          orderId: 1,
          transactionId: 1,
          amount: 1,
          currency: 1,
          usdAmount: 1,
          stripeAmountCents: 1,
          stripeCurrency: 1,
          exchangeRate: 1,
          paymentStatus: 1,
          createdAt: 1,
          buyerName: "$buyer.name",
          buyerEmail: "$buyer.email",
          orderAmount: "$order.amount",
          orderCurrency: "$order.currency",
        },
      },
    ];

    if (["paid", "unpaid", "refunded", "failed"].includes(status)) {
      pipeline.splice(3, 0, {
        $match: { paymentStatus: status },
      });
    }

    const transactions = await db
      .collection("payments")
      .aggregate(pipeline)
      .toArray();

    return res.status(200).json({
      success: true,
      transactions,
    });
  } catch (error) {
    console.error("Get admin transactions error:", error);

    return res.status(500).json({
      message: "Failed to fetch transactions.",
    });
  }
};