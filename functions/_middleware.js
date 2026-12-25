import { getCookie, verifySession } from "./api/auth/_session.js";


const SPA_ROUTES = new Map([
 ["/dashboard", "dashboard"], ["/customers", "customers"],
 ["/customer-registration", "registration"], ["/quotations", "quotations"],
 ["/invoices", "invoices"], ["/inventory", "inventory"]
]);

const PUBLIC_PATHS = new Set(["/", "/index.html", "/login.html", "/login", "/api/auth/login", "/api/auth/logout", "/api/auth/session"]);
function noStore(response) { const h=new Headers(response.headers); h.set("Cache-Control","private, no-store, no-cache, must-revalidate, max-age=0"); h.set("Pragma","no-cache"); h.set("Vary","Cookie"); return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h}); }
export async function onRequest({request,env,next}) {
 const url=new URL(request.url), path=url.pathname;
 const spaView=SPA_ROUTES.get(path);
 if(spaView) return Response.redirect(new URL("/#"+spaView,url.origin),302);
 if(PUBLIC_PATHS.has(path)) return next();
 const isHtml=path.toLowerCase().endsWith(".html"), isApi=path.startsWith("/api/");
 if(!isHtml&&!isApi) return next();
 const session=await verifySession(getCookie(request),env.SESSION_SECRET);
 if(!session){ if(isApi) return new Response(JSON.stringify({success:false,error:"Unauthorized. Please log in.",redirect:"/"}),{status:401,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}}); return Response.redirect(new URL("/",url.origin),302); }
 return noStore(await next());
}
