const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const key = String(params.id || "");
  let data; try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const brand = String(data.brand || "").trim();
  const deviceType = String(data.deviceType || "").trim();
  const model = String(data.model || "").trim();
  const serial = String(data.serialNumber || "").trim();
  if (!brand && !deviceType && !model && !serial) return json({ error: "Enter at least one device detail." }, 400);
  try {
    const customer = await env.DB.prepare("SELECT id FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(key, key).first();
    if (!customer) return json({ error: "Customer not found." }, 404);
    await env.DB.prepare("INSERT INTO customer_devices (customer_id, brand, device_type, model, serial_number) VALUES (?, ?, ?, ?, ?)").bind(customer.id, brand || null, deviceType || null, model || null, serial || null).run();
    return json({ success: true, message: "Device added." }, 201);
  } catch (error) { return json({ error: "Could not add device. Apply customer-devices-migration.sql first if this table is missing.", detail: error.message }, 500); }
}
