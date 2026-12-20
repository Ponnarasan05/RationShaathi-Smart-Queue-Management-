import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db, isMockDb, pool } from "./src/db/index.ts";
import {
  admins,
  adminSessions,
  customers,
  inventory,
  notifications,
  sessions,
  shopSettings,
  slots,
  tokens,
  transactions
} from "./src/db/schema.ts";
import {
  ACTIVE_TOKEN_STATUSES,
  CANCELLABLE_STATUSES,
  QUEUE_WAITING_STATUSES,
  RESCHEDULABLE_STATUSES,
  SHOP_BY_CODE,
  SHOPS,
  TOKEN_STATUSES,
  addDaysIsoDate,
  computeQueueForShopDate,
  ensureShopSettingsAndSeed,
  ensureSlotsForDate,
  formatSlotTimeToLabel,
  generateUniqueTokenNumber,
  getShopSettings,
  getStockStatus,
  getTodayIsoDate,
  isCardEligible,
  isValidIsoDate,
  maskCustomerName,
  normalizeShopCode
} from "./src/lib/ration-data.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set("trust proxy", 1);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const SESSION_COOKIE_NAME = "rs_session";
const ADMIN_COOKIE_NAME = "rs_admin_session";
const DEFAULT_SESSION_MAX_AGE_SEC = 24 * 60 * 60; // 24 hours
const REMEMBER_SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60; // 7 days
const ADMIN_SESSION_MAX_AGE_SEC = 12 * 60 * 60; // 12 hours
const CSRF_HEADER_NAME = "x-requested-with";
const CSRF_HEADER_VALUE = "RationShaathi";

const ALLOWED_CARD_TYPES = new Set(["BPL", "AAY", "PHH", "APL"]);
const ALLOWED_SHOPS = new Set(SHOPS.map((s) => s.name));
const ALLOWED_STATUS_SET = new Set(TOKEN_STATUSES);

app.use(express.json({ limit: "128kb" }));

// ── Security & Auth Helpers ──────────────────────────────────────────────
function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      return resolve(`${salt}:${derivedKey.toString("hex")}`);
    });
  });
}

function verifyPassword(password, storedHash) {
  return new Promise((resolve) => {
    if (typeof storedHash !== "string" || !storedHash.includes(":")) {
      return resolve(false);
    }
    const [salt, keyHex] = storedHash.split(":");
    if (!salt || !keyHex || !/^[0-9a-f]+$/i.test(keyHex)) {
      return resolve(false);
    }
    const storedBuf = Buffer.from(keyHex, "hex");
    crypto.scrypt(password, salt, storedBuf.length, (err, derivedKey) => {
      if (err || derivedKey.length !== storedBuf.length) {
        return resolve(false);
      }
      return resolve(crypto.timingSafeEqual(derivedKey, storedBuf));
    });
  });
}

function timingSafeStringEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function toSafeCustomer(row) {
  return {
    id: row.id,
    name: row.name,
    rationCard: row.rationCard,
    cardType: row.cardType,
    phone: row.phone,
    members: row.members,
    shop: row.shop,
    role: row.role,
    createdAt: row.createdAt
  };
}

function toSafeAdmin(row) {
  return {
    id: row.id,
    adminId: row.adminId,
    name: row.name,
    shop: row.shop,
    role: row.role,
    createdAt: row.createdAt
  };
}

function getPgErrorCode(error) {
  return error?.code || error?.cause?.code || null;
}

function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return result;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

const IS_PRODUCTION = (process.env.NODE_ENV || "").trim().toLowerCase() === "production";

function resolveCookieSameSite() {
  const raw = (process.env.COOKIE_SAMESITE || "").trim().toLowerCase();
  if (raw === "lax") return "Lax";
  if (raw === "strict") return "Strict";
  if (raw === "none") return "None";
  // Production defaults to Lax for same-site HTTPS deployments (Render).
  // Non-production defaults to None so AI Studio iframe previews preserve login cookies.
  return IS_PRODUCTION ? "Lax" : "None";
}

function resolveCookieSecure(sameSite) {
  if (sameSite === "None") return true;
  const raw = (process.env.COOKIE_SECURE || "").trim().toLowerCase();
  if (raw === "false" || raw === "0") return false;
  if (raw === "true" || raw === "1") return true;
  return IS_PRODUCTION;
}

function buildCookieAttributes(maxAgeSeconds) {
  const sameSite = resolveCookieSameSite();
  const secure = resolveCookieSecure(sameSite);
  const parts = [`Path=/`, `Max-Age=${maxAgeSeconds}`, `HttpOnly`, `SameSite=${sameSite}`];
  if (secure) parts.push("Secure");
  if (sameSite === "None") parts.push("Partitioned");
  return parts.join("; ");
}

function setNamedCookie(res, name, rawToken, maxAgeSeconds) {
  const cookie = `${name}=${encodeURIComponent(rawToken)}; ${buildCookieAttributes(maxAgeSeconds)}`;
  res.append("Set-Cookie", cookie);
}

function clearNamedCookie(res, name) {
  const cookie = `${name}=; ${buildCookieAttributes(0)}`;
  res.append("Set-Cookie", cookie);
}

function setSessionCookie(res, rawToken, maxAgeSeconds) {
  setNamedCookie(res, SESSION_COOKIE_NAME, rawToken, maxAgeSeconds);
}

function clearSessionCookie(res) {
  clearNamedCookie(res, SESSION_COOKIE_NAME);
}

function setAdminCookie(res, rawToken, maxAgeSeconds) {
  setNamedCookie(res, ADMIN_COOKIE_NAME, rawToken, maxAgeSeconds);
}

function clearAdminCookie(res) {
  clearNamedCookie(res, ADMIN_COOKIE_NAME);
}

function getExpectedHost(req) {
  const forwarded = req.headers["x-forwarded-host"];
  const raw = typeof forwarded === "string" && forwarded.trim() ? forwarded : req.headers.host || "";
  return raw.split(",")[0].trim().toLowerCase();
}

function isOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== "string") return null;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = getExpectedHost(req);
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

function verifyOriginIfPresent(req, res, next) {
  const originCheck = isOriginAllowed(req);
  if (originCheck === false) {
    return res.status(403).json({ error: "Request blocked due to invalid origin." });
  }
  return next();
}

function verifyCsrf(req, res, next) {
  const originCheck = isOriginAllowed(req);
  if (originCheck === false) {
    return res.status(403).json({ error: "Request blocked for security reasons (invalid origin)." });
  }
  const hasCustomHeader = req.headers[CSRF_HEADER_NAME] === CSRF_HEADER_VALUE;
  if (!hasCustomHeader && originCheck !== true) {
    return res.status(403).json({ error: "Request blocked for security reasons (CSRF check failed)." });
  }
  return next();
}

async function createCustomerSession(res, customerId, rememberMe = false) {
  const maxAgeSeconds = rememberMe ? REMEMBER_SESSION_MAX_AGE_SEC : DEFAULT_SESSION_MAX_AGE_SEC;
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);

  await db.insert(sessions).values({
    customerId,
    tokenHash,
    expiresAt
  });

  setSessionCookie(res, rawToken, maxAgeSeconds);
  return { expiresAt };
}

async function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken || rawToken.length < 20 || rawToken.length > 256) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const rows = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      customer: {
        id: customers.id,
        name: customers.name,
        rationCard: customers.rationCard,
        cardType: customers.cardType,
        phone: customers.phone,
        members: customers.members,
        shop: customers.shop,
        role: customers.role,
        createdAt: customers.createdAt
      }
    })
    .from(sessions)
    .innerJoin(customers, eq(sessions.customerId, customers.id))
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1);

  if (rows.length === 0) return null;

  const row = rows[0];
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }

  return {
    sessionId: row.sessionId,
    expiresAt: row.expiresAt,
    customer: toSafeCustomer(row.customer)
  };
}

async function requireCustomerAuth(req, res, next) {
  try {
    const active = await getSessionFromRequest(req);
    if (!active) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Authentication required. Please sign in." });
    }
    req.customer = active.customer;
    req.sessionId = active.sessionId;
    req.sessionExpiresAt = active.expiresAt;
    return next();
  } catch (error) {
    console.error("Session verification failed:", error);
    return res.status(500).json({ error: "Unable to verify session right now." });
  }
}

async function createAdminSession(res, adminDbId) {
  const maxAgeSeconds = ADMIN_SESSION_MAX_AGE_SEC;
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);

  await db.insert(adminSessions).values({
    adminId: adminDbId,
    tokenHash,
    expiresAt
  });

  setAdminCookie(res, rawToken, maxAgeSeconds);
  return { expiresAt };
}

async function getAdminSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[ADMIN_COOKIE_NAME];
  if (!rawToken || rawToken.length < 20 || rawToken.length > 256) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const rows = await db
    .select({
      sessionId: adminSessions.id,
      expiresAt: adminSessions.expiresAt,
      admin: {
        id: admins.id,
        adminId: admins.adminId,
        name: admins.name,
        shop: admins.shop,
        role: admins.role,
        createdAt: admins.createdAt
      }
    })
    .from(adminSessions)
    .innerJoin(admins, eq(adminSessions.adminId, admins.id))
    .where(eq(adminSessions.tokenHash, tokenHash))
    .limit(1);

  if (rows.length === 0) return null;

  const row = rows[0];
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    await db.delete(adminSessions).where(eq(adminSessions.id, row.sessionId));
    return null;
  }

  return {
    sessionId: row.sessionId,
    expiresAt: row.expiresAt,
    admin: toSafeAdmin(row.admin)
  };
}

async function requireAdminAuth(req, res, next) {
  try {
    const active = await getAdminSessionFromRequest(req);
    if (!active) {
      clearAdminCookie(res);
      return res.status(401).json({ error: "Admin authentication required. Please sign in as an officer." });
    }
    req.admin = active.admin;
    req.adminSessionId = active.sessionId;
    req.adminSessionExpiresAt = active.expiresAt;
    return next();
  } catch (error) {
    console.error("Admin session verification failed:", error);
    return res.status(500).json({ error: "Unable to verify admin session right now." });
  }
}

async function createNotification(txOrDb, { customerId, tokenId = null, type = "INFO", title, message }) {
  if (!customerId) return null;
  const [inserted] = await txOrDb
    .insert(notifications)
    .values({
      customerId,
      tokenId,
      type,
      title,
      message,
      channel: "in_app",
      isRead: false
    })
    .returning();
  return inserted;
}

function getSafeShopCode(input) {
  if (!input) return "FPS-204";
  const normalized = normalizeShopCode(String(input));
  return normalized || "";
}

function getSafeDate(input) {
  if (!input) return getTodayIsoDate();
  return isValidIsoDate(String(input)) ? String(input) : "";
}

// ── Health Check ─────────────────────────────────────────────────────────
app.get("/api/health", async (_req, res) => {
  try {
    if (pool) {
      await pool.query("SELECT 1");
    } else {
      await db.execute(sql`SELECT 1`);
    }
    return res.status(200).json({
      status: "ok",
      message: "RationShaathi backend is running",
      database: isMockDb ? "mock" : "connected",
      uptime: Math.round(process.uptime())
    });
  } catch (error) {
    console.error("Health check database probe failed:", error?.message || "unknown error");
    return res.status(503).json({
      status: "error",
      database: "unavailable"
    });
  }
});

// ── Customer Authentication & Sessions ───────────────────────────────────
app.post("/api/register", verifyOriginIfPresent, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};

  const rawName = typeof body.name === "string" ? body.name.trim() : "";
  const rawCard =
    typeof (body.rationCard ?? body.ration_card) === "string"
      ? (body.rationCard ?? body.ration_card).trim().toUpperCase()
      : "";
  const rawCardType =
    typeof (body.cardType ?? body.card_type) === "string"
      ? (body.cardType ?? body.card_type).trim().toUpperCase()
      : "";
  const rawPhone =
    typeof (body.phone ?? body.mobile) === "string"
      ? (body.phone ?? body.mobile).trim()
      : "";
  const rawMembers =
    body.members === undefined || body.members === null || body.members === "" ? 1 : Number(body.members);
  const rawShop = typeof body.shop === "string" ? body.shop.trim() : "";
  const rawPassword = typeof body.password === "string" ? body.password : "";
  const rawConfirm = body.confirmPassword ?? body.confirm;

  if (rawName.length < 3 || rawName.length > 120) {
    return res.status(400).json({ error: "Full name must be between 3 and 120 characters." });
  }
  if (rawCard.length < 6 || rawCard.length > 32 || !/^[A-Z0-9-]+$/.test(rawCard)) {
    return res.status(400).json({
      error: "Ration Card number must be 6–32 characters using letters, numbers, or hyphens."
    });
  }
  if (!ALLOWED_CARD_TYPES.has(rawCardType)) {
    return res.status(400).json({ error: "Please select a valid card category (BPL, AAY, PHH, or APL)." });
  }
  if (!/^\d{10}$/.test(rawPhone)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }
  if (!Number.isInteger(rawMembers) || rawMembers < 1 || rawMembers > 15) {
    return res.status(400).json({ error: "Family members must be a whole number between 1 and 15." });
  }
  if (!rawShop || rawShop.length > 150 || !ALLOWED_SHOPS.has(rawShop)) {
    return res.status(400).json({ error: "Please select a valid assigned Fair Price Shop." });
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    return res.status(400).json({ error: "Password must be between 6 and 128 characters." });
  }
  if (rawConfirm !== undefined && rawConfirm !== rawPassword) {
    return res.status(400).json({ error: "Passwords do not match." });
  }

  try {
    const existing = await db
      .select({
        rationCard: customers.rationCard,
        phone: customers.phone
      })
      .from(customers)
      .where(or(eq(customers.rationCard, rawCard), eq(customers.phone, rawPhone)))
      .limit(1);

    if (existing.length > 0) {
      if (existing[0].rationCard === rawCard && existing[0].phone === rawPhone) {
        return res.status(409).json({
          error: "An account with this Ration Card number and mobile number already exists."
        });
      }
      if (existing[0].rationCard === rawCard) {
        return res.status(409).json({
          error: "An account with this Ration Card number already exists."
        });
      }
      return res.status(409).json({
        error: "An account with this mobile number already exists."
      });
    }

    const passwordHash = await hashPassword(rawPassword);

    const inserted = await db
      .insert(customers)
      .values({
        name: rawName,
        rationCard: rawCard,
        cardType: rawCardType,
        phone: rawPhone,
        members: rawMembers,
        shop: rawShop,
        passwordHash,
        role: "customer"
      })
      .returning({
        id: customers.id,
        name: customers.name,
        rationCard: customers.rationCard,
        cardType: customers.cardType,
        phone: customers.phone,
        members: customers.members,
        shop: customers.shop,
        role: customers.role,
        createdAt: customers.createdAt
      });

    const safeCustomer = toSafeCustomer(inserted[0]);
    const session = await createCustomerSession(res, safeCustomer.id, false);

    return res.status(201).json({
      status: "success",
      message: "Customer registered successfully",
      customer_id: safeCustomer.id,
      customer: safeCustomer,
      expiresAt: session.expiresAt
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return res.status(409).json({
        error: "An account with this Ration Card number or mobile number already exists."
      });
    }
    console.error("Registration failed:", error);
    return res.status(500).json({
      error: "Unable to complete registration right now. Please try again later."
    });
  }
});

