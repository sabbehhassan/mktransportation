require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { Pool, types } = require("pg");
const databaseUrl = process.env.DATABASE_URL?.trim();

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required.");
}

let parsedDatabaseUrl;
try {
  parsedDatabaseUrl = new URL(databaseUrl);
} catch {
  throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
}

if (!["postgres:", "postgresql:"].includes(parsedDatabaseUrl.protocol)) {
  throw new Error("DATABASE_URL must use the PostgreSQL protocol.");
}

const certificate = fs.readFileSync(
  path.join(__dirname, "certs", "prod-ca-2021.crt"),
  "utf8",
);

for (const parameter of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) {
  parsedDatabaseUrl.searchParams.delete(parameter);
}

types.setTypeParser(types.builtins.INT8, (value) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
});

const pool = new Pool({
  connectionString: parsedDatabaseUrl.toString(),
  ssl: {
    ca: certificate,
    rejectUnauthorized: true,
  },
  max: 2,
  min: 0,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 5000,
  keepAlive: true,
  allowExitOnIdle: true,
});

pool.on("error", (error) => {
  console.error("Unexpected idle PostgreSQL client error:", error.code || error.name);
});

module.exports = pool;