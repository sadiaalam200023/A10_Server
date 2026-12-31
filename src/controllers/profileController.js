
import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { getDB } from "../config/db.js";

export const getMyProfile = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({ message: "Please log in first." });
    }

    const db = getDB();

    const user = await db.collection("user").findOne(
      { _id: new ObjectId(session.user.id) },
      {
        projection: {
          name: 1,
          email: 1,
          image: 1,
          phone: 1,
          role: 1,
          businessName: 1,
          businessDescription: 1,
        },
      }
    );

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    return res.status(200).json({
      success: true,
      profile: user,
    });
  } catch (error) {
    console.error("Get profile error:", error);
    return res.status(500).json({
      message: "Failed to load profile.",
    });
  }
};
export const updateMyProfile = async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session) {
      return res.status(401).json({
        message: "Please log in first.",
      });
    }

    const { name, phone, image, businessName, businessDescription } =
      req.body;

    if (!name?.trim()) {
      return res.status(400).json({
        message: "Name is required.",
      });
    }

    const updateData = {
      name: name.trim(),
      phone: phone?.trim() || "",
      image: image?.trim() || "",
      updatedAt: new Date(),
    };

    if (
      session.user.role === "seller" &&
      session.user.sellerStatus === "approved"
    ) {
      updateData.businessName = businessName?.trim() || "";
      updateData.businessDescription =
        businessDescription?.trim() || "";
    }

    const db = getDB();

    await db.collection("user").updateOne(
      { _id: new ObjectId(session.user.id) },
      { $set: updateData }
    );

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
    });
  } catch (error) {
    console.error("Update profile error:", error);

    return res.status(500).json({
      message: "Failed to update profile.",
    });
  }
};