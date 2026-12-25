const encoder = new TextEncoder();
const COOKIE_NAME = "__Host-inet_session";
export const LEGACY_COOKIE_NAME = "inet_session";
const MAX_AGE = 60 * 60 * 8;

function base64url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function decodeBase64url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function getKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function createSession(username, secret, role) {
  const jti = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, "0")).join("");
  const claims = { sub: username, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + MAX_AGE, jti };
  if (role) claims.role = role;
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const key = await getKey(secret);
  const signature = base64url(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return `${payload}.${signature}`;
}
export async function verifySession(token, secret) {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const key = await getKey(secret);
    const valid = await crypto.subtle.verify("HMAC", key, decodeBase64url(parts[1]), encoder.encode(parts[0]));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64url(parts[0])));
    if (!payload.sub || !Number.isInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    if (!payload.jti) return null; // pre-policy tokens (no jti) are rejected
    return { username: payload.sub, role: payload.role || null, expiresAt: payload.exp, issuedAt: Number.isInteger(payload.iat) ? payload.iat : null, jti: payload.jti };
  } catch { return null; }
}
export function getCookie(request, name = COOKIE_NAME) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map(x => x.trim()).find(x => x.startsWith(`${name}=`));
  return item ? item.slice(name.length + 1) : "";
}
export function sessionCookie(token) {
  // Browser-session cookie (no Max-Age/Expires): it ends when the
  // browser session ends, so a fresh launch requires a fresh login.
  // The token itself still carries an absolute 8h expiry claim.
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}
export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
export function clearLegacySessionCookie() {
  return `${LEGACY_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
export async function hashSessionToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(String(token || "")));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
export async function isSessionRevoked(token, DB) {
  if (!token) return false;
  // Fail closed: ANY database error (missing table, locked DB,
  // connection failure) propagates to the caller. A failed check must
  // never be interpreted as proof that the session is not revoked.
  if (!DB) throw new Error("Session revocation store unavailable: D1 binding missing");
  const hash = await hashSessionToken(token);
  const row = await DB.prepare("SELECT token_hash FROM revoked_sessions WHERE token_hash = ? LIMIT 1").bind(hash).first();
  return !!row;
}
export async function revokeSession(token, DB, username) {
  const hash = await hashSessionToken(token);
  let expiresAt = null;
  try {
    const parts = String(token).split(".");
    if (parts.length === 2) {
      const payload = JSON.parse(new TextDecoder().decode(decodeBase64url(parts[0])));
      if (Number.isInteger(payload.exp)) expiresAt = payload.exp;
    }
  } catch {}
  await DB.prepare("INSERT OR IGNORE INTO revoked_sessions (token_hash, username, expires_at) VALUES (?, ?, ?)").bind(hash, username || null, expiresAt).run();
}
