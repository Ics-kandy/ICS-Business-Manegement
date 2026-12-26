// Public endpoint: GET /api/receipts/share/[token]
// No login required. Only the intended PDF is returned; the token is the
// sole capability. Invalid, expired or revoked tokens return 404 and no
// customer/record data is exposed in any response from this endpoint.
export async function onRequest({ request, env, params }) {
  const notFound = () => new Response(
    JSON.stringify({ success: false, error: "Link not found or expired." }),
    { status: 404, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }
  );
  if (request.method !== "GET") return notFound();
  if (!env.DB) return notFound();
  const token = String(params?.token || "");
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return notFound();
  let row;
  try {
    row = await env.DB.prepare(
      "SELECT pdf_data, expires_at, revoked_at FROM receipt_shares WHERE token = ? LIMIT 1"
    ).bind(token).first();
  } catch {
    return notFound();
  }
  if (!row || row.revoked_at) return notFound();
  if (row.expires_at && String(row.expires_at) <= new Date().toISOString()) return notFound();
  const pdf = row.pdf_data instanceof Uint8Array
    ? row.pdf_data
    : new Uint8Array(row.pdf_data);
  return new Response(pdf, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="collection-receipt.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
