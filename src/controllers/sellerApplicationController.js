import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { getDB } from "../config/db.js";

// Get the logged-in buyer's latest application
export const getSellerApplication = async (req, res) => {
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
        message: "Only buyers can access this page.",
      });
    }

    const db = getDB();

    const application = await db
      .collection("sellerApplications")
      .findOne(
        { userId: new ObjectId(session.user.id) },
        { sort: { createdAt: -1 } }
      );

    return res.status(200).json({
      success: true,
      application,
    });
  } catch (error) {
    console.error("Get seller application error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load seller application.",
    });
  }
};

// Submit a seller application
export const createSellerApplication = async (req, res) => {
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
        message: "Only buyers can apply to become sellers.",
      });
    }

    const { businessName, businessDescription, nidPassportNumber } = req.body;

    if (
      !businessName?.trim() ||
      !businessDescription?.trim() ||
      !nidPassportNumber?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Please fill in all fields.",
      });
    }

    const db = getDB();
    const userId = new ObjectId(session.user.id);

    const existingApplication = await db
      .collection("sellerApplications")
      .findOne(
        {
          userId,
          status: { $in: ["pending", "approved"] },
        }
      );

    if (existingApplication) {
      return res.status(400).json({
        success: false,
        message:
          existingApplication.status === "pending"
            ? "You already have a pending application."
            : "You are already an approved seller.",
      });
    }

    const application = {
      userId,
      businessName: businessName.trim(),
      businessDescription: businessDescription.trim(),
      nidPassportNumber: nidPassportNumber.trim(),
      status: "pending",
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
    };

    const result = await db
      .collection("sellerApplications")
      .insertOne(application);


    await db.collection("user").updateOne(
  { _id: userId },
  {
    $set: {
      sellerStatus: "pending",
    },
  }
);
    return res.status(201).json({
      success: true,
      message: "Your seller application has been submitted.",
      application: {
        ...application,
        _id: result.insertedId,
      },
    });
  } catch (error) {
    console.error("Create seller application error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit your application.",
    });
  }
};