app.post("/api/login", verifyOriginIfPresent, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const rawIdentifier =
    typeof (body.identifier ?? body.rationCard ?? body.phone ?? body.mobile) === "string"
      ? (body.identifier ?? body.rationCard ?? body.phone ?? body.mobile).trim()
      : "";
  const rawPassword = typeof body.password === "string" ? body.password : "";

  if (!rawIdentifier || !rawPassword) {
    return res.status(400).json({
      error: "Ration Card number or mobile number and password are required."
    });
  }

  try {
    const matched = await db
      .select({
        id: customers.id,
        name: customers.name,
        rationCard: customers.rationCard,
        cardType: customers.cardType,
        phone: customers.phone,
        members: customers.members,
        shop: customers.shop,
        role: customers.role,
        passwordHash: customers.passwordHash,
        createdAt: customers.createdAt
      })
      .from(customers)
      .where(
        or(eq(customers.rationCard, rawIdentifier.toUpperCase()), eq(customers.phone, rawIdentifier))
      )
      .limit(1);

    if (matched.length === 0) {
      return res.status(401).json({
        error: "Invalid Ration Card number, mobile number, or password."
      });
    }

    const user = matched[0];
    const isValid = await verifyPassword(rawPassword, user.passwordHash);
    if (!isValid) {
      return res.status(401).json({
        error: "Invalid Ration Card number, mobile number, or password."
      });
    }

    const session = await createCustomerSession(res, user.id, Boolean(body.rememberMe));

    return res.status(200).json({
      status: "success",
      message: "Login successful",
      customer: toSafeCustomer(user),
      expiresAt: session.expiresAt
    });
  } catch (error) {
    console.error("Login failed:", error);
    return res.status(500).json({
      error: "Unable to sign in right now. Please try again later."
    });
  }
});

app.get("/api/me", requireCustomerAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    status: "success",
    customer: req.customer,
    expiresAt: req.sessionExpiresAt
  });
});

app.post("/api/logout", verifyCsrf, async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    }
    clearSessionCookie(res);
    return res.status(200).json({
      status: "success",
      message: "Signed out successfully."
    });
  } catch (error) {
    console.error("Logout failed:", error);
    clearSessionCookie(res);
    return res.status(500).json({
      error: "Unable to complete sign out right now."
    });
  }
});

app.get("/api/customers/:id", requireCustomerAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const requestedId = Number(req.params.id);
  if (!Number.isInteger(requestedId) || requestedId <= 0) {
    return res.status(400).json({ error: "Invalid customer ID." });
  }
  if (requestedId !== req.customer.id) {
    return res.status(403).json({ error: "Access denied. You can only access your own account." });
  }
  return res.status(200).json({
    status: "success",
    customer: req.customer
  });
});

// ── Phase 1: Secure Admin Authentication (Separate Sessions & Table) ─────
app.get("/api/admin/status", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const existing = await db.select({ id: admins.id }).from(admins).limit(1);
    const envConfigured = Boolean(process.env.ADMIN_ID && process.env.ADMIN_PASSWORD);
    return res.status(200).json({
      status: "success",
      setupRequired: existing.length === 0 && !envConfigured,
      hasAdmins: existing.length > 0,
      envConfigured
    });
  } catch (error) {
    console.error("Admin status check failed:", error);
    return res.status(500).json({ error: "Unable to check admin setup status." });
  }
});

app.post("/api/admin/setup", verifyOriginIfPresent, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const rawAdminId = typeof body.adminId === "string" ? body.adminId.trim().toUpperCase() : "";
  const rawName = typeof body.name === "string" ? body.name.trim() : "FPS Officer";
  const rawShop = typeof body.shop === "string" ? body.shop.trim() : SHOPS[0].name;
  const rawPassword = typeof body.password === "string" ? body.password : "";
  const rawConfirm = body.confirmPassword;

  if (rawAdminId.length < 3 || rawAdminId.length > 40 || !/^[A-Z0-9_-]+$/.test(rawAdminId)) {
    return res.status(400).json({
      error: "Admin ID must be 3–40 characters using letters, numbers, hyphens, or underscores."
    });
  }
  if (rawName.length < 2 || rawName.length > 120) {
    return res.status(400).json({ error: "Officer name must be between 2 and 120 characters." });
  }
  if (!ALLOWED_SHOPS.has(rawShop)) {
    return res.status(400).json({ error: "Please select a valid Fair Price Shop." });
  }
  if (rawPassword.length < 8 || rawPassword.length > 128) {
    return res.status(400).json({ error: "Admin password must be at least 8 characters long." });
  }
  if (rawConfirm !== undefined && rawConfirm !== rawPassword) {
    return res.status(400).json({ error: "Admin passwords do not match." });
  }

  try {
    const passwordHash = await hashPassword(rawPassword);

    const envConfigured = Boolean(process.env.ADMIN_ID?.trim() && process.env.ADMIN_PASSWORD);
    if (envConfigured) {
      return res.status(409).json({
        error: "Initial admin credentials are configured via server environment variables. Public setup is disabled."
      });
    }

    const created = await db.transaction(async (tx) => {
      // Serialize first-run admin setup to prevent concurrent claims
      await tx.execute(sql`SELECT pg_advisory_xact_lock(72839104)`);
      const existing = await tx.select({ id: admins.id }).from(admins).limit(1);
      if (existing.length > 0) {
        return { conflict: true };
      }

      const [inserted] = await tx
        .insert(admins)
        .values({
          adminId: rawAdminId,
          name: rawName,
          shop: rawShop,
          passwordHash,
          role: "admin"
        })
        .returning({
          id: admins.id,
          adminId: admins.adminId,
          name: admins.name,
          shop: admins.shop,
          role: admins.role,
          createdAt: admins.createdAt
        });

      return { admin: inserted };
    });

    if (created.conflict) {
      return res.status(409).json({
        error: "Initial admin setup has already been completed. Public admin registration is disabled."
      });
    }

    const session = await createAdminSession(res, created.admin.id);
    return res.status(201).json({
      status: "success",
      message: "Initial admin account created successfully.",
      admin: toSafeAdmin(created.admin),
      expiresAt: session.expiresAt
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return res.status(409).json({ error: "An admin account already exists." });
    }
    console.error("Admin setup failed:", error);
    return res.status(500).json({ error: "Unable to complete initial admin setup right now." });
  }
});

