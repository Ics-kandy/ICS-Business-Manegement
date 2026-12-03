import { getCookie, verifySession } from "./api/auth/_session.js";

const PUBLIC_FILES = new Set([
  "/", "/index.html", "/login.html", "/login.css", "/login.js", "/inet-logo.png",
  "/favicon.ico"
]);
const PROTECTED_FILES = new Set([
  "/dashboard.html", "/customers.html", "/customer-registration.html",
  "/quotations.html", "/invoices.html"
]);

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/api/auth/login") || path.startsWith("/api/auth/logout") || path.startsWith("/api/auth/session")) return next();
  if (PUBLIC_FILES.has(path)) return next();

  const isApi = path.startsWith("/api/");
  const isProtectedPage = PROTECTED_FILES.has(path);
  if (!isApi && !isProtectedPage) return next();

  const session = await verifySession(getCookie(request), env.SESSION_SECRET);
  if (session) return next();
  if (isApi) return new Response(JSON.stringify({ error: "Unauthorized. Please log in." }), {
    status: 401, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
  return Response.redirect(new URL("/login.html", url.origin), 302);
}
