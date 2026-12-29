import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { connectDB, getDB, getMongoClient } from "./db.js";

// Make sure MongoDB is connected before Better Auth starts.
await connectDB();

const db = getDB();
const client = getMongoClient();

export const auth = betterAuth({
  database: mongodbAdapter(db, {
    client,
  }),

  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,

  trustedOrigins: [
    process.env.CLIENT_URL,
  ],

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },

  // Better Auth stores users in the "user" collection.
  user: {
    modelName: "user",

    additionalFields: {
      // The registration form can only submit buyer or seller.
      accountType: {
        type: ["buyer", "seller"],
        required: true,
        input: true,
      },

      // The actual role is controlled by the backend.
      role: {
        type: ["buyer", "seller", "admin"],
        required: true,
        defaultValue: "buyer",
        input: false,
      },

      sellerStatus: {
        type: ["not_applied", "pending", "approved", "rejected"],
        required: true,
        defaultValue: "not_applied",
        input: false,
      },
    },
  },

  // Assign the actual role and seller status during registration.
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const accountType = user.accountType;

          if (!["buyer", "seller"].includes(accountType)) {
            throw new Error("Invalid registration type");
          }

          return {
            data: {
              ...user,
              role: accountType,
              sellerStatus:
                accountType === "seller" ? "pending" : "not_applied",
            },
          };
        },
      },
    },
  },
});