app.post("/api/admin/login", verifyOriginIfPresent, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const rawAdminId = typeof body.adminId === "string" ? body.adminId.trim().toUpperCase() : "";
  const rawPassword = typeof body.password === "string" ? body.password : "";

  if (!rawAdminId || !rawPassword) {
    return res.status(400).json({ error: "Admin ID and password are required." });
  }

  try {
    let matchedAdmin = null;

    // Optional environment-configured bootstrap admin credentials
    const envAdminId = process.env.ADMIN_ID ? process.env.ADMIN_ID.trim().toUpperCase() : "";
    const envAdminPassword = process.env.ADMIN_PASSWORD || "";
    if (
      envAdminId &&
      envAdminPassword &&
      timingSafeStringEqual(rawAdminId, envAdminId) &&
      timingSafeStringEqual(rawPassword, envAdminPassword)
    ) {
      const existingEnv = await db
        .select()
        .from(admins)
        .where(eq(admins.adminId, envAdminId))
        .limit(1);

      if (existingEnv.length > 0) {
        matchedAdmin = existingEnv[0];
      } else {
        const passwordHash = await hashPassword(envAdminPassword);
        matchedAdmin = await db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(72839104)`);
          const again = await tx
            .select()
            .from(admins)
            .where(eq(admins.adminId, envAdminId))
            .limit(1);
          if (again.length > 0) return again[0];
          const existingAny = await tx.select({ id: admins.id }).from(admins).limit(1);
          if (existingAny.length > 0) return null;
          const [inserted] = await tx
            .insert(admins)
            .values({
              adminId: envAdminId,
              name: "FPS Officer",
              shop: SHOPS[0].name,
              passwordHash,
              role: "admin"
            })
            .returning();
          return inserted;
        });
      }
    } else {
      const rows = await db
        .select()
        .from(admins)
        .where(eq(admins.adminId, rawAdminId))
        .limit(1);

      if (rows.length > 0) {
        const valid = await verifyPassword(rawPassword, rows[0].passwordHash);
        if (valid) matchedAdmin = rows[0];
      }
    }

    if (!matchedAdmin) {
      return res.status(401).json({ error: "Invalid Admin ID or password." });
    }

    const session = await createAdminSession(res, matchedAdmin.id);
    return res.status(200).json({
      status: "success",
      message: "Admin login successful.",
      admin: toSafeAdmin(matchedAdmin),
      expiresAt: session.expiresAt
    });
  } catch (error) {
    console.error("Admin login failed:", error);
    return res.status(500).json({ error: "Unable to sign in right now. Please try again later." });
  }
});

app.get("/api/admin/me", requireAdminAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    status: "success",
    admin: req.admin,
    expiresAt: req.adminSessionExpiresAt
  });
});

app.post("/api/admin/logout", verifyCsrf, async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[ADMIN_COOKIE_NAME];
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      await db.delete(adminSessions).where(eq(adminSessions.tokenHash, tokenHash));
    }
    clearAdminCookie(res);
    return res.status(200).json({
      status: "success",
      message: "Admin signed out successfully."
    });
  } catch (error) {
    console.error("Admin logout failed:", error);
    clearAdminCookie(res);
    return res.status(500).json({ error: "Unable to complete admin sign out." });
  }
});

// ── Public Read APIs (No PII exposed) ────────────────────────────────────
app.get("/api/shops", async (_req, res) => {
  try {
    await ensureShopSettingsAndSeed();
    const settingsRows = await db.select().from(shopSettings).orderBy(asc(shopSettings.shopCode));
    return res.status(200).json({
      status: "success",
      today: getTodayIsoDate(),
      shops: SHOPS.map((shop) => {
        const setting = settingsRows.find((s) => s.shopCode === shop.code);
        return {
          code: shop.code,
          name: shop.name,
          queuePaused: setting?.queuePaused ?? false,
          gracePeriodMinutes: setting?.gracePeriodMinutes ?? 15,
          avgServiceMinutes: setting?.avgServiceMinutes ?? 6,
          activeCounters: setting?.activeCounters ?? 2
        };
      })
    });
  } catch (error) {
    console.error("Failed to fetch shops:", error);
    return res.status(500).json({ error: "Unable to load ration shops right now." });
  }
});

app.get("/api/slots", async (req, res) => {
  const shopCode = getSafeShopCode(req.query.shopCode);
  const date = getSafeDate(req.query.date);
  if (!shopCode) {
    return res.status(400).json({ error: "Invalid shop code." });
  }
  if (!date) {
    return res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD." });
  }
  try {
    await ensureShopSettingsAndSeed();
    await ensureSlotsForDate(shopCode, date);
    const rows = await db
      .select()
      .from(slots)
      .where(and(eq(slots.shopCode, shopCode), eq(slots.slotDate, date), eq(slots.isActive, true)))
      .orderBy(asc(slots.startTime));

    return res.status(200).json({
      status: "success",
      shopCode,
      shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
      date,
      slots: rows.map((s) => ({
        id: s.id,
        code: s.code,
        shopCode: s.shopCode,
        slotDate: s.slotDate,
        startTime: s.startTime,
        endTime: s.endTime,
        label: s.label,
        capacity: s.capacity,
        booked: s.booked,
        remaining: Math.max(0, s.capacity - s.booked),
        isFull: s.booked >= s.capacity
      }))
    });
  } catch (error) {
    console.error("Failed to fetch slots:", error);
    return res.status(500).json({ error: "Unable to load time slots right now." });
  }
});

app.get("/api/inventory", async (req, res) => {
  const shopCode = getSafeShopCode(req.query.shopCode);
  if (!shopCode) {
    return res.status(400).json({ error: "Invalid shop code." });
  }
  try {
    await ensureShopSettingsAndSeed();
    const rows = await db
      .select()
      .from(inventory)
      .where(and(eq(inventory.shopCode, shopCode), eq(inventory.isActive, true)))
      .orderBy(asc(inventory.category), asc(inventory.name));

    const items = rows.map((item) => {
      const st = getStockStatus(item.available, item.lowThreshold);
      return {
        id: item.id,
        shopCode: item.shopCode,
        sku: item.sku,
        name: item.name,
        category: item.category,
        unit: item.unit,
        available: item.available,
        capacity: item.capacity,
        lowThreshold: item.lowThreshold,
        pricePerUnit: Number(item.pricePerUnit),
        quotaPerFamily: item.quotaPerFamily,
        cardEligibility: item.cardEligibility,
        icon: item.icon,
        statusKey: st.key,
        statusLabel: st.label,
        restockedAt: item.restockedAt
      };
    });

    return res.status(200).json({
      status: "success",
      shopCode,
      shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
      items
    });
  } catch (error) {
    console.error("Failed to fetch inventory:", error);
    return res.status(500).json({ error: "Unable to load ration stock right now." });
  }
});

app.get("/api/queue", async (req, res) => {
  const shopCode = getSafeShopCode(req.query.shopCode);
  const date = getSafeDate(req.query.date);
  if (!shopCode) {
    return res.status(400).json({ error: "Invalid shop code." });
  }
  if (!date) {
    return res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD." });
  }

  try {
    // Optional customer session purely to highlight "isOwn" safely
    let currentCustomerId = null;
    try {
      const activeCust = await getSessionFromRequest(req);
      if (activeCust) currentCustomerId = activeCust.customer.id;
    } catch {
      currentCustomerId = null;
    }

    const q = await computeQueueForShopDate(shopCode, date);

    const safeQueue = q.tokens.map((t) => ({
      tokenNo: t.tokenNo,
      maskedName: currentCustomerId && t.customerId === currentCustomerId ? t.displayName : maskCustomerName(t.displayName),
      cardType: t.displayCardType,
      slotLabel: t.slotLabel,
      counter: t.counter,
      status: t.status,
      queuePosition: t.queuePosition,
      customersAhead: t.customersAhead,
      estWaitMinutes: t.estWaitMinutes,
      waitStatus: t.waitStatus,
      graceUntil: t.graceUntil,
      issuedAt: t.issuedAt,
      completedAt: t.completedAt,
      isAssisted: t.isAssisted,
      isOwn: Boolean(currentCustomerId && t.customerId === currentCustomerId)
    }));

    return res.status(200).json({
      status: "success",
      shopCode,
      shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
      date,
      updatedAt: new Date().toISOString(),
      settings: {
        queuePaused: q.settings.queuePaused,
        gracePeriodMinutes: q.settings.gracePeriodMinutes,
        avgServiceMinutes: q.settings.avgServiceMinutes,
        activeCounters: q.settings.activeCounters,
        shopThroughputPerHour: q.settings.shopThroughputPerHour,
        effectiveStepMinutes: q.settings.effectiveStepMinutes
      },
      summary: {
        totalToday: q.tokens.length,
        servingCount: q.serving.length,
        waitingCount: q.waitingCount,
        completedCount: q.completedCount,
        missedCount: q.missedCount,
        cancelledCount: q.cancelledCount
      },
      serving: safeQueue.filter((t) => t.status === "SERVING"),
      queue: safeQueue
    });
  } catch (error) {
    console.error("Failed to fetch live queue:", error);
    return res.status(500).json({ error: "Unable to load live queue right now." });
  }
});

// Phase 4: Non-smartphone public token lookup (masked PII only)
app.get("/api/tokens/lookup", async (req, res) => {
  const rawTokenNo = typeof req.query.tokenNo === "string" ? req.query.tokenNo.trim().toUpperCase() : "";
  if (!rawTokenNo || rawTokenNo.length < 4 || rawTokenNo.length > 32) {
    return res.status(400).json({ error: "Enter a valid token number (e.g., RS-204-1219-101)." });
  }

  try {
    const matched = await db
      .select({
        id: tokens.id,
        tokenNo: tokens.tokenNo,
        shopCode: tokens.shopCode,
        bookingDate: tokens.bookingDate
      })
      .from(tokens)
      .where(eq(tokens.tokenNo, rawTokenNo))
      .limit(1);

    if (matched.length === 0) {
      return res.status(404).json({ error: "No token found matching that token number." });
    }

    const ref = matched[0];
    const q = await computeQueueForShopDate(ref.shopCode, ref.bookingDate);
    const full = q.tokens.find((t) => t.id === ref.id);
    if (!full) {
      return res.status(404).json({ error: "Token record could not be loaded." });
    }

    return res.status(200).json({
      status: "success",
      token: {
        tokenNo: full.tokenNo,
        maskedName: maskCustomerName(full.displayName),
        cardType: full.displayCardType,
        shopCode: full.shopCode,
        shopName: SHOP_BY_CODE.get(full.shopCode) || full.shopCode,
        bookingDate: full.bookingDate,
        slotLabel: full.slotLabel,
        counter: full.counter,
        status: full.status,
        queuePosition: full.queuePosition,
        customersAhead: full.customersAhead,
        estWaitMinutes: full.estWaitMinutes,
        graceUntil: full.graceUntil,
        isAssisted: full.isAssisted,
        requestedItems: full.requestedItems,
        issuedAt: full.issuedAt,
        completedAt: full.completedAt,
        queuePaused: q.settings.queuePaused
      }
    });
  } catch (error) {
    console.error("Token lookup failed:", error);
    return res.status(500).json({ error: "Unable to look up token right now." });
  }
});

// ── Phase 2, 6, 9: Customer Token & Notification APIs ────────────────────
app.get("/api/customer/tokens", requireCustomerAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const myTokens = await db
      .select()
      .from(tokens)
      .where(eq(tokens.customerId, req.customer.id))
      .orderBy(desc(tokens.bookingDate), desc(tokens.issuedAt));

    const queueCache = new Map();
    const enriched = [];
    for (const tk of myTokens) {
      const cacheKey = `${tk.shopCode}|${tk.bookingDate}`;
      if (!queueCache.has(cacheKey)) {
        queueCache.set(cacheKey, await computeQueueForShopDate(tk.shopCode, tk.bookingDate));
      }
      const q = queueCache.get(cacheKey);
      const qRow = q.tokens.find((r) => r.id === tk.id);
      enriched.push({
        id: tk.id,
        tokenNo: tk.tokenNo,
        customerId: tk.customerId,
        slotId: tk.slotId,
        shopCode: tk.shopCode,
        shopName: SHOP_BY_CODE.get(tk.shopCode) || tk.shopCode,
        bookingDate: tk.bookingDate,
        slotLabel: tk.slotLabel,
        counter: tk.counter,
        status: tk.status,
        queueOrder: tk.queueOrder,
        requestedItems: tk.requestedItems,
        notes: tk.notes,
        isAssisted: tk.isAssisted,
        graceUntil: tk.graceUntil,
        issuedAt: tk.issuedAt,
        completedAt: tk.completedAt,
        distributedAt: tk.distributedAt,
        queuePosition: qRow?.queuePosition ?? null,
        customersAhead: qRow?.customersAhead ?? null,
        estWaitMinutes: qRow?.estWaitMinutes ?? null,
        queuePaused: q.settings.queuePaused,
        nowServingToken: q.serving[0]?.tokenNo || null
      });
    }

    return res.status(200).json({
      status: "success",
      tokens: enriched
    });
  } catch (error) {
    console.error("Failed to fetch customer tokens:", error);
    return res.status(500).json({ error: "Unable to load your tokens right now." });
  }
});

app.get("/api/customer/tokens/:id", requireCustomerAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const tokenId = Number(req.params.id);
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    return res.status(400).json({ error: "Invalid token ID." });
  }

  try {
    const rows = await db.select().from(tokens).where(eq(tokens.id, tokenId)).limit(1);
    if (rows.length === 0) {
      return res.status(404).json({ error: "Token not found." });
    }
    const tk = rows[0];
    if (tk.customerId !== req.customer.id) {
      return res.status(403).json({ error: "Access denied. You can only view your own tokens." });
    }
    const q = await computeQueueForShopDate(tk.shopCode, tk.bookingDate);
    const qRow = q.tokens.find((r) => r.id === tk.id);
    return res.status(200).json({
      status: "success",
      token: {
        ...tk,
        shopName: SHOP_BY_CODE.get(tk.shopCode) || tk.shopCode,
        queuePosition: qRow?.queuePosition ?? null,
        customersAhead: qRow?.customersAhead ?? null,
        estWaitMinutes: qRow?.estWaitMinutes ?? null,
        queuePaused: q.settings.queuePaused
      }
    });
  } catch (error) {
    console.error("Failed to fetch token:", error);
    return res.status(500).json({ error: "Unable to load token details." });
  }
});

async function findExistingCycleToken(executor, customerId, shopCode, bookingDate, excludeTokenId = null) {
  const excludeClause = excludeTokenId ? sql`AND id <> ${excludeTokenId}` : sql``;
  const res = await executor.execute(sql`
    SELECT *
    FROM tokens
    WHERE customer_id = ${customerId}
      AND shop_code = ${shopCode}
      AND booking_date = ${bookingDate}
      AND status <> 'CANCELLED'
      ${excludeClause}
    ORDER BY
      CASE WHEN status IN ('SERVING','WAITING','CONFIRMED','BOOKED','RESCHEDULED') THEN 0 ELSE 1 END,
      id DESC
    LIMIT 1
  `);
  return res.rows[0] || null;
}

async function findExistingActiveDateToken(executor, customerId, bookingDate, excludeTokenId = null) {
  const excludeClause = excludeTokenId ? sql`AND id <> ${excludeTokenId}` : sql``;
  const res = await executor.execute(sql`
    SELECT *
    FROM tokens
    WHERE customer_id = ${customerId}
      AND booking_date = ${bookingDate}
      AND status IN ('BOOKED','CONFIRMED','WAITING','SERVING','RESCHEDULED')
      ${excludeClause}
    ORDER BY id DESC
    LIMIT 1
  `);
  return res.rows[0] || null;
}

function rowToTokenObject(row) {
  return {
    id: Number(row.id),
    tokenNo: String(row.token_no),
    customerId: row.customer_id === null ? null : Number(row.customer_id),
    slotId: Number(row.slot_id),
    shopCode: String(row.shop_code),
    bookingDate: String(row.booking_date),
    slotLabel: String(row.slot_label || ""),
    isAssisted: Boolean(row.is_assisted),
    counter: String(row.counter || "Counter 1"),
    status: String(row.status),
    queueOrder: Number(row.queue_order || 0),
    requestedItems: Array.isArray(row.requested_items) ? row.requested_items : [],
    notes: row.notes || null,
    graceUntil: row.grace_until || null,
    issuedAt: row.issued_at,
    completedAt: row.completed_at || null,
    distributedAt: row.distributed_at || null
  };
}

function formatDuplicateTokenMessage(existingTok, { isAdmin = false, sameShop = true } = {}) {
  const subject = isAdmin ? "This customer already has" : "You already have";
  const shopName = SHOP_BY_CODE.get(existingTok.shopCode) || existingTok.shopCode;
  if (!sameShop) {
    return `${subject} an active token (${existingTok.tokenNo}, ${existingTok.status}) at ${shopName} on ${existingTok.bookingDate}. Only one active token is allowed per date.`;
  }
  if (existingTok.status === "MISSED") {
    return `${subject} token ${existingTok.tokenNo} marked as MISSED for ${shopName} on ${existingTok.bookingDate}. Only one token is allowed per customer, shop, and date—please reschedule it instead of creating a new one.`;
  }
  if (existingTok.status === "COMPLETED") {
    return `${subject} a completed token (${existingTok.tokenNo}) for ${shopName} on ${existingTok.bookingDate}. Only one token is allowed per customer, shop, and date.`;
  }
  return `${subject} an active token (${existingTok.tokenNo}, ${existingTok.status}) for ${shopName} on ${existingTok.bookingDate}. Only one token is allowed per customer, shop, and date.`;
}

async function buildEnrichedTokenResponse(tokenObj) {
  const q = await computeQueueForShopDate(tokenObj.shopCode, tokenObj.bookingDate);
  const qRow = q.tokens.find((r) => r.id === tokenObj.id);
  return {
    ...tokenObj,
    shopName: SHOP_BY_CODE.get(tokenObj.shopCode) || tokenObj.shopCode,
    queuePosition: qRow?.queuePosition ?? null,
    customersAhead: qRow?.customersAhead ?? null,
    estWaitMinutes: qRow?.estWaitMinutes ?? null,
    nowServingToken: q.serving[0]?.tokenNo || null,
    queuePaused: q.settings.queuePaused
  };
}

app.post("/api/customer/tokens", requireCustomerAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const shopCode = getSafeShopCode(body.shopCode || req.customer.shop);
  const bookingDate = getSafeDate(body.bookingDate || getTodayIsoDate());
  const slotId = Number(body.slotId);
  const requestedRaw = Array.isArray(body.requestedItems) ? body.requestedItems : [];

  if (!shopCode) {
    return res.status(400).json({ error: "Please select a valid Fair Price Shop." });
  }
  if (!bookingDate) {
    return res.status(400).json({ error: "Please select a valid booking date (YYYY-MM-DD)." });
  }
  const today = getTodayIsoDate();
  if (bookingDate < today) {
    return res.status(400).json({ error: "Cannot book a slot for a past date." });
  }
  if (!Number.isInteger(slotId) || slotId <= 0) {
    return res.status(400).json({ error: "Please select an available time slot." });
  }

  try {
    await ensureShopSettingsAndSeed();
    await ensureSlotsForDate(shopCode, bookingDate);

    const result = await db.transaction(async (tx) => {
      // Serialize concurrent booking requests for the same customer + date (and shop)
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rs_tok_date:${req.customer.id}:${bookingDate}`}))`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rs_tok_shop:${req.customer.id}:${shopCode}:${bookingDate}`}))`);

      // Check existing non-cancelled token for customer + shop + booking_date (covers BOOKED, CONFIRMED, WAITING, SERVING, RESCHEDULED, MISSED, COMPLETED)
      const sameShopExisting = await findExistingCycleToken(tx, req.customer.id, shopCode, bookingDate);
      if (sameShopExisting) {
        return {
          duplicate: true,
          sameShop: true,
          existingToken: rowToTokenObject(sameShopExisting)
        };
      }

      // Also enforce existing rule: only one active token per customer per date across shops
      const activeOtherShop = await findExistingActiveDateToken(tx, req.customer.id, bookingDate);
      if (activeOtherShop) {
        return {
          duplicate: true,
          sameShop: activeOtherShop.shop_code === shopCode,
          existingToken: rowToTokenObject(activeOtherShop)
        };
      }

      // Lock the selected slot row to prevent overbooking
      const slotRes = await tx.execute(
        sql`SELECT id, code, shop_code, slot_date, label, capacity, booked, is_active FROM slots WHERE id = ${slotId} FOR UPDATE`
      );
      const slotRow = slotRes.rows[0];
      if (!slotRow || !slotRow.is_active) {
        return { errorStatus: 404, errorMessage: "Selected time slot is unavailable." };
      }
      if (slotRow.shop_code !== shopCode || slotRow.slot_date !== bookingDate) {
        return { errorStatus: 400, errorMessage: "Selected time slot does not match the chosen shop or date." };
      }
      if (Number(slotRow.booked) >= Number(slotRow.capacity)) {
        return {
          errorStatus: 409,
          errorMessage: "This time slot is now full. Please choose another available slot."
        };
      }

      // Validate requested ration items if provided
      const validatedItems = [];
      if (requestedRaw.length > 0) {
        const invIds = requestedRaw
          .map((item) => Number(item.inventoryId ?? item.id))
          .filter((id) => Number.isInteger(id) && id > 0);

        if (invIds.length > 0) {
          const invRows = await tx
            .select()
            .from(inventory)
            .where(and(inArray(inventory.id, invIds), eq(inventory.shopCode, shopCode), eq(inventory.isActive, true)));

          const invMap = new Map(invRows.map((i) => [i.id, i]));
          for (const entry of requestedRaw) {
            const id = Number(entry.inventoryId ?? entry.id);
            const qty = Math.max(1, Math.floor(Number(entry.qty ?? entry.quantity ?? 1)));
            const invItem = invMap.get(id);
            if (!invItem) continue;
            if (!isCardEligible(invItem.cardEligibility, req.customer.cardType)) {
              return {
                errorStatus: 400,
                errorMessage: `${invItem.name} is not eligible for ${req.customer.cardType} cardholders.`
              };
            }
            if (invItem.available <= 0) {
              return {
                errorStatus: 409,
                errorMessage: `${invItem.name} is currently out of stock at this shop.`
              };
            }
            const cappedQty = Math.min(qty, Math.max(1, invItem.quotaPerFamily));
            validatedItems.push({
              inventoryId: invItem.id,
              name: invItem.name,
              qty: cappedQty,
              unit: invItem.unit,
              unitPrice: Number(invItem.pricePerUnit)
            });
          }
        }
      }

      // Next queueOrder for the shop + date
      const maxOrderRes = await tx.execute(
        sql`SELECT COALESCE(MAX(queue_order), 0) AS max_order FROM tokens WHERE shop_code = ${shopCode} AND booking_date = ${bookingDate}`
      );
      const nextOrder = Number(maxOrderRes.rows[0]?.max_order || 0) + 1;
      const tokenNo = await generateUniqueTokenNumber(tx, shopCode, bookingDate);

      await tx.execute(sql`UPDATE slots SET booked = booked + 1 WHERE id = ${slotId}`);

      const [inserted] = await tx
        .insert(tokens)
        .values({
          tokenNo,
          customerId: req.customer.id,
          slotId,
          shopCode,
          bookingDate,
          slotLabel: String(slotRow.label),
          isAssisted: false,
          counter: nextOrder % 2 === 0 ? "Counter 2" : "Counter 1",
          status: "CONFIRMED",
          queueOrder: nextOrder,
          requestedItems: validatedItems
        })
        .returning();

      await createNotification(tx, {
        customerId: req.customer.id,
        tokenId: inserted.id,
        type: "BOOKING",
        title: `Token ${tokenNo} Confirmed`,
        message: `Your slot on ${bookingDate} (${slotRow.label}) at ${SHOP_BY_CODE.get(shopCode) || shopCode} is confirmed. Please arrive on time with your ration card.`
      });

      return { token: inserted };
    });

    if (result.duplicate) {
      const enriched = await buildEnrichedTokenResponse(result.existingToken);
      const msg = formatDuplicateTokenMessage(enriched, { isAdmin: false, sameShop: result.sameShop });
      return res.status(409).json({
        status: "duplicate",
        duplicate: true,
        error: msg,
        message: msg,
        token: enriched
      });
    }

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ error: result.errorMessage });
    }

    const q = await computeQueueForShopDate(shopCode, bookingDate);
    const qRow = q.tokens.find((r) => r.id === result.token.id);
    return res.status(201).json({
      status: "success",
      message: `Token ${result.token.tokenNo} booked successfully!`,
      token: {
        ...result.token,
        shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
        queuePosition: qRow?.queuePosition ?? 1,
        customersAhead: qRow?.customersAhead ?? 0,
        estWaitMinutes: qRow?.estWaitMinutes ?? 6
      }
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      try {
        const existingRow =
          (await findExistingCycleToken(db, req.customer.id, shopCode, bookingDate)) ||
          (await findExistingActiveDateToken(db, req.customer.id, bookingDate));
        if (existingRow) {
          const enriched = await buildEnrichedTokenResponse(rowToTokenObject(existingRow));
          const msg = formatDuplicateTokenMessage(enriched, {
            isAdmin: false,
            sameShop: enriched.shopCode === shopCode
          });
          return res.status(409).json({
            status: "duplicate",
            duplicate: true,
            error: msg,
            message: msg,
            token: enriched
          });
        }
      } catch (lookupErr) {
        console.error("Existing token lookup after 23505 failed:", lookupErr);
      }
      return res.status(409).json({
        status: "duplicate",
        duplicate: true,
        error: "You already have a token booked for this shop and date."
      });
    }
    console.error("Token booking failed:", error);
    return res.status(500).json({ error: "Unable to generate token right now. Please try again." });
  }
});

async function handleRescheduleToken(req, res, { isAdmin }) {
  const tokenId = Number(req.params.id);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const newSlotId = Number(body.slotId);
  const newShopCode = body.shopCode ? getSafeShopCode(body.shopCode) : null;
  const newBookingDate = body.bookingDate ? getSafeDate(body.bookingDate) : null;

  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    return res.status(400).json({ error: "Invalid token ID." });
  }
  if (!Number.isInteger(newSlotId) || newSlotId <= 0) {
    return res.status(400).json({ error: "Please select a valid new time slot." });
  }

  try {
    const result = await db.transaction(async (tx) => {
      const tkRes = await tx.execute(
        sql`SELECT * FROM tokens WHERE id = ${tokenId} FOR UPDATE`
      );
      const tk = tkRes.rows[0];
      if (!tk) {
        return { errorStatus: 404, errorMessage: "Token not found." };
      }
      if (!isAdmin && Number(tk.customer_id) !== req.customer.id) {
        return { errorStatus: 403, errorMessage: "Access denied. You can only reschedule your own tokens." };
      }
      if (!RESCHEDULABLE_STATUSES.includes(String(tk.status))) {
        return {
          errorStatus: 409,
          errorMessage: `Tokens with status ${tk.status} cannot be rescheduled.`
        };
      }
      if (Number(tk.slot_id) === newSlotId) {
        return { errorStatus: 400, errorMessage: "Please select a different slot than your current booking." };
      }

      // Lock old & new slots in ascending ID order to avoid deadlocks
      const lockIds = [Number(tk.slot_id), newSlotId].sort((a, b) => a - b);
      const lockedSlots = [];
      for (const sid of lockIds) {
        const sRes = await tx.execute(
          sql`SELECT id, shop_code, slot_date, label, capacity, booked, is_active FROM slots WHERE id = ${sid} FOR UPDATE`
        );
        if (sRes.rows[0]) lockedSlots.push(sRes.rows[0]);
      }

      const oldSlot = lockedSlots.find((s) => Number(s.id) === Number(tk.slot_id));
      const targetSlot = lockedSlots.find((s) => Number(s.id) === newSlotId);
      if (!targetSlot || !targetSlot.is_active) {
        return { errorStatus: 404, errorMessage: "Target slot is not available." };
      }
      if (newShopCode && targetSlot.shop_code !== newShopCode) {
        return { errorStatus: 400, errorMessage: "Target slot does not match the selected shop." };
      }
      if (newBookingDate && targetSlot.slot_date !== newBookingDate) {
        return { errorStatus: 400, errorMessage: "Target slot does not match the selected date." };
      }
      if (String(targetSlot.slot_date) < getTodayIsoDate()) {
        return { errorStatus: 400, errorMessage: "Cannot reschedule to a past date." };
      }
      if (Number(targetSlot.booked) >= Number(targetSlot.capacity)) {
        return { errorStatus: 409, errorMessage: "Selected new slot is full. Choose another slot." };
      }

      // Ensure customer doesn't collide with another non-cancelled token on the target shop+date or active token on target date
      if (tk.customer_id && (targetSlot.slot_date !== tk.booking_date || targetSlot.shop_code !== tk.shop_code)) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rs_tok_date:${tk.customer_id}:${targetSlot.slot_date}`}))`);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rs_tok_shop:${tk.customer_id}:${targetSlot.shop_code}:${targetSlot.slot_date}`}))`);

        const sameShopDup = await findExistingCycleToken(
          tx,
          Number(tk.customer_id),
          String(targetSlot.shop_code),
          String(targetSlot.slot_date),
          tokenId
        );
        if (sameShopDup) {
          const obj = rowToTokenObject(sameShopDup);
          return {
            errorStatus: 409,
            errorMessage: formatDuplicateTokenMessage(obj, { isAdmin, sameShop: true }),
            existingToken: obj
          };
        }

        if (targetSlot.slot_date !== tk.booking_date) {
          const activeDup = await findExistingActiveDateToken(
            tx,
            Number(tk.customer_id),
            String(targetSlot.slot_date),
            tokenId
          );
          if (activeDup) {
            const obj = rowToTokenObject(activeDup);
            return {
              errorStatus: 409,
              errorMessage: formatDuplicateTokenMessage(obj, { isAdmin, sameShop: false }),
              existingToken: obj
            };
          }
        }
      }

      // Release old slot only if token was previously holding capacity (not MISSED/CANCELLED)
      if (oldSlot && ACTIVE_TOKEN_STATUSES.includes(String(tk.status))) {
        await tx.execute(sql`UPDATE slots SET booked = GREATEST(0, booked - 1) WHERE id = ${oldSlot.id}`);
      }
      await tx.execute(sql`UPDATE slots SET booked = booked + 1 WHERE id = ${targetSlot.id}`);

      const maxOrderRes = await tx.execute(
        sql`SELECT COALESCE(MAX(queue_order), 0) AS max_order FROM tokens WHERE shop_code = ${targetSlot.shop_code} AND booking_date = ${targetSlot.slot_date}`
      );
      const nextOrder = Number(maxOrderRes.rows[0]?.max_order || 0) + 1;

      const [updated] = await tx
        .update(tokens)
        .set({
          slotId: Number(targetSlot.id),
          shopCode: String(targetSlot.shop_code),
          bookingDate: String(targetSlot.slot_date),
          slotLabel: String(targetSlot.label),
          status: "RESCHEDULED",
          queueOrder: nextOrder,
          graceUntil: null,
          notes: body.reason ? String(body.reason).slice(0, 250) : tk.notes
        })
        .where(eq(tokens.id, tokenId))
        .returning();

      if (tk.customer_id) {
        await createNotification(tx, {
          customerId: Number(tk.customer_id),
          tokenId: updated.id,
          type: "SLOT_CHANGE",
          title: `Token ${updated.tokenNo} Rescheduled`,
          message: `Your slot has been updated to ${updated.bookingDate} (${updated.slotLabel}) at ${SHOP_BY_CODE.get(updated.shopCode) || updated.shopCode}.`
        });
      }

      return { token: updated };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ error: result.errorMessage });
    }

    return res.status(200).json({
      status: "success",
      message: `Token ${result.token.tokenNo} rescheduled successfully.`,
      token: {
        ...result.token,
        shopName: SHOP_BY_CODE.get(result.token.shopCode) || result.token.shopCode
      }
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return res.status(409).json({ error: "Customer already has an active token on the selected date." });
    }
    console.error("Reschedule failed:", error);
    return res.status(500).json({ error: "Unable to reschedule token right now." });
  }
}

app.post("/api/customer/tokens/:id/reschedule", requireCustomerAuth, verifyCsrf, (req, res) =>
  handleRescheduleToken(req, res, { isAdmin: false })
);

app.post("/api/customer/tokens/:id/cancel", requireCustomerAuth, verifyCsrf, async (req, res) => {
  const tokenId = Number(req.params.id);
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    return res.status(400).json({ error: "Invalid token ID." });
  }

  try {
    const result = await db.transaction(async (tx) => {
      const tkRes = await tx.execute(sql`SELECT * FROM tokens WHERE id = ${tokenId} FOR UPDATE`);
      const tk = tkRes.rows[0];
      if (!tk) return { errorStatus: 404, errorMessage: "Token not found." };
      if (Number(tk.customer_id) !== req.customer.id) {
        return { errorStatus: 403, errorMessage: "Access denied. You can only cancel your own tokens." };
      }
      if (!CANCELLABLE_STATUSES.includes(String(tk.status))) {
        return {
          errorStatus: 409,
          errorMessage: `Tokens with status ${tk.status} cannot be cancelled.`
        };
      }

      const [updated] = await tx
        .update(tokens)
        .set({ status: "CANCELLED", graceUntil: null })
        .where(eq(tokens.id, tokenId))
        .returning();

      await tx.execute(sql`UPDATE slots SET booked = GREATEST(0, booked - 1) WHERE id = ${tk.slot_id}`);

      await createNotification(tx, {
        customerId: req.customer.id,
        tokenId: updated.id,
        type: "CANCELLED",
        title: `Token ${updated.tokenNo} Cancelled`,
        message: `Your token for ${updated.bookingDate} (${updated.slotLabel}) has been cancelled and the slot has been released.`
      });

      return { token: updated };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ error: result.errorMessage });
    }
    return res.status(200).json({
      status: "success",
      message: `Token ${result.token.tokenNo} cancelled and slot released.`,
      token: result.token
    });
  } catch (error) {
    console.error("Cancel token failed:", error);
    return res.status(500).json({ error: "Unable to cancel token right now." });
  }
});

// Phase 6: Customer Notifications
app.get("/api/customer/notifications", requireCustomerAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.customerId, req.customer.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return res.status(200).json({
      status: "success",
      unreadCount: rows.filter((n) => !n.isRead).length,
      notifications: rows
    });
  } catch (error) {
    console.error("Failed to fetch notifications:", error);
    return res.status(500).json({ error: "Unable to load notifications." });
  }
});

app.post("/api/customer/notifications/:id/read", requireCustomerAuth, verifyCsrf, async (req, res) => {
  const notifId = Number(req.params.id);
  if (!Number.isInteger(notifId) || notifId <= 0) {
    return res.status(400).json({ error: "Invalid notification ID." });
  }
  try {
    const rows = await db.select().from(notifications).where(eq(notifications.id, notifId)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: "Notification not found." });
    if (rows[0].customerId !== req.customer.id) {
      return res.status(403).json({ error: "Access denied." });
    }
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, notifId));
    return res.status(200).json({ status: "success" });
  } catch (error) {
    console.error("Mark notification read failed:", error);
    return res.status(500).json({ error: "Unable to update notification." });
  }
});

app.post("/api/customer/notifications/read-all", requireCustomerAuth, verifyCsrf, async (req, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.customerId, req.customer.id));
    return res.status(200).json({ status: "success" });
  } catch (error) {
    console.error("Mark all notifications read failed:", error);
    return res.status(500).json({ error: "Unable to update notifications." });
  }
});

// ── Phase 3, 4, 7, 8: Protected Admin APIs ───────────────────────────────
app.get("/api/admin/dashboard", requireAdminAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const rawShopParam = typeof req.query.shopCode === "string" ? req.query.shopCode.trim().toUpperCase() : "";
  const isAllShops = rawShopParam === "ALL";
  const operationalShopCode = getSafeShopCode(req.admin.shop) || SHOPS[0].code;
  const shopCode = isAllShops ? "ALL" : getSafeShopCode(req.query.shopCode || req.admin.shop);
  const date = getSafeDate(req.query.date);
  if (!shopCode || !date) {
    return res.status(400).json({ error: "Invalid shop code or date." });
  }

  try {
    await ensureShopSettingsAndSeed();

    if (isAllShops) {
      await Promise.all(SHOPS.map((s) => ensureSlotsForDate(s.code, date)));
      const [queueResults, custCountRes, slotRows, invRows, opsSettings] = await Promise.all([
        Promise.all(SHOPS.map((s) => computeQueueForShopDate(s.code, date))),
        db.select({ count: sql`count(*)::int` }).from(customers),
        db
          .select()
          .from(slots)
          .where(and(eq(slots.slotDate, date), eq(slots.isActive, true))),
        db
          .select()
          .from(inventory)
          .where(eq(inventory.isActive, true)),
        getShopSettings(operationalShopCode)
      ]);

      const totalSlotCapacity = slotRows.reduce((acc, s) => acc + s.capacity, 0);
      const totalSlotBooked = slotRows.reduce((acc, s) => acc + s.booked, 0);
      const lowStockCount = invRows.filter((i) => i.available > 0 && i.available <= i.lowThreshold).length;
      const outOfStockCount = invRows.filter((i) => i.available <= 0).length;
      const allServing = queueResults
        .flatMap((q) => q.serving.map((t) => ({ ...t, shopName: SHOP_BY_CODE.get(t.shopCode) || t.shopCode })))
        .sort((a, b) => a.shopCode.localeCompare(b.shopCode) || a.queueOrder - b.queueOrder || a.id - b.id);

      const todaysBookings = queueResults.reduce((acc, q) => acc + q.tokens.length, 0);
      const waitingCount = queueResults.reduce((acc, q) => acc + q.waitingCount, 0);
      const completedCount = queueResults.reduce((acc, q) => acc + q.completedCount, 0);
      const missedCount = queueResults.reduce((acc, q) => acc + q.missedCount, 0);
      const cancelledCount = queueResults.reduce((acc, q) => acc + q.cancelledCount, 0);

      return res.status(200).json({
        status: "success",
        shopCode: "ALL",
        shopName: "All Fair Price Shops",
        operationalShopCode,
        date,
        settings: opsSettings,
        kpis: {
          totalCustomers: Number(custCountRes[0]?.count || 0),
          todaysBookings,
          servingCount: allServing.length,
          waitingCount,
          completedCount,
          missedCount,
          cancelledCount,
          totalSlots: totalSlotCapacity,
          bookedSlots: totalSlotBooked,
          availableSlots: Math.max(0, totalSlotCapacity - totalSlotBooked),
          totalProducts: invRows.length,
          lowStockCount,
          outOfStockCount,
          otherShopBookingsCount: 0
        },
        nowServing: allServing[0] || null,
        serving: allServing
      });
    }

    await ensureSlotsForDate(shopCode, date);

    const [q, custCountRes, slotRows, invRows, otherCountRes] = await Promise.all([
      computeQueueForShopDate(shopCode, date),
      db.select({ count: sql`count(*)::int` }).from(customers),
      db
        .select()
        .from(slots)
        .where(and(eq(slots.shopCode, shopCode), eq(slots.slotDate, date), eq(slots.isActive, true))),
      db
        .select()
        .from(inventory)
        .where(and(eq(inventory.shopCode, shopCode), eq(inventory.isActive, true))),
      db
        .select({ count: sql`count(*)::int` })
        .from(tokens)
        .where(and(eq(tokens.bookingDate, date), sql`${tokens.shopCode} <> ${shopCode}`))
    ]);

    const totalSlotCapacity = slotRows.reduce((acc, s) => acc + s.capacity, 0);
    const totalSlotBooked = slotRows.reduce((acc, s) => acc + s.booked, 0);
    const lowStockCount = invRows.filter((i) => i.available > 0 && i.available <= i.lowThreshold).length;
    const outOfStockCount = invRows.filter((i) => i.available <= 0).length;

    return res.status(200).json({
      status: "success",
      shopCode,
      shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
      operationalShopCode: shopCode,
      date,
      settings: q.settings,
      kpis: {
        totalCustomers: Number(custCountRes[0]?.count || 0),
        todaysBookings: q.tokens.length,
        servingCount: q.serving.length,
        waitingCount: q.waitingCount,
        completedCount: q.completedCount,
        missedCount: q.missedCount,
        cancelledCount: q.cancelledCount,
        totalSlots: totalSlotCapacity,
        bookedSlots: totalSlotBooked,
        availableSlots: Math.max(0, totalSlotCapacity - totalSlotBooked),
        totalProducts: invRows.length,
        lowStockCount,
        outOfStockCount,
        otherShopBookingsCount: Number(otherCountRes[0]?.count || 0)
      },
      nowServing: q.serving[0] || null,
      serving: q.serving
    });
  } catch (error) {
    console.error("Admin dashboard failed:", error);
    return res.status(500).json({ error: "Unable to load admin dashboard metrics." });
  }
});

app.get("/api/admin/customers", requireAdminAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  try {
    const query = db
      .select({
        id: customers.id,
        name: customers.name,
        rationCard: customers.rationCard,
        cardType: customers.cardType,
        phone: customers.phone,
        members: customers.members,
        shop: customers.shop,
        role: customers.role,
        createdAt: customers.createdAt
      })
      .from(customers);

    const rows = search
      ? await query
          .where(
            or(
              ilike(customers.name, `%${search}%`),
              ilike(customers.rationCard, `%${search}%`),
              ilike(customers.phone, `%${search}%`)
            )
          )
          .orderBy(desc(customers.createdAt))
          .limit(100)
      : await query.orderBy(desc(customers.createdAt)).limit(100);

    return res.status(200).json({
      status: "success",
      customers: rows
    });
  } catch (error) {
    console.error("Admin customer list failed:", error);
    return res.status(500).json({ error: "Unable to load customers." });
  }
});

app.get("/api/admin/tokens", requireAdminAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const rawShopParam = typeof req.query.shopCode === "string" ? req.query.shopCode.trim().toUpperCase() : "";
  const isAllShops = rawShopParam === "ALL";
  const operationalShopCode = getSafeShopCode(req.admin.shop) || SHOPS[0].code;
  const shopCode = isAllShops ? "ALL" : getSafeShopCode(req.query.shopCode || req.admin.shop);
  const date = getSafeDate(req.query.date);
  const statusFilter = typeof req.query.status === "string" ? req.query.status.trim().toUpperCase() : "ALL";
  if (!shopCode || !date) {
    return res.status(400).json({ error: "Invalid shop code or date." });
  }

  try {
    let allTokens;
    let settings;
    if (isAllShops) {
      const [queueResults, opsSettings] = await Promise.all([
        Promise.all(SHOPS.map((s) => computeQueueForShopDate(s.code, date))),
        getShopSettings(operationalShopCode)
      ]);
      settings = opsSettings;
      const statusRank = (status) => {
        if (status === "SERVING") return 0;
        if (QUEUE_WAITING_STATUSES.includes(status)) return 1;
        return 2;
      };
      allTokens = queueResults
        .flatMap((q) => q.tokens.map((t) => ({ ...t, shopName: SHOP_BY_CODE.get(t.shopCode) || t.shopCode })))
        .sort(
          (a, b) =>
            statusRank(a.status) - statusRank(b.status) ||
            a.shopCode.localeCompare(b.shopCode) ||
            a.queueOrder - b.queueOrder ||
            a.id - b.id
        );
    } else {
      const q = await computeQueueForShopDate(shopCode, date);
      settings = q.settings;
      allTokens = q.tokens.map((t) => ({ ...t, shopName: SHOP_BY_CODE.get(t.shopCode) || t.shopCode }));
    }

    const filtered =
      statusFilter && statusFilter !== "ALL"
        ? statusFilter === "WAITING_ALL"
          ? allTokens.filter((t) => QUEUE_WAITING_STATUSES.includes(t.status))
          : allTokens.filter((t) => t.status === statusFilter)
        : allTokens;

    return res.status(200).json({
      status: "success",
      shopCode,
      date,
      settings,
      tokens: filtered
    });
  } catch (error) {
    console.error("Admin tokens list failed:", error);
    return res.status(500).json({ error: "Unable to load queue tokens." });
  }
});

// Phase 4: Admin-assisted / Walk-in Token Booking
app.post("/api/admin/tokens/assisted", requireAdminAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const shopCode = getSafeShopCode(body.shopCode || req.admin.shop);
  const bookingDate = getSafeDate(body.bookingDate || getTodayIsoDate());
  const slotId = Number(body.slotId);
  const linkedCustomerId = body.customerId ? Number(body.customerId) : null;
  const guestName = typeof body.name === "string" ? body.name.trim() : "";
  const guestCard = typeof body.rationCard === "string" ? body.rationCard.trim().toUpperCase() : "";
  const guestCardType = typeof body.cardType === "string" ? body.cardType.trim().toUpperCase() : "PHH";
  const guestPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 250) : "Officer-assisted walk-in booking";

  if (!shopCode || !bookingDate) {
    return res.status(400).json({ error: "Invalid shop or booking date." });
  }
  if (!Number.isInteger(slotId) || slotId <= 0) {
    return res.status(400).json({ error: "Please select an available time slot." });
  }
  if (!linkedCustomerId && (guestName.length < 2 || !guestCard)) {
    return res.status(400).json({ error: "Enter customer name and Ration Card number (or pick an existing customer)." });
  }
  if (!linkedCustomerId && !ALLOWED_CARD_TYPES.has(guestCardType)) {
    return res.status(400).json({ error: "Invalid ration card category." });
  }
  if (guestPhone && !/^\d{10}$/.test(guestPhone)) {
    return res.status(400).json({ error: "Phone number must be 10 digits if provided." });
  }

  try {
    await ensureShopSettingsAndSeed();
    await ensureSlotsForDate(shopCode, bookingDate);

    const result = await db.transaction(async (tx) => {
      let customerRecord = null;
      if (linkedCustomerId) {
        const cRows = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, linkedCustomerId))
          .limit(1);
        if (cRows.length === 0) {
          return { errorStatus: 404, errorMessage: "Selected registered customer not found." };
        }
        customerRecord = cRows[0];

        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rs_tok_date:${linkedCustomerId}:${bookingDate}`}))`);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rs_tok_shop:${linkedCustomerId}:${shopCode}:${bookingDate}`}))`);

        const sameShopExisting = await findExistingCycleToken(tx, linkedCustomerId, shopCode, bookingDate);
        if (sameShopExisting) {
          return {
            duplicate: true,
            sameShop: true,
            existingToken: rowToTokenObject(sameShopExisting)
          };
        }

        const activeOtherShop = await findExistingActiveDateToken(tx, linkedCustomerId, bookingDate);
        if (activeOtherShop) {
          return {
            duplicate: true,
            sameShop: activeOtherShop.shop_code === shopCode,
            existingToken: rowToTokenObject(activeOtherShop)
          };
        }
      }

      const slotRes = await tx.execute(
        sql`SELECT id, shop_code, slot_date, label, capacity, booked, is_active FROM slots WHERE id = ${slotId} FOR UPDATE`
      );
      const slotRow = slotRes.rows[0];
      if (!slotRow || !slotRow.is_active) {
        return { errorStatus: 404, errorMessage: "Selected time slot is unavailable." };
      }
      if (slotRow.shop_code !== shopCode || slotRow.slot_date !== bookingDate) {
        return { errorStatus: 400, errorMessage: "Slot does not match chosen shop or date." };
      }
      if (Number(slotRow.booked) >= Number(slotRow.capacity)) {
        return { errorStatus: 409, errorMessage: "Selected time slot is full." };
      }

      const maxOrderRes = await tx.execute(
        sql`SELECT COALESCE(MAX(queue_order), 0) AS max_order FROM tokens WHERE shop_code = ${shopCode} AND booking_date = ${bookingDate}`
      );
      const nextOrder = Number(maxOrderRes.rows[0]?.max_order || 0) + 1;
      const tokenNo = await generateUniqueTokenNumber(tx, shopCode, bookingDate);

      await tx.execute(sql`UPDATE slots SET booked = booked + 1 WHERE id = ${slotId}`);

      const [inserted] = await tx
        .insert(tokens)
        .values({
          tokenNo,
          customerId: customerRecord ? customerRecord.id : null,
          slotId,
          shopCode,
          bookingDate,
          slotLabel: String(slotRow.label),
          guestName: customerRecord ? null : guestName,
          guestCard: customerRecord ? null : guestCard,
          guestCardType: customerRecord ? null : guestCardType,
          guestPhone: customerRecord ? null : guestPhone || null,
          isAssisted: true,
          counter: nextOrder % 2 === 0 ? "Counter 2" : "Counter 1",
          status: "CONFIRMED",
          queueOrder: nextOrder,
          requestedItems: Array.isArray(body.requestedItems) ? body.requestedItems : [],
          notes
        })
        .returning();

      if (customerRecord) {
        await createNotification(tx, {
          customerId: customerRecord.id,
          tokenId: inserted.id,
          type: "BOOKING",
          title: `Assisted Token ${tokenNo} Issued`,
          message: `An officer booked token ${tokenNo} for you on ${bookingDate} (${slotRow.label}).`
        });
      }

      return {
        token: inserted,
        receipt: {
          tokenNo: inserted.tokenNo,
          customerName: customerRecord ? customerRecord.name : guestName,
          rationCard: customerRecord ? customerRecord.rationCard : guestCard,
          cardType: customerRecord ? customerRecord.cardType : guestCardType,
          shopCode,
          shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
          bookingDate,
          slotLabel: String(slotRow.label),
          counter: inserted.counter,
          status: inserted.status,
          issuedAt: inserted.issuedAt,
          issuedBy: req.admin.name,
          isAssisted: true
        }
      };
    });

    if (result.duplicate) {
      const enriched = await buildEnrichedTokenResponse(result.existingToken);
      const msg = formatDuplicateTokenMessage(enriched, { isAdmin: true, sameShop: result.sameShop });
      return res.status(409).json({
        status: "duplicate",
        duplicate: true,
        error: msg,
        message: msg,
        token: enriched
      });
    }

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ error: result.errorMessage });
    }

    return res.status(201).json({
      status: "success",
      message: `Assisted token ${result.token.tokenNo} created successfully.`,
      token: result.token,
      receipt: result.receipt
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      if (linkedCustomerId) {
        try {
          const existingRow =
            (await findExistingCycleToken(db, linkedCustomerId, shopCode, bookingDate)) ||
            (await findExistingActiveDateToken(db, linkedCustomerId, bookingDate));
          if (existingRow) {
            const enriched = await buildEnrichedTokenResponse(rowToTokenObject(existingRow));
            const msg = formatDuplicateTokenMessage(enriched, {
              isAdmin: true,
              sameShop: enriched.shopCode === shopCode
            });
            return res.status(409).json({
              status: "duplicate",
              duplicate: true,
              error: msg,
              message: msg,
              token: enriched
            });
          }
        } catch (lookupErr) {
          console.error("Assisted existing token lookup after 23505 failed:", lookupErr);
        }
      }
      return res.status(409).json({ error: "Customer already has a token for this shop and date." });
    }
    console.error("Assisted booking failed:", error);
    return res.status(500).json({ error: "Unable to create assisted booking." });
  }
});

// Phase 3: Auto-advance Queue (Call Next)
app.post("/api/admin/tokens/call-next", requireAdminAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const shopCode = getSafeShopCode(body.shopCode || req.admin.shop);
  const date = getSafeDate(body.date || getTodayIsoDate());
  const counter = typeof body.counter === "string" && body.counter.trim() ? body.counter.trim().slice(0, 32) : "Counter 1";
  const completeCurrent = body.completeCurrent !== false;

  if (!shopCode || !date) {
    return res.status(400).json({ error: "Invalid shop code or date." });
  }

  try {
    const settings = await getShopSettings(shopCode);
    if (settings.queuePaused) {
      return res.status(409).json({ error: "Queue is currently paused. Resume the queue before calling the next token." });
    }

    const result = await db.transaction(async (tx) => {
      if (completeCurrent) {
        const currentServing = await tx
          .select()
          .from(tokens)
          .where(and(eq(tokens.shopCode, shopCode), eq(tokens.bookingDate, date), eq(tokens.status, "SERVING")));

        for (const cur of currentServing) {
          await tx
            .update(tokens)
            .set({ status: "COMPLETED", completedAt: new Date(), graceUntil: null })
            .where(eq(tokens.id, cur.id));
          if (cur.customerId) {
            await createNotification(tx, {
              customerId: cur.customerId,
              tokenId: cur.id,
              type: "COMPLETED",
              title: `Token ${cur.tokenNo} Completed`,
              message: `Thank you for visiting ${SHOP_BY_CODE.get(shopCode) || shopCode}. Your queue turn is marked completed.`
            });
          }
        }
      }

      const waitingRows = await tx
        .select()
        .from(tokens)
        .where(
          and(
            eq(tokens.shopCode, shopCode),
            eq(tokens.bookingDate, date),
            inArray(tokens.status, [...QUEUE_WAITING_STATUSES])
          )
        )
        .orderBy(asc(tokens.queueOrder), asc(tokens.id));

      if (waitingRows.length === 0) {
        return { called: null, message: "No waiting tokens remaining in today's queue." };
      }

      const nextToken = waitingRows[0];
      const graceUntil = new Date(Date.now() + Math.max(5, settings.gracePeriodMinutes || 15) * 60 * 1000);

      const [updated] = await tx
        .update(tokens)
        .set({ status: "SERVING", counter, graceUntil })
        .where(eq(tokens.id, nextToken.id))
        .returning();

      if (nextToken.customerId) {
        await createNotification(tx, {
          customerId: nextToken.customerId,
          tokenId: nextToken.id,
          type: "YOUR_TURN",
          title: `Now Serving: ${nextToken.tokenNo}`,
          message: `Please proceed to ${counter} immediately. Grace period holds your slot until ${graceUntil.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}.`
        });
      }

      // Notify next 2 waiting customers that their turn is near
      const upcoming = waitingRows.slice(1, 3);
      for (let i = 0; i < upcoming.length; i++) {
        const up = upcoming[i];
        if (up.customerId) {
          await createNotification(tx, {
            customerId: up.customerId,
            tokenId: up.id,
            type: "TURN_NEAR",
            title: `Turn Approaching: ${up.tokenNo}`,
            message: `You are #${i + 1} next in line at ${SHOP_BY_CODE.get(shopCode) || shopCode}. Please stay near the counter.`
          });
        }
      }

      return {
        called: updated,
        message: `Now serving ${updated.tokenNo} at ${counter}.`
      };
    });

    return res.status(200).json({
      status: "success",
      ...result
    });
  } catch (error) {
    console.error("Call next failed:", error);
    return res.status(500).json({ error: "Unable to call the next token." });
  }
});

