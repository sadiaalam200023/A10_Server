
import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { getDB } from "../config/db.js";
import stripe from "../config/stripe.js";

// ============================================
// CREATE STRIPE CHECKOUT SESSION
// ============================================

export const createCheckoutSession = async (req, res) => {
  try {
    // 1. Verify logged-in buyer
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
        message: "Only buyers can purchase listings.",
      });
    }

    // 2. Validate listing ID
    const { listingId } = req.body;

    if (!ObjectId.isValid(listingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid listing ID.",
      });
    }

    const db = getDB();

    // 3. Get listing from MongoDB
    const listing = await db.collection("listings").findOne({
      _id: new ObjectId(listingId),
      status: "active",
    });

    if (!listing) {
      return res.status(404).json({
        success: false,
        message: "Listing not found or unavailable.",
      });
    }

    const buyerId = new ObjectId(session.user.id);

    // Prevent buyers from purchasing their own listings
    if (listing.sellerId?.toString() === buyerId.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot purchase your own listing.",
      });
    }

    // 4. Convert BDT to USD
    const bdtPrice = Number(listing.price);
    const exchangeRate = Number(process.env.BDT_PER_USD);

    if (
      !Number.isFinite(bdtPrice) ||
      bdtPrice <= 0 ||
      !Number.isFinite(exchangeRate) ||
      exchangeRate <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid listing price or exchange rate.",
      });
    }

    // Stripe expects USD in cents
    const usdCents = Math.round((bdtPrice / exchangeRate) * 100);

    if (usdCents < 50) {
      return res.status(400).json({
        success: false,
        message: "The converted price is below Stripe's minimum.",
      });
    }

    // 5. Create unpaid order in MongoDB
    const order = {
      buyerId,
      sellerId: listing.sellerId,
      listingId: listing._id,
      amount: bdtPrice,
      currency: "BDT",
      status: "pending",
      paymentStatus: "unpaid",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const orderResult = await db.collection("orders").insertOne(order);

    // 6. Create Stripe Checkout Session
    const checkoutSession = await stripe.checkout.sessions.create({
      mode: "payment",

      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: listing.title,
              description: "Purchase from BecheDaw Marketplace",
            },
            unit_amount: usdCents,
          },
          quantity: 1,
        },
      ],

      metadata: {
        orderId: orderResult.insertedId.toString(),
        buyerId: buyerId.toString(),
        listingId: listing._id.toString(),
      },

      success_url: `${process.env.CLIENT_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.CLIENT_URL}/checkout/${listingId}?cancelled=true`,
    });

    // 7. Save Stripe information with the order
    await db.collection("orders").updateOne(
      { _id: orderResult.insertedId },
      {
        $set: {
          checkoutSessionId: checkoutSession.id,
          stripeAmountCents: usdCents,
          stripeCurrency: "USD",
          exchangeRate,
          updatedAt: new Date(),
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "Checkout session created.",
      checkoutUrl: checkoutSession.url,
      orderId: orderResult.insertedId,
      bdtAmount: bdtPrice,
      usdAmount: (usdCents / 100).toFixed(2),
    });
  } catch (error) {
    console.error("Checkout session error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not start checkout.",
    });
  }
};

// ============================================
// STRIPE WEBHOOK
// ============================================

