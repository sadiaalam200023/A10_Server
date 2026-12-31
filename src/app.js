
import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import buyerRoutes from "./routes/buyerRoutes.js"; 
import adminRoutes from "./routes/adminRoutes.js";
import listingRoutes from "./routes/listingRoutes.js"
import paymentRoutes from "./routes/paymentRoutes.js";
import sellerApplicationRoutes from "./routes/sellerApplicationRoutes.js";
import {
  createCheckoutSession,
  handleStripeWebhook,
} from "./controllers/paymentController.js";
import sellerRoutes from "./routes/sellerRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  })
);

// Better Auth handler must come before express.json().
app.all("/api/auth/{*any}", toNodeHandler(auth));
// Stripe webhook must receive the raw request body
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook
);
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Welcome to BecheDaw API!");
});

app.use(databaseMiddleware);

app.use("/api/categories", categoryRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/seller", sellerRoutes);
app.use("/api/buyer", buyerRoutes);
app.use("/api/payments", paymentRoutes); app.use("/api/seller-applications", sellerApplicationRoutes); app.use("/api/admin", adminRoutes);
export default app;