const crypto = require("node:crypto");

const sessions = new Map();
const MAX_SESSIONS = 5_000;

function ttlMilliseconds() {
  const raw = process.env.SESSION_TTL_HOURS || "12";
  const hours = Number(raw);
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
    throw new Error("SESSION_TTL_HOURS debe ser un entero entre 1 y 720.");
  }
  return hours * 60 * 60 * 1000;
}

function validateConfiguration() {
  ttlMilliseconds();
}

function removeExpired(now = Date.now()) {
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
}

function createSession(userId) {
  const now = Date.now();
  removeExpired(now);
  if (sessions.size >= MAX_SESSIONS) {
    const error = new Error("Se alcanzó el límite temporal de sesiones. Inténtalo más tarde.");
    error.status = 503;
    throw error;
  }

  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId, expiresAt: now + ttlMilliseconds() });
  return token;
}

function findSession(token) {
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function revokeSession(token) {
  sessions.delete(token);
}

module.exports = { createSession, findSession, revokeSession, validateConfiguration };