app.patch("/api/admin/tokens/:id/status", requireAdminAuth, verifyCsrf, async (req, res) => {
  const tokenId = Number(req.params.id);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const nextStatus = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
  const counter = typeof body.counter === "string" && body.counter.trim() ? body.counter.trim().slice(0, 32) : null;

  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    return res.status(400).json({ error: "Invalid token ID." });
  }
  if (!ALLOWED_STATUS_SET.has(nextStatus)) {
    return res.status(400).json({ error: "Invalid token status." });
  }

  try {
    const result = await db.transaction(async (tx) => {
      const tkRes = await tx.execute(sql`SELECT * FROM tokens WHERE id = ${tokenId} FOR UPDATE`);
      const tk = tkRes.rows[0];
      if (!tk) return { errorStatus: 404, errorMessage: "Token not found." };

      const prevStatus = String(tk.status);
      if (prevStatus === nextStatus) {
        return { token: tk };
      }

      const settingsRows = await tx
        .select()
        .from(shopSettings)
        .where(eq(shopSettings.shopCode, String(tk.shop_code)))
        .limit(1);
      const graceMins = settingsRows[0]?.gracePeriodMinutes || 15;

      const patch = { status: nextStatus };
      if (counter) patch.counter = counter;
      if (nextStatus === "SERVING") {
        patch.graceUntil = new Date(Date.now() + graceMins * 60 * 1000);
      } else {
        patch.graceUntil = null;
      }
      if (nextStatus === "COMPLETED") {
        patch.completedAt = new Date();
      }

      // Release slot if moving from an active status to MISSED or CANCELLED
      const releasingSlot =
        ACTIVE_TOKEN_STATUSES.includes(prevStatus) && (nextStatus === "MISSED" || nextStatus === "CANCELLED");
      if (releasingSlot) {
        await tx.execute(sql`UPDATE slots SET booked = GREATEST(0, booked - 1) WHERE id = ${tk.slot_id}`);
      }

      // Re-reserve slot if moving from MISSED/CANCELLED back to an active status
      const reReserving =
        (prevStatus === "MISSED" || prevStatus === "CANCELLED") && ACTIVE_TOKEN_STATUSES.includes(nextStatus);
      if (reReserving) {
        const sRes = await tx.execute(
          sql`SELECT id, capacity, booked FROM slots WHERE id = ${tk.slot_id} FOR UPDATE`
        );
        const sRow = sRes.rows[0];
        if (!sRow || Number(sRow.booked) >= Number(sRow.capacity)) {
          return { errorStatus: 409, errorMessage: "Cannot reactivate token because the slot is now full. Reschedule instead." };
        }
        await tx.execute(sql`UPDATE slots SET booked = booked + 1 WHERE id = ${tk.slot_id}`);
      }

      const [updated] = await tx
        .update(tokens)
        .set(patch)
        .where(eq(tokens.id, tokenId))
        .returning();

      if (tk.customer_id) {
        let title = `Token ${updated.tokenNo} Updated`;
        let message = `Your token status is now ${nextStatus}.`;
        if (nextStatus === "SERVING") {
          title = `Now Serving: ${updated.tokenNo}`;
          message = `Please proceed to ${updated.counter}. Your slot is held for ${graceMins} minutes.`;
        } else if (nextStatus === "MISSED") {
          title = `Missed Appointment: ${updated.tokenNo}`;
          message = `Your turn for ${updated.tokenNo} was missed and the slot has been released. You may reschedule from your dashboard.`;
        } else if (nextStatus === "CANCELLED") {
          title = `Token ${updated.tokenNo} Cancelled`;
          message = `Your token ${updated.tokenNo} was cancelled and the slot was released.`;
        } else if (nextStatus === "COMPLETED") {
          title = `Token ${updated.tokenNo} Completed`;
          message = `Your ration visit for token ${updated.tokenNo} is marked completed.`;
        }
        await createNotification(tx, {
          customerId: Number(tk.customer_id),
          tokenId: updated.id,
          type: nextStatus === "MISSED" ? "MISSED" : nextStatus,
          title,
          message
        });
      }

      return { token: updated };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ error: result.errorMessage });
    }
    return res.status(200).json({
      status: "success",
      message: `Token status updated to ${nextStatus}.`,
      token: result.token
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return res.status(409).json({ error: "Customer already has another active token on this date." });
    }
    console.error("Status update failed:", error);
    return res.status(500).json({ error: "Unable to update token status." });
  }
});

