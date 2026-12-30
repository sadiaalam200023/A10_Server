import { getDB } from "../config/db.js";

export const getCategories = async (req, res) => {
  try {
    const db = getDB();

    const categories = await db
      .collection("categories")
      .find({ isActive: true })
      .sort({ name: 1 })
      .toArray();

    res.status(200).json({
      success: true,
      message: "Categories fetched successfully",
      data: categories,
    });
  } catch (error) {
    console.error("Error fetching categories:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch categories",
    });
  }
};