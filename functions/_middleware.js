import { getCookie, verifySession } from "./api/auth/_session.js";


const SPA_ROUTES = new Map([
 ["/dashboard", "dashboard"], ["/customers", "customers"],
 ["/customer-registration", "registration"], ["/quotations", "quotations"],
 ["/invoices", "invoices"], ["/inventory", "inventory"],
 ["/home-expenses", "home-expenses"]
]);

const PUBLIC_PATHS = new Set(["/", "/index.html", "/login.html", "/login", "/api/auth/login", "/api/auth/logout", "/api/auth/session"]);
function noStore(response) { const h=new Headers(response.headers); h.set("Cache-Control","private, no-store, no-cache, must-revalidate, max-age=0"); h.set("Pragma","no-cache"); h.set("Vary","Cookie"); return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h}); }
function apiError(message, status) {
  return new Response(JSON.stringify({ success: false, error: message }), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
// Resolve the caller's role fresh from D1 on every API request (role claims in
// old session tokens are not trusted). Pre-migration databases have no role
// columns: the legacy owner account is treated as an active Operator.
async function loadApiUserRole(env, username) {
  try {
    const row = await env.DB.prepare(
      "SELECT role, is_active FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(username).first();
    if (!row) return null;
    return {
      role: ["operator", "admin", "assistant"].includes(row.role) ? row.role : "assistant",
      isActive: Number(row.is_active ?? 1) === 1
    };
  } catch (e) {
    if (/role|is_active|no such column/i.test(String(e?.message || ""))) {
      return { role: "operator", isActive: true };
    }
    throw e;
  }
}
// Returns a Response when the request must be denied, otherwise null.
async function checkApiRole(request, env, session, path) {
  let user;
  try { user = await loadApiUserRole(env, session.username); }
  catch { return apiError("Could not verify user permissions.", 500); }
  if (!user || !user.isActive) return apiError("Unauthorized. Please log in.", 401);
  if (user.role === "operator") return null;
  const method = request.method.toUpperCase();
  if (user.role === "admin") {
    // View-only: reads allowed, every write denied (logout is a public path).
    return method === "GET" ? null : apiError("Admin access is view-only.", 403);
  }
  // Assistant: customer registration, job status changes and new quotations.
  if (method === "GET") {
    if (path.startsWith("/api/users") || path.startsWith("/api/home-expenses") || path.startsWith("/api/inventory")) {
      return apiError("This module is not available for the Assistant role.", 403);
    }
    return null;
  }
  if (path === "/api/customers" && method === "POST") return null;
  if (path === "/api/receipts/share" && method === "POST") return null;
  if (path === "/api/receipts/share/revoke" && method === "POST") return null;
  if (/^\/api\/customers\/[^/]+\/devices$/.test(path) && (method === "POST" || method === "PUT")) return null;
  if (/^\/api\/customers\/[^/]+$/.test(path) && method === "PUT") return null;
  if (path === "/api/documents" && method === "POST") {
    try {
      const data = await request.clone().json();
      if (String(data?.documentType || "").toUpperCase() === "QUOTATION") return null;
    } catch { /* fall through to deny */ }
    return apiError("Assistants can create quotations only.", 403);
  }
  return apiError("This action is not available for the Assistant role.", 403);
}
export async function onRequest({request,env,next}) {
 const url=new URL(request.url), path=url.pathname;
 const spaView=SPA_ROUTES.get(path);
 if(spaView) return Response.redirect(new URL("/#"+spaView,url.origin),302);
 if(PUBLIC_PATHS.has(path)) return next();
 if(path.startsWith("/api/receipts/share/") && request.method.toUpperCase() === "GET") return next();
 const isHtml=path.toLowerCase().endsWith(".html"), isApi=path.startsWith("/api/");
 if(!isHtml&&!isApi) return next();
 const session=await verifySession(getCookie(request),env.SESSION_SECRET);
 if(!session){ if(isApi) return new Response(JSON.stringify({success:false,error:"Unauthorized. Please log in.",redirect:"/"}),{status:401,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}}); return Response.redirect(new URL("/",url.origin),302); }
 if(isApi){ const denied = await checkApiRole(request, env, session, path); if(denied) return denied; }
 return noStore(await next());
}
