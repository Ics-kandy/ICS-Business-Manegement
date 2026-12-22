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
 // Offline sync idempotency: a queued mutation retried after an
 // interrupted connection replays its first stored response instead
 // of executing again, so duplicates are never created in D1.
 const method = request.method.toUpperCase();
 const idemKey = request.headers.get("X-Idempotency-Key");
 if (isApi && env.DB && idemKey && ["POST", "PUT", "DELETE"].includes(method)) {
   // Atomic claim-first protocol: insert a placeholder row (status 0)
   // under the PRIMARY KEY. Exactly one concurrent request wins the
   // claim and executes; others either replay the completed response
   // or are told the request is already in progress. If claiming or
   // storing fails for ANY database reason, protection is reported as
   // unavailable in the response header — never silently claimed.
   let protectionUnavailable = false;
   let claimed = false;
   const withIdemHeader = (resp, value) => {
     const headers = new Headers(resp.headers);
     headers.set("X-INET-Idempotency", value);
     return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
   };
   try {
     await env.DB.prepare("INSERT INTO offline_sync_keys (sync_key, endpoint, status, body) VALUES (?, ?, 0, '')").bind(idemKey, path).run();
     claimed = true;
   } catch (claimError) {
     const claimMsg = String(claimError?.message || "");
     if (/UNIQUE|constraint/i.test(claimMsg)) {
       let replayRow = null;
       for (let attempt = 0; attempt < 25 && !replayRow && !protectionUnavailable; attempt++) {
         let existing = null;
         try { existing = await env.DB.prepare("SELECT status, body FROM offline_sync_keys WHERE sync_key = ? LIMIT 1").bind(idemKey).first(); }
         catch { protectionUnavailable = true; break; }
         if (existing && Number(existing.status) > 0) { replayRow = existing; break; }
         await new Promise(resolve => setTimeout(resolve, 200));
       }
       if (replayRow) return new Response(replayRow.body, { status: replayRow.status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-INET-Idempotency": "replayed" } });
       if (!protectionUnavailable) {
         return new Response(JSON.stringify({ success: false, error: "A request with this idempotency key is already in progress. Please retry shortly." }), { status: 409, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-INET-Idempotency": "in-progress" } });
       }
       // protectionUnavailable: fall through and execute without claiming protection
     } else {
       protectionUnavailable = true;
     }
   }
   const resp = noStore(await next());
   if (claimed) {
     if (resp.status < 500) {
       try {
         const text = await resp.clone().text();
         await env.DB.prepare("UPDATE offline_sync_keys SET status = ?, body = ? WHERE sync_key = ?").bind(resp.status, text, idemKey).run();
         return withIdemHeader(resp, "active");
       } catch { protectionUnavailable = true; }
     } else {
       // Server error: release the claim so a genuine retry can execute again.
       try { await env.DB.prepare("DELETE FROM offline_sync_keys WHERE sync_key = ? AND status = 0").bind(idemKey).run(); } catch { protectionUnavailable = true; }
     }
   }
   if (protectionUnavailable) return withIdemHeader(resp, "unavailable-migration-required");
   return resp;
 }
 return noStore(await next());
}
