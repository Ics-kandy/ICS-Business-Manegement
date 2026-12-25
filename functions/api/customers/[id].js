const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  const id = String(params.id || "");
  try {
    if (request.method === "GET") {
      const customer = await env.DB.prepare("SELECT * FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(id, id).first();
      if (!customer) return json({ error: "Customer not found." }, 404);
      try { customer.accessories = JSON.parse(customer.accessories_json || "[]"); } catch { customer.accessories = []; }
      try {
        const devices = await env.DB.prepare("SELECT id, brand, device_type, model, serial_number, job_status, created_at FROM customer_devices WHERE customer_id = ? ORDER BY id ASC").bind(customer.id).all();
        customer.devices = devices.results || [];
      } catch { customer.devices = []; }
      return json({ customer });
    }
    if (request.method === "PUT") {
      let data; try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
      const name = String(data.customerName || "").trim();
      const phone = String(data.contactNumber || "").trim();
      const nic = String(data.nic || "").trim();
      if (!name || !phone) return json({ error: "Customer name and phone number are required." }, 400);
      const current = await env.DB.prepare("SELECT id FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(id, id).first();
      if (!current) return json({ error: "Customer not found." }, 404);
      const phoneDigits = value => String(value || "").replace(/\D/g, "");
      const duplicate = await env.DB.prepare(`SELECT customer_code, customer_name, contact_number, nic FROM customers WHERE id <> ? AND (
        lower(trim(customer_name)) = lower(?) OR
        replace(replace(replace(replace(replace(trim(contact_number), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') = ? OR
        (? <> '' AND upper(trim(nic)) = upper(?))) LIMIT 1`).bind(current.id, name, phoneDigits(phone), nic, nic).first();
      if (duplicate) return json({ error: "This customer was already added", duplicate }, 409);
      await env.DB.prepare("UPDATE customers SET customer_name = ?, contact_number = ?, nic = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(name, phone, nic || null, current.id).run();
      const customer = await env.DB.prepare("SELECT * FROM customers WHERE id = ?").bind(current.id).first();
      return json({ success: true, customer });
    }
    return json({ error: "Method not allowed." }, 405);
  } catch (error) { return json({ error: "Could not process customer request.", detail: error.message }, 500); }
}
