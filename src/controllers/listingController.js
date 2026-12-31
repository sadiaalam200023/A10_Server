import { getDB } from "../config/db.js";
import { ObjectId } from "mongodb";


export const getListingById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid listing ID.",
      });
    }

    const db = getDB();

    const listing = await db.collection("listings").aggregate([
      {
        $match: {
          _id: new ObjectId(id),
          status: "active",
        },
      },
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      {
        $unwind: {
          path: "$category",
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
      {
        $project: {
          title: 1,
          description: 1,
          price: 1,
          condition: 1,
          location: 1,
          images: 1,
          status: 1,
          category: "$category.name",
          seller: {
            name: "$seller.name",
            businessName: "$seller.businessName",
            email: "$seller.email",
          },
        },
      },
      {
        $lookup: {
          from: "reviews",
          let: { listingId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: ["$listingId", "$$listingId"],
                },
              },
            },
            {
              $lookup: {
                from: "user",
                localField: "reviewerId",
                foreignField: "_id",
                as: "reviewer",
              },
            },
            {
              $unwind: {
                path: "$reviewer",
                preserveNullAndEmptyArrays: true,
              },
            },
            {
              $project: {
                rating: 1,
                comment: 1,
                createdAt: 1,
                reviewerName: "$reviewer.name",
              },
            },
            {
              $sort: {
                createdAt: -1,
              },
            },
          ],
          as: "reviews",
        },
      },
    ]).toArray();

    if (!listing.length) {
      return res.status(404).json({
        success: false,
        message: "Listing not found or unavailable.",
      });
    }

    const result = listing[0];
    const reviews = result.reviews || [];

    const averageRating =
      reviews.length > 0
        ? reviews.reduce((total, review) => total + review.rating, 0) /
          reviews.length
        : 0;

    res.status(200).json({
      success: true,
      data: {
        ...result,
        averageRating: Number(averageRating.toFixed(1)),
        totalReviews: reviews.length,
      },
    });
  } catch (error) {
    console.error("Get listing by ID error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch listing.",
    });
  }
};



export const getFeaturedListings = async (req, res) => {
  try {
    const db = getDB();

    const listings = await db
      .collection("listings")
      .aggregate([
        {
          $match: {
            status: "active",
            isFeatured: true,
          },
        },
        {
          $lookup: {
            from: "categories",
            localField: "categoryId",
            foreignField: "_id",
            as: "category",
          },
        },
        {
          $unwind: "$category",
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
          $unwind: "$seller",
        },
        {
          $project: {
            title: 1,
            description: 1,
            images: 1,
            price: 1,
            condition: 1,
            location: 1,
            views: 1,
            category: "$category.name",
            sellerName: "$seller.name",
          },
        },
        {
          $sort: {
            createdAt: -1,
          },
        },
        {
          $limit: 8,
        },
      ])
      .toArray();

    res.status(200).json({
      success: true,
      message: "Featured listings fetched successfully",
      data: listings,
    });
  } catch (error) {
    console.error("Error fetching featured listings:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch featured listings",
    });
  }
};

export const getAllListings = async (req, res) => {
  try {
    const db = getDB();

    const listings = await db.collection("listings").aggregate([
      {
        $match: {
          status: "active",
        },
      },
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      {
        $unwind: {
          path: "$category",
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
      {
        $project: {
          title: 1,
          description: 1,
          images: 1,
          price: 1,
          condition: 1,
          location: 1,
          createdAt: 1,
          category: "$category.name",
          sellerName: "$seller.name",
        },
      },
      {
        $sort: {
          createdAt: -1,
        },
      },
    ]).toArray();

    res.status(200).json({
      success: true,
      message: "All listings fetched successfully.",
      data: listings,
    });
  } catch (error) {
    console.error("Error fetching all listings:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch listings.",
    });
  }
};
