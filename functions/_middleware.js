import { getCookie, verifySession } from "./api/auth/_session.js";

// Only the login/auth endpoints are public. All HTML pages and application APIs
// require a valid server-side session, including pages added in future updates.
const PUBLIC_AUTH_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/session"
]);

function noStore(response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store, no-cache, must-revalidate, max-age=0");
  headers.set("Pragma", "no-cache");
  headers.set("Vary", "Cookie");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Login page and its static resources remain accessible without a session.
  if (path === "/login.html" || path === "/login" || PUBLIC_AUTH_PATHS.has(path)) {
    return next();
  }

  // Protect the site root, every HTML document (including direct URL access),
  // and every application API endpoint. CSS, JS, images and other static assets
  // remain public so authenticated pages can load normally.
  const isHtmlPage = path === "/" || path.toLowerCase().endsWith(".html");
  const isApi = path.startsWith("/api/");
  if (!isHtmlPage && !isApi) return next();

  const token = getCookie(request);
  const session = await verifySession(token, env.SESSION_SECRET);
  if (!session) {
    if (isApi) {
      return new Response(JSON.stringify({
        success: false,
        error: "Unauthorized. Please log in.",
        redirect: "/login.html"
      }), {
        status: 401,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }
    return Response.redirect(new URL("/login.html", url.origin), 302);
  }

  // Prevent browsers/proxies from reusing a protected page after logout.
  return noStore(await next());
}