app.post("/api/admin/tokens/:id/reschedule", requireAdminAuth, verifyCsrf, (req, res) =>
  handleRescheduleToken(req, res, { isAdmin: true })
);

app.patch("/api/admin/queue/settings", requireAdminAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const shopCode = getSafeShopCode(body.shopCode || req.admin.shop);
  if (!shopCode) return res.status(400).json({ error: "Invalid shop code." });

  try {
    const current = await getShopSettings(shopCode);
    const nextPaused = typeof body.queuePaused === "boolean" ? body.queuePaused : current.queuePaused;
    const nextGrace =
      body.gracePeriodMinutes !== undefined
        ? Math.max(5, Math.min(60, Math.floor(Number(body.gracePeriodMinutes))))
        : current.gracePeriodMinutes;
    const nextAvg =
      body.avgServiceMinutes !== undefined
        ? Math.max(2, Math.min(30, Math.floor(Number(body.avgServiceMinutes))))
        : current.avgServiceMinutes;
    const nextCounters =
      body.activeCounters !== undefined
        ? Math.max(1, Math.min(10, Math.floor(Number(body.activeCounters))))
        : current.activeCounters;
    const delayMessage = typeof body.delayMessage === "string" ? body.delayMessage.trim().slice(0, 240) : "";

    const [updated] = await db
      .update(shopSettings)
      .set({
        queuePaused: nextPaused,
        gracePeriodMinutes: nextGrace,
        avgServiceMinutes: nextAvg,
        activeCounters: nextCounters,
        updatedAt: new Date()
      })
      .where(eq(shopSettings.shopCode, shopCode))
      .returning();

    // Notify active waiting customers if queue paused or explicit delay alert sent
    if ((!current.queuePaused && nextPaused) || delayMessage) {
      const today = getTodayIsoDate();
      const waitingTokens = await db
        .select({ id: tokens.id, customerId: tokens.customerId, tokenNo: tokens.tokenNo })
        .from(tokens)
        .where(
          and(
            eq(tokens.shopCode, shopCode),
            eq(tokens.bookingDate, today),
            inArray(tokens.status, [...QUEUE_WAITING_STATUSES])
          )
        );
      const alertText =
        delayMessage ||
        `Queue at ${SHOP_BY_CODE.get(shopCode) || shopCode} is temporarily paused by the officer. Please watch live updates.`;
      for (const wt of waitingTokens) {
        if (wt.customerId) {
          await createNotification(db, {
            customerId: wt.customerId,
            tokenId: wt.id,
            type: "DELAY",
            title: nextPaused ? "Queue Temporarily Paused" : "Queue Delay Update",
            message: alertText
          });
        }
      }
    }

    return res.status(200).json({
      status: "success",
      message: nextPaused ? "Queue paused and waiting citizens notified." : "Queue settings updated.",
      settings: updated
    });
  } catch (error) {
    console.error("Queue settings update failed:", error);
    return res.status(500).json({ error: "Unable to update queue settings." });
  }
});