export const handleStripeWebhook = async (req, res) => {
  const signature = req.headers["stripe-signature"];

  let event;

  // 1. Verify Stripe webhook signature
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    console.error("Webhook signature verification failed:", error.message);

    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  try {
    if (event.type === "checkout.session.completed") {
      const checkoutSession = event.data.object;

      if (checkoutSession.payment_status !== "paid") {
        return res.status(200).json({ received: true });
      }

      const db = getDB();
      const orderId = checkoutSession.metadata?.orderId;

      if (!ObjectId.isValid(orderId)) {
        return res.status(400).json({
          message: "Invalid order ID.",
        });
      }

      // 2. Find matching order
      const order = await db.collection("orders").findOne({
        _id: new ObjectId(orderId),
        checkoutSessionId: checkoutSession.id,
      });

      if (!order) {
        return res.status(404).json({
          message: "Order not found.",
        });
      }

      // 3. Verify USD amount and currency
      if (
        checkoutSession.currency !== "usd" ||
        checkoutSession.amount_total !== order.stripeAmountCents
      ) {
        console.error("Webhook payment amount mismatch:", {
          stripeCurrency: checkoutSession.currency,
          stripeAmount: checkoutSession.amount_total,
          orderCurrency: order.stripeCurrency,
          orderAmount: order.stripeAmountCents,
        });

        return res.status(400).json({
          message: "Payment amount mismatch.",
        });
      }

      const transactionId =
        checkoutSession.payment_intent || checkoutSession.id;

      // 4. Create payment record
      await db.collection("payments").updateOne(
        { transactionId },
        {
          $setOnInsert: {
            orderId: order._id,
            buyerId: order.buyerId,
            amount: order.amount,
            currency: "BDT",
            stripeAmount: checkoutSession.amount_total / 100,
            stripeCurrency: "USD",
            transactionId,
            checkoutSessionId: checkoutSession.id,
            method: "card",
            status: "paid",
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );

      // 5. Mark order as paid
      await db.collection("orders").updateOne(
        {
          _id: order._id,
          checkoutSessionId: checkoutSession.id,
          paymentStatus: "unpaid",
        },
        {
          $set: {
            paymentStatus: "paid",
            status: "confirmed",
            updatedAt: new Date(),
          },
        }
      );

      console.log("Payment successfully recorded:", order._id);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing error:", error);

    return res.status(500).json({
      message: "Webhook processing failed.",
    });
  }
};

// ============================================
// VERIFY CHECKOUT SESSION
// ============================================

export const verifyCheckoutSession = async (req, res) => {
  try {
    // 1. Verify logged-in buyer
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
        message: "Only buyers can verify purchases.",
      });
    }

    const { session_id } = req.query;

    if (!session_id) {
      return res.status(400).json({
        success: false,
        message: "Missing checkout session ID.",
      });
    }

    // 2. Retrieve actual session from Stripe
    const checkoutSession = await stripe.checkout.sessions.retrieve(
      session_id
    );

    if (checkoutSession.payment_status !== "paid") {
      return res.status(200).json({
        success: true,
        paid: false,
        message: "Payment is still processing.",
      });
    }

    const db = getDB();
    const orderId = checkoutSession.metadata?.orderId;

    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order.",
      });
    }

    const buyerId = new ObjectId(session.user.id);

    // 3. Find the buyer's matching order
    const order = await db.collection("orders").findOne({
      _id: new ObjectId(orderId),
      buyerId,
      checkoutSessionId: checkoutSession.id,
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    // 4. Debug verification values
    console.log("Stripe verification values:", {
      stripeCurrency: checkoutSession.currency,
      stripeAmount: checkoutSession.amount_total,
      orderCurrency: order.stripeCurrency,
      orderAmount: order.stripeAmountCents,
      orderId: order._id,
    });

    // 5. Verify amount and currency
    if (
      checkoutSession.currency !== "usd" ||
      checkoutSession.amount_total !== order.stripeAmountCents
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed.",
      });
    }

    const transactionId =
      checkoutSession.payment_intent || checkoutSession.id;

    // 6. Create payment record if it doesn't already exist
    await db.collection("payments").updateOne(
      { transactionId },
      {
        $setOnInsert: {
          orderId: order._id,
          buyerId,
          amount: order.amount,
          currency: "BDT",
          stripeAmount: checkoutSession.amount_total / 100,
          stripeCurrency: "USD",
          transactionId,
          checkoutSessionId: checkoutSession.id,
          method: "card",
          status: "paid",
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );

    // 7. Mark order as paid
    await db.collection("orders").updateOne(
      {
        _id: order._id,
        checkoutSessionId: checkoutSession.id,
      },
      {
        $set: {
          paymentStatus: "paid",
          status: "confirmed",
          updatedAt: new Date(),
        },
      }
    );

    console.log("Payment verified successfully:", order._id);

    return res.status(200).json({
      success: true,
      paid: true,
      message: "Payment verified successfully.",
      data: {
        orderId: order._id,
        amount: order.amount,
        currency: "BDT",
        stripeAmount: checkoutSession.amount_total / 100,
        stripeCurrency: "USD",
      },
    });
  } catch (error) {
    console.error("Payment verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not verify payment.",
    });
  }
};

