const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (!["POST", "PUT"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
  const key = String(params.id || "");
  let data; try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const brand = String(data.brand || "").trim();
  const deviceType = String(data.deviceType || "").trim();
  const model = String(data.model || "").trim();
  const serial = String(data.serialNumber || "").trim();
  const allowedStatuses = ["Pending", "Customer not received", "Completed / Done"];
  const jobStatus = data.jobStatus == null ? null : String(data.jobStatus);
  if (jobStatus !== null && !allowedStatuses.includes(jobStatus)) return json({ error: "Invalid job status." }, 400);
  if (!brand && !deviceType && !model && !serial && jobStatus === null) return json({ error: "Enter at least one device detail." }, 400);
  try {
    const customer = await env.DB.prepare("SELECT id FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(key, key).first();
    if (!customer) return json({ error: "Customer not found." }, 404);
    if (request.method === "PUT") {
      const deviceId = Number(data.deviceId);
      if (!Number.isInteger(deviceId) || deviceId < 1) return json({ error: "A valid device ID is required." }, 400);
      const existing = await env.DB.prepare("SELECT id FROM customer_devices WHERE id = ? AND customer_id = ?").bind(deviceId, customer.id).first();
      if (!existing) return json({ error: "Device not found for this customer." }, 404);
      if (jobStatus !== null) {
        await env.DB.prepare("UPDATE customer_devices SET brand = ?, device_type = ?, model = ?, serial_number = ?, job_status = ? WHERE id = ? AND customer_id = ?").bind(brand || null, deviceType || null, model || null, serial || null, jobStatus, deviceId, customer.id).run();
      } else {
        await env.DB.prepare("UPDATE customer_devices SET brand = ?, device_type = ?, model = ?, serial_number = ? WHERE id = ? AND customer_id = ?").bind(brand || null, deviceType || null, model || null, serial || null, deviceId, customer.id).run();
      }
      return json({ success: true, message: "Device updated." });
    }
    await env.DB.prepare("INSERT INTO customer_devices (customer_id, brand, device_type, model, serial_number) VALUES (?, ?, ?, ?, ?)").bind(customer.id, brand || null, deviceType || null, model || null, serial || null).run();
    return json({ success: true, message: "Device added." }, 201);
  } catch (error) { return json({ error: "Could not save device. Apply customer-devices-migration.sql first if this table is missing.", detail: error.message }, 500); }
}