// Slot Management
app.get("/api/admin/slots", requireAdminAuth, async (req, res) => {
  const shopCode = getSafeShopCode(req.query.shopCode || req.admin.shop);
  const date = getSafeDate(req.query.date);
  if (!shopCode || !date) return res.status(400).json({ error: "Invalid shop code or date." });

  try {
    await ensureShopSettingsAndSeed();
    await ensureSlotsForDate(shopCode, date);
    const rows = await db
      .select()
      .from(slots)
      .where(and(eq(slots.shopCode, shopCode), eq(slots.slotDate, date)))
      .orderBy(asc(slots.startTime));

    return res.status(200).json({
      status: "success",
      shopCode,
      date,
      slots: rows.map((s) => ({
        ...s,
        remaining: Math.max(0, s.capacity - s.booked)
      }))
    });
  } catch (error) {
    console.error("Admin slots fetch failed:", error);
    return res.status(500).json({ error: "Unable to load slots." });
  }
});

app.post("/api/admin/slots", requireAdminAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const shopCode = getSafeShopCode(body.shopCode || req.admin.shop);
  const slotDate = getSafeDate(body.slotDate || getTodayIsoDate());
  const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
  const endTime = typeof body.endTime === "string" ? body.endTime.trim() : "";
  const capacity = Math.floor(Number(body.capacity));

  if (!shopCode || !slotDate) return res.status(400).json({ error: "Invalid shop or date." });
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
    return res.status(400).json({ error: "Enter valid start and end times (HH:MM) with end time after start time." });
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
    return res.status(400).json({ error: "Slot capacity must be between 1 and 200." });
  }

  try {
    const label = body.label?.trim() || formatSlotTimeToLabel(startTime, endTime);
    const code = `${shopCode}-${slotDate}-${startTime.replace(":", "")}`;
    const [inserted] = await db
      .insert(slots)
      .values({
        code,
        shopCode,
        slotDate,
        startTime,
        endTime,
        label,
        capacity,
        booked: 0,
        isActive: true
      })
      .returning();

    return res.status(201).json({
      status: "success",
      message: "Time slot created successfully.",
      slot: inserted
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return res.status(409).json({ error: "A slot starting at this time already exists for this shop and date." });
    }
    console.error("Create slot failed:", error);
    return res.status(500).json({ error: "Unable to create slot." });
  }
});

app.patch("/api/admin/slots/:id", requireAdminAuth, verifyCsrf, async (req, res) => {
  const slotId = Number(req.params.id);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (!Number.isInteger(slotId) || slotId <= 0) return res.status(400).json({ error: "Invalid slot ID." });

  try {
    const rows = await db.select().from(slots).where(eq(slots.id, slotId)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: "Slot not found." });
    const current = rows[0];

    const patch = {};
    if (body.capacity !== undefined) {
      const cap = Math.floor(Number(body.capacity));
      if (!Number.isInteger(cap) || cap < current.booked || cap > 200) {
        return res.status(400).json({
          error: `Capacity must be between already booked count (${current.booked}) and 200.`
        });
      }
      patch.capacity = cap;
    }
    if (typeof body.isActive === "boolean") {
      patch.isActive = body.isActive;
    }
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: "No valid changes provided." });
    }

    const [updated] = await db.update(slots).set(patch).where(eq(slots.id, slotId)).returning();
    return res.status(200).json({
      status: "success",
      message: "Slot updated.",
      slot: updated
    });
  } catch (error) {
    console.error("Update slot failed:", error);
    return res.status(500).json({ error: "Unable to update slot." });
  }
});

// Phase 7: Inventory Management & Atomic Ration Distribution
app.get("/api/admin/inventory", requireAdminAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const shopCode = getSafeShopCode(req.query.shopCode || req.admin.shop);
  if (!shopCode) return res.status(400).json({ error: "Invalid shop code." });

  try {
    await ensureShopSettingsAndSeed();
    const rows = await db
      .select()
      .from(inventory)
      .where(eq(inventory.shopCode, shopCode))
      .orderBy(asc(inventory.category), asc(inventory.name));

    return res.status(200).json({
      status: "success",
      shopCode,
      items: rows.map((item) => {
        const st = getStockStatus(item.available, item.lowThreshold);
        return {
          ...item,
          pricePerUnit: Number(item.pricePerUnit),
          statusKey: st.key,
          statusLabel: st.label
        };
      })
    });
  } catch (error) {
    console.error("Admin inventory fetch failed:", error);
    return res.status(500).json({ error: "Unable to load inventory." });
  }
});

