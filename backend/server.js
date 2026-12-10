require("dotenv").config();

const express = require("express");
const cors = require("cors");
const db = require("./db");

const agreementRoutes = require("./routes/agreementRoutes");
const contactRoutes = require("./routes/contact");
const adminRoutes = require("./routes/adminRoutes");
const adminInvoiceRoutes = require("./routes/adminInvoiceRoutes");
const adminRefundableReceiptRoutes = require("./routes/adminRefundableReceiptRoutes");
const adminAuth = require("./middleware/adminAuth");
const trackingRoutes = require("./routes/trackingRoutes");

const app = express();

// ===============================
// MIDDLEWARE
// ===============================
const normalizeOrigin = (origin) => origin.trim().replace(/\/+$/, "");
const configuredOrigins = [
  process.env.FRONTEND_URLS,
  process.env.FRONTEND_URL,
]
  .filter(Boolean)
  .flatMap((origins) => origins.split(","))
  .map(normalizeOrigin)
  .filter(Boolean);
const allowedOrigins = new Set([
  "https://www.mktransportationgroup.com",
  "https://mktransportationgroup.com",
  "https://mktransportation.vercel.app",
  ...configuredOrigins,
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173"]),
]);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(normalizeOrigin(origin))) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  })
);

app.use(express.json({ limit: "4mb" }));

// ===============================
// HOME ROUTE
// ===============================
app.get("/", (req, res) => {
  res.send("MK Transportation Backend Running");
});

// ===============================
// API TEST
// ===============================
app.get("/api/test", (req, res) => {
  res.json({
    success: true,
    message: "MK Transportation API Working",
  });
});

// ===============================
// POSTGRESQL CONNECTION TEST
// ===============================
app.get("/api/db-test", async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.sendStatus(404);
  }

  try {
    const requiredTables = [
      "agreements",
      "loads",
      "invoices",
      "deposit_payment_verifications",
      "refundable_receipts",
      "refundable_receipt_settings",
      "refundable_receipt_events",
    ];
    const { rows: databaseRows } = await db.query(
      'SELECT current_database() AS "databaseName"',
    );
    await db.query("SELECT 1");
    const { rows: tableRows } = await db.query(
      `SELECT table_name AS "tableName"
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_name IN ($1, $2, $3, $4, $5, $6, $7)`,
      requiredTables,
    );
    const existingTables = new Set(tableRows.map((row) => row.tableName));
    const missingTables = requiredTables.filter(
      (tableName) => !existingTables.has(tableName),
    );

    return res.status(missingTables.length ? 503 : 200).json({
      success: missingTables.length === 0,
      database: databaseRows[0].databaseName,
      missingTables,
      requiredTables,
      message: missingTables.length
        ? "PostgreSQL is reachable, but required application tables are missing."
        : "PostgreSQL connection and required tables verified.",
    });
  } catch (error) {
    console.error(
      "Development database health check failed:",
      error.code || error.name,
    );

    return res.status(503).json({
      success: false,
      message: "PostgreSQL connection or database health check failed.",
    });
  }
});

// ===============================
// AGREEMENT API
// ===============================
app.use("/api/agreement", agreementRoutes);

// ===============================
// CONTACT FORM API
// ===============================
app.use("/api/contact", contactRoutes);

// ===============================
// Admin FORM API
// ===============================

app.use("/api/admin/invoices", adminAuth, adminInvoiceRoutes);
app.use("/api/admin/invoices", adminAuth, adminRefundableReceiptRoutes);
app.use("/api/admin", adminRoutes);

// ===============================
// Tracking FORM API
// ===============================

app.use("/api/tracking", trackingRoutes);

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  console.error("Unhandled API error:", error.code || error.name);
  return res.status(500).json({
    success: false,
    message: "An unexpected server error occurred.",
  });
});

// ===============================
// LOCAL DEVELOPMENT
// ===============================
if (require.main === module) {
  const port = process.env.PORT || 4000;

  app.listen(port, () => {
    console.log(`Backend running on http://localhost:${port}`);
  });
}

// ===============================
// VERCEL SERVERLESS SUPPORT
// ===============================
module.exports = app;