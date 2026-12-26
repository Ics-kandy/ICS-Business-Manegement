const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequest(context) {
  const { request, env } = context;
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing. Add it in Cloudflare Pages Settings > Functions > D1 database bindings." }, 500);

  if (request.method === "GET") {
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim();
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 100), 1), 250);
    try {
      let result;
      if (q) {
        const like = `%${q}%`;
        result = await env.DB.prepare(`SELECT id, customer_code, customer_name, contact_number, second_phone, nic, business_type, subcategory, brand, model, serial_number, created_at FROM customers WHERE customer_code LIKE ? OR customer_name LIKE ? OR contact_number LIKE ? OR second_phone LIKE ? OR nic LIKE ? OR serial_number LIKE ? ORDER BY id DESC LIMIT ?`)
          .bind(like, like, like, like, like, like, limit).all();
      } else {
        result = await env.DB.prepare(`SELECT id, customer_code, customer_name, contact_number, second_phone, nic, business_type, subcategory, brand, model, serial_number, created_at FROM customers ORDER BY id DESC LIMIT ?`).bind(limit).all();
      }
      const customers = result.results || [];
      if (customers.length) {
        try {
          const ids = customers.map(c => c.id);
          const marks = ids.map(() => "?").join(",");
          const deviceRows = await env.DB.prepare(`SELECT id, customer_id, brand, device_type, model, serial_number, created_at FROM customer_devices WHERE customer_id IN (${marks}) ORDER BY id ASC`).bind(...ids).all();
          const byCustomer = new Map();
          for (const device of (deviceRows.results || [])) {
            if (!byCustomer.has(device.customer_id)) byCustomer.set(device.customer_id, []);
            byCustomer.get(device.customer_id).push(device);
          }
          for (const customer of customers) customer.devices = byCustomer.get(customer.id) || [];
        } catch { for (const customer of customers) customer.devices = []; }
      }
      const countRow = await env.DB.prepare("SELECT COUNT(*) AS total FROM customers").first();
      return json({ customers, total: countRow?.total || 0 });
    } catch (error) { return json({ error: "Could not load customers.", detail: error.message }, 500); }
  }

  if (request.method === "POST") {
    let data;
    try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
    const name = String(data.customerName || "").trim();
    const phone = String(data.contactNumber || "").trim();
    const type = String(data.businessType || "").trim();
    const sub = String(data.subcategory || "").trim();
    if (!name || !phone || !type || !sub) return json({ error: "Customer name, contact number, business type and service are required." }, 400);
    const nic = String(data.nic || "").trim();
    const phoneDigits = value => String(value || "").replace(/\D/g, "");
    try {
      // Strict duplicate prevention: block registration if ANY one of the
      // customer's name, phone number, or NIC already exists.
      const existingRows = await env.DB.prepare(
        "SELECT id, customer_code, customer_name, contact_number, nic FROM customers"
      ).all();
      const normalizeName = value => String(value || "").trim().toLocaleLowerCase();
      const normalizePhone = value => String(value || "").replace(/\\D/g, "");
      const normalizeNic = value => String(value || "").replace(/\\s+/g, "").toUpperCase();
      const duplicate = (existingRows.results || []).find(row =>
        normalizeName(row.customer_name) === normalizeName(name) ||
        (normalizePhone(phone) && normalizePhone(row.contact_number) === normalizePhone(phone)) ||
        (normalizeNic(nic) && normalizeNic(row.nic) === normalizeNic(nic))
      );
      if (duplicate) {
        const matched = [];
        if (normalizeName(duplicate.customer_name) === normalizeName(name)) matched.push("Customer Name");
        if (normalizePhone(phone) && normalizePhone(duplicate.contact_number) === normalizePhone(phone)) matched.push("Phone Number");
        if (normalizeNic(nic) && normalizeNic(duplicate.nic) === normalizeNic(nic)) matched.push("NIC Number");
        return json({
          error: "This customer was already added. A matching Customer Name, Phone Number, or NIC already exists.",
          duplicate,
          matchedFields: matched
        }, 409);
      }
      let accessoryInput = data.accessories;
      if (!Array.isArray(accessoryInput)) {
        try {
          const notes = JSON.parse(String(data.otherServiceNotes || "{}"));
          accessoryInput = notes?.type === "repair_device" ? notes.accessories : [];
        } catch { accessoryInput = []; }
      }
      const seenAccessories = new Set();
      const accessories = (Array.isArray(accessoryInput) ? accessoryInput : [])
        .map(x => String(x ?? "").trim().slice(0, 100))
        .filter(x => {
          const key = x.toLocaleLowerCase();
          if (!key || seenAccessories.has(key)) return false;
          seenAccessories.add(key);
          return true;
        })
        .slice(0, 50);
      const result = await env.DB.prepare(`INSERT INTO customers (
        customer_name, contact_number, second_phone, nic, business_type, subcategory,
        product_type, brand, model, serial_number, service_location, service_date,
        service_description, service_notes, starlink_serial, router_serial, starlink_plan,
        starlink_date, starlink_address, starlink_description, accessories_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(name, phone, data.secondPhone || null, data.nic || null, type, sub,
          data.productType || null, data.brand || null, data.model || null, data.serial || null,
          data.serviceLocation || null, data.serviceDate || null, data.serviceDescription || null,
          data.otherServiceNotes || null, data.starlinkSerial || null, data.routerSerial || null,
          data.starlinkPlan || null, data.starlinkDate || null, data.starlinkAddress || null,
          data.starlinkDescription || null, JSON.stringify(accessories)).run();
      const id = result.meta.last_row_id;
      const code = `CUS-${String(id).padStart(6, "0")}`;
      await env.DB.prepare("UPDATE customers SET customer_code = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(code, id).run();
      const customer = await env.DB.prepare("SELECT * FROM customers WHERE id = ?").bind(id).first();
      return json({ success: true, customer }, 201);
    } catch (error) { return json({ error: "Could not save customer.", detail: error.message }, 500); }
  }

  return json({ error: "Method not allowed." }, 405);
}