app.post("/api/admin/inventory", requireAdminAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const shopCode = getSafeShopCode(body.shopCode || req.admin.shop);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "Essentials";
  const unit = typeof body.unit === "string" ? body.unit.trim() : "kg";
  const available = Math.floor(Number(body.available));
  const capacity = Math.floor(Number(body.capacity));
  const lowThreshold = Math.floor(Number(body.lowThreshold ?? 20));
  const pricePerUnit = Number(body.pricePerUnit ?? 0);
  const quotaPerFamily = Math.floor(Number(body.quotaPerFamily ?? 1));
  const cardEligibility = typeof body.cardEligibility === "string" ? body.cardEligibility.trim() : "All Cards";
  const icon = typeof body.icon === "string" && body.icon.trim() ? body.icon.trim().slice(0, 8) : "📦";

  if (!shopCode || name.length < 2) {
    return res.status(400).json({ error: "Valid shop code and product name are required." });
  }
  if (!Number.isInteger(available) || available < 0) {
    return res.status(400).json({ error: "Available stock cannot be negative." });
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity < available) {
    return res.status(400).json({ error: "Capacity must be a positive number greater than or equal to available stock." });
  }
  if (!Number.isInteger(lowThreshold) || lowThreshold < 0) {
    return res.status(400).json({ error: "Low stock threshold cannot be negative." });
  }
  if (Number.isNaN(pricePerUnit) || pricePerUnit < 0) {
    return res.status(400).json({ error: "Price per unit cannot be negative." });
  }
  if (!Number.isInteger(quotaPerFamily) || quotaPerFamily < 1) {
    return res.status(400).json({ error: "Quota per family must be at least 1." });
  }

  try {
    const slug = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").slice(0, 20);
    const sku = `${shopCode}-${slug}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
    const [inserted] = await db
      .insert(inventory)
      .values({
        shopCode,
        sku,
        name,
        category,
        unit,
        available,
        capacity,
        lowThreshold,
        pricePerUnit: pricePerUnit.toFixed(2),
        quotaPerFamily,
        cardEligibility,
        icon,
        isActive: true,
        restockedAt: new Date()
      })
      .returning();

    return res.status(201).json({
      status: "success",
      message: `${inserted.name} added to inventory.`,
      item: { ...inserted, pricePerUnit: Number(inserted.pricePerUnit) }
    });
  } catch (error) {
    console.error("Create inventory item failed:", error);
    return res.status(500).json({ error: "Unable to add inventory product." });
  }
});

app.patch("/api/admin/inventory/:id", requireAdminAuth, verifyCsrf, async (req, res) => {
  const itemId = Number(req.params.id);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (!Number.isInteger(itemId) || itemId <= 0) return res.status(400).json({ error: "Invalid product ID." });

  try {
    const rows = await db.select().from(inventory).where(eq(inventory.id, itemId)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: "Product not found." });
    const current = rows[0];

    const patch = { restockedAt: new Date() };
    if (body.available !== undefined) {
      const val = Math.floor(Number(body.available));
      if (!Number.isInteger(val) || val < 0) {
        return res.status(400).json({ error: "Available stock cannot be negative." });
      }
      patch.available = val;
    }
    if (body.capacity !== undefined) {
      const val = Math.floor(Number(body.capacity));
      if (!Number.isInteger(val) || val < 1) {
        return res.status(400).json({ error: "Capacity must be at least 1." });
      }
      patch.capacity = val;
    }
    if (body.lowThreshold !== undefined) {
      const val = Math.floor(Number(body.lowThreshold));
      if (!Number.isInteger(val) || val < 0) {
        return res.status(400).json({ error: "Low stock threshold cannot be negative." });
      }
      patch.lowThreshold = val;
    }
    if (body.pricePerUnit !== undefined) {
      const val = Number(body.pricePerUnit);
      if (Number.isNaN(val) || val < 0) {
        return res.status(400).json({ error: "Price cannot be negative." });
      }
      patch.pricePerUnit = val.toFixed(2);
    }
    if (body.quotaPerFamily !== undefined) {
      const val = Math.floor(Number(body.quotaPerFamily));
      if (!Number.isInteger(val) || val < 1) {
        return res.status(400).json({ error: "Quota must be at least 1." });
      }
      patch.quotaPerFamily = val;
    }
    if (typeof body.cardEligibility === "string" && body.cardEligibility.trim()) {
      patch.cardEligibility = body.cardEligibility.trim().slice(0, 80);
    }
    if (typeof body.isActive === "boolean") {
      patch.isActive = body.isActive;
    }

    const nextAvailable = patch.available ?? current.available;
    const nextCapacity = patch.capacity ?? current.capacity;
    if (nextAvailable > nextCapacity) {
      patch.capacity = nextAvailable;
    }

    const [updated] = await db.update(inventory).set(patch).where(eq(inventory.id, itemId)).returning();
    return res.status(200).json({
      status: "success",
      message: `${updated.name} updated.`,
      item: { ...updated, pricePerUnit: Number(updated.pricePerUnit) }
    });
  } catch (error) {
    console.error("Update inventory failed:", error);
    return res.status(500).json({ error: "Unable to update product stock." });
  }
});

// Atomic Ration Distribution Transaction (Never allows negative stock or partial decrement)
app.post("/api/admin/distribute", requireAdminAuth, verifyCsrf, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const tokenId = Number(body.tokenId);
  const rawItems = Array.isArray(body.items) ? body.items : null;
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 250) : "";

  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    return res.status(400).json({ error: "Valid token ID is required for distribution." });
  }

  try {
    const result = await db.transaction(async (tx) => {
      const tkRes = await tx.execute(sql`SELECT * FROM tokens WHERE id = ${tokenId} FOR UPDATE`);
      const tk = tkRes.rows[0];
      if (!tk) return { errorStatus: 404, errorMessage: "Token not found." };
      if (tk.distributed_at) {
        return { errorStatus: 409, errorMessage: "Ration has already been distributed for this token." };
      }
      if (tk.status === "CANCELLED" || tk.status === "MISSED") {
        return { errorStatus: 409, errorMessage: `Cannot distribute rations for a ${tk.status} token.` };
      }

      const itemsToProcess =
        rawItems && rawItems.length > 0
          ? rawItems
          : Array.isArray(tk.requested_items)
          ? tk.requested_items.map((it) => ({ inventoryId: it.inventoryId, quantity: it.qty }))
          : [];

      if (itemsToProcess.length === 0) {
        return { errorStatus: 400, errorMessage: "Please select at least one ration item and quantity to distribute." };
      }

      const normalizedMap = new Map();
      for (const entry of itemsToProcess) {
        const invId = Number(entry.inventoryId ?? entry.id);
        const qty = Math.floor(Number(entry.quantity ?? entry.qty));
        if (!Number.isInteger(invId) || invId <= 0 || !Number.isInteger(qty) || qty <= 0) {
          return { errorStatus: 400, errorMessage: "Each distributed item must have a valid product and positive quantity." };
        }
        normalizedMap.set(invId, (normalizedMap.get(invId) || 0) + qty);
      }

      // Lock all inventory rows in sorted ID order to prevent deadlocks
      const sortedIds = [...normalizedMap.keys()].sort((a, b) => a - b);
      const lockedInv = new Map();
      for (const invId of sortedIds) {
        const invRes = await tx.execute(
          sql`SELECT id, shop_code, name, unit, available, price_per_unit FROM inventory WHERE id = ${invId} FOR UPDATE`
        );
        const row = invRes.rows[0];
        if (!row) {
          return { errorStatus: 404, errorMessage: `Product ID ${invId} not found.` };
        }
        if (String(row.shop_code) !== String(tk.shop_code)) {
          return { errorStatus: 400, errorMessage: `${row.name} belongs to a different Fair Price Shop.` };
        }
        const needed = normalizedMap.get(invId);
        if (Number(row.available) < needed) {
          return {
            errorStatus: 409,
            errorMessage: `Insufficient stock for ${row.name}. Available: ${row.available} ${row.unit}, requested: ${needed} ${row.unit}. No stock was deducted.`
          };
        }
        lockedInv.set(invId, row);
      }

      const createdTxns = [];
      let grandTotal = 0;
      const summaryParts = [];
      for (const invId of sortedIds) {
        const invRow = lockedInv.get(invId);
        const qty = normalizedMap.get(invId);
        const unitPrice = Number(invRow.price_per_unit);
        const lineTotal = unitPrice * qty;
        grandTotal += lineTotal;

        await tx.execute(
          sql`UPDATE inventory SET available = available - ${qty} WHERE id = ${invId} AND available >= ${qty}`
        );

        const [txnRow] = await tx
          .insert(transactions)
          .values({
            tokenId,
            customerId: tk.customer_id ? Number(tk.customer_id) : null,
            inventoryId: invId,
            distributedByAdminId: req.admin.id,
            quantity: qty,
            unitPrice: unitPrice.toFixed(2),
            totalAmount: lineTotal.toFixed(2),
            notes: notes || null
          })
          .returning();

        createdTxns.push({
          ...txnRow,
          itemName: invRow.name,
          unit: invRow.unit,
          unitPrice,
          totalAmount: lineTotal
        });
        summaryParts.push(`${invRow.name} (${qty} ${invRow.unit})`);
      }

      const now = new Date();
      const [updatedToken] = await tx
        .update(tokens)
        .set({
          status: "COMPLETED",
          completedAt: tk.completed_at ? new Date(tk.completed_at) : now,
          distributedAt: now,
          graceUntil: null
        })
        .where(eq(tokens.id, tokenId))
        .returning();

      if (tk.customer_id) {
        await createNotification(tx, {
          customerId: Number(tk.customer_id),
          tokenId,
          type: "DISTRIBUTION",
          title: `Ration Distributed (${tk.token_no})`,
          message: `Distributed: ${summaryParts.join(", ")}. Total subsidized amount: ₹${grandTotal.toFixed(2)}.`
        });
      }

      return {
        token: updatedToken,
        transactions: createdTxns,
        totalAmount: grandTotal
      };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ error: result.errorMessage });
    }

    return res.status(200).json({
      status: "success",
      message: `Ration distributed successfully for token ${result.token.tokenNo}.`,
      ...result
    });
  } catch (error) {
    console.error("Distribution failed:", error);
    return res.status(500).json({ error: "Unable to record ration distribution right now." });
  }
});

app.get("/api/admin/transactions", requireAdminAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const shopCode = getSafeShopCode(req.query.shopCode || req.admin.shop);
  const date = req.query.date ? getSafeDate(req.query.date) : null;
  if (!shopCode) return res.status(400).json({ error: "Invalid shop code." });

  try {
    const conditions = [eq(tokens.shopCode, shopCode)];
    if (date) conditions.push(eq(tokens.bookingDate, date));

    const rows = await db
      .select({
        id: transactions.id,
        tokenId: transactions.tokenId,
        tokenNo: tokens.tokenNo,
        bookingDate: tokens.bookingDate,
        customerName: customers.name,
        guestName: tokens.guestName,
        customerCard: customers.rationCard,
        guestCard: tokens.guestCard,
        itemName: inventory.name,
        unit: inventory.unit,
        quantity: transactions.quantity,
        unitPrice: transactions.unitPrice,
        totalAmount: transactions.totalAmount,
        distributedBy: admins.name,
        notes: transactions.notes,
        createdAt: transactions.createdAt
      })
      .from(transactions)
      .innerJoin(tokens, eq(transactions.tokenId, tokens.id))
      .innerJoin(inventory, eq(transactions.inventoryId, inventory.id))
      .leftJoin(customers, eq(transactions.customerId, customers.id))
      .leftJoin(admins, eq(transactions.distributedByAdminId, admins.id))
      .where(and(...conditions))
      .orderBy(desc(transactions.createdAt))
      .limit(150);

    return res.status(200).json({
      status: "success",
      transactions: rows.map((r) => ({
        ...r,
        displayCustomer: r.customerName || r.guestName || "Walk-In Citizen",
        displayCard: r.customerCard || r.guestCard || "—",
        unitPrice: Number(r.unitPrice),
        totalAmount: Number(r.totalAmount)
      }))
    });
  } catch (error) {
    console.error("Transactions list failed:", error);
    return res.status(500).json({ error: "Unable to load distribution history." });
  }
});

// Phase 8: Daily Reports
app.get("/api/admin/reports/daily", requireAdminAuth, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const shopCode = getSafeShopCode(req.query.shopCode || req.admin.shop);
  const date = getSafeDate(req.query.date);
  if (!shopCode || !date) return res.status(400).json({ error: "Invalid shop code or date." });

  try {
    const [q, txnRows, invRows] = await Promise.all([
      computeQueueForShopDate(shopCode, date),
      db
        .select({
          itemName: inventory.name,
          unit: inventory.unit,
          quantity: transactions.quantity,
          totalAmount: transactions.totalAmount
        })
        .from(transactions)
        .innerJoin(tokens, eq(transactions.tokenId, tokens.id))
        .innerJoin(inventory, eq(transactions.inventoryId, inventory.id))
        .where(and(eq(tokens.shopCode, shopCode), eq(tokens.bookingDate, date))),
      db
        .select()
        .from(inventory)
        .where(and(eq(inventory.shopCode, shopCode), eq(inventory.isActive, true)))
    ]);

    const itemTotals = new Map();
    let totalRevenue = 0;
    for (const row of txnRows) {
      totalRevenue += Number(row.totalAmount);
      const prev = itemTotals.get(row.itemName) || { name: row.itemName, unit: row.unit, qty: 0, amount: 0 };
      prev.qty += Number(row.quantity);
      prev.amount += Number(row.totalAmount);
      itemTotals.set(row.itemName, prev);
    }

    return res.status(200).json({
      status: "success",
      report: {
        shopCode,
        shopName: SHOP_BY_CODE.get(shopCode) || shopCode,
        date,
        generatedAt: new Date().toISOString(),
        tokens: {
          total: q.tokens.length,
          selfBooked: q.tokens.filter((t) => !t.isAssisted).length,
          assisted: q.tokens.filter((t) => t.isAssisted).length,
          serving: q.serving.length,
          waiting: q.waitingCount,
          completed: q.completedCount,
          missed: q.missedCount,
          cancelled: q.cancelledCount
        },
        distribution: {
          transactionLines: txnRows.length,
          totalAmount: totalRevenue,
          byItem: [...itemTotals.values()]
        },
        alerts: invRows
          .filter((i) => i.available <= i.lowThreshold)
          .map((i) => ({
            id: i.id,
            name: i.name,
            available: i.available,
            unit: i.unit,
            lowThreshold: i.lowThreshold,
            statusLabel: i.available <= 0 ? "Out of Stock" : "Low Stock"
          }))
      }
    });
  } catch (error) {
    console.error("Daily report failed:", error);
    return res.status(500).json({ error: "Unable to generate daily report." });
  }
});

// ── Static Pages & Server-Side Admin Protection ──────────────────────────
const PUBLIC_HTML_PAGES = new Set([
  "index.html",
  "queue.html",
  "stock.html",
  "token.html",
  "login.html",
  "register.html",
  "customer-dashboard.html",
  "admin-login.html"
]);

// Server-side protected admin dashboard (verifies rs_admin_session in PostgreSQL)
app.get("/admin-dashboard.html", async (req, res) => {
  try {
    const active = await getAdminSessionFromRequest(req);
    if (!active) {
      clearAdminCookie(res);
      return res.redirect(302, "/admin-login.html");
    }
    res.setHeader("Cache-Control", "no-store");
    return res.sendFile(path.join(__dirname, "admin-dashboard.html"));
  } catch (error) {
    console.error("Admin dashboard gate error:", error);
    return res.redirect(302, "/admin-login.html");
  }
});

app.use("/css", express.static(path.join(__dirname, "css")));
app.use("/js", express.static(path.join(__dirname, "js")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/:page", (req, res, next) => {
  const page = req.params.page;
  if (PUBLIC_HTML_PAGES.has(page)) {
    if (page === "admin-login.html") {
      res.setHeader("Cache-Control", "no-store");
    }
    return res.sendFile(path.join(__dirname, page));
  }
  return next();
});

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "API route not found" });
  }
  return res.status(404).sendFile(path.join(__dirname, "index.html"));
});

async function bootstrapEnvAdminFromEnv() {
  const envAdminId = process.env.ADMIN_ID ? process.env.ADMIN_ID.trim().toUpperCase() : "";
  const envAdminPassword = process.env.ADMIN_PASSWORD || "";
  if (!envAdminId || !envAdminPassword) return;
  try {
    const passwordHash = await hashPassword(envAdminPassword);
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(72839104)`);
      const existing = await tx.select({ id: admins.id }).from(admins).limit(1);
      if (existing.length > 0) return;
      await tx.insert(admins).values({
        adminId: envAdminId,
        name: "FPS Officer",
        shop: SHOPS[0].name,
        passwordHash,
        role: "admin"
      });
    });
    console.log("Initial admin account bootstrap verified.");
  } catch (error) {
    console.error("Initial admin env bootstrap skipped:", error?.message || "database unavailable");
  }
}

const server = app.listen(PORT, HOST, () => {
  console.log(`RationShaathi running at http://${HOST}:${PORT}`);
  bootstrapEnvAdminFromEnv();
});

let isShuttingDown = false;
async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`${signal} received — shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error("Forced shutdown after timeout.");
    process.exit(1);
  }, 10000);
  forceTimer.unref?.();

  server.close(async () => {
    try {
      if (pool) {
        await pool.end();
      }
    } catch (error) {
      console.error("Error closing PostgreSQL pool:", error?.message || "unknown error");
    } finally {
      clearTimeout(forceTimer);
      process.exit(0);
    }
  });
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
