import { clearSessionCookie } from "./_session.js";

export async function onRequestPost() {
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": clearSessionCookie(),
      "X-Content-Type-Options": "nosniff"
    }
  });
}
