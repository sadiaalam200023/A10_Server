
import express from "express";
import cors from "cors";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL,
  credentials: true,
}));

app.use(express.json());

app.get("/", (req, res) => {
  res.send("Welcome to BecheDaw API!");
});

// Ensure the database is ready before module routes run.
app.use(databaseMiddleware);

// We'll mount our module routes here as we create them.
// Example: app.use("/listings", listingRoutes);

export default app;
