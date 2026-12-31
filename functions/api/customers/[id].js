import { loadCurrentUser } from "../users.js";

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
      } catch (e) {
        if (/job_status|no such column/i.test(String(e?.message || ""))) {
          try {
            const fallback = await env.DB.prepare("SELECT id, brand, device_type, model, serial_number, created_at FROM customer_devices WHERE customer_id = ? ORDER BY id ASC").bind(customer.id).all();
            customer.devices = (fallback.results || []).map(d => ({ ...d, job_status: d.job_status || "Pending" }));
          } catch { customer.devices = []; }
        } else { customer.devices = []; }
      }
      return json({ customer });
    }
    if (request.method === "DELETE") {
      // Operator-only customer deletion. Linked devices, documents and
      // receipt shares are checked first; nothing is cascade-deleted.
      let actor = null;
      try { actor = await loadCurrentUser(request, env); } catch { actor = null; }
      if (!actor || !actor.isActive) return json({ error: "Unauthorized. Please log in." }, 401);
      if (actor.role !== "operator") return json({ error: "Only an Operator can delete customers." }, 403);
      const customer = await env.DB.prepare("SELECT id, customer_code, customer_name FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(id, id).first();
      if (!customer) return json({ error: "Customer not found." }, 404);
      const countOf = async (sql, ...binds) => {
        try { const row = await env.DB.prepare(sql).bind(...binds).first(); return Number(row?.total || 0); }
        catch (e) { if (/no such table/i.test(String(e?.message || ""))) return 0; throw e; }
      };
      const devices = await countOf("SELECT COUNT(*) AS total FROM customer_devices WHERE customer_id = ?", customer.id);
      const documents = await countOf("SELECT COUNT(*) AS total FROM business_documents WHERE customer_id = ? OR customer_code = ?", customer.id, customer.customer_code);
      const receiptShares = await countOf("SELECT COUNT(*) AS total FROM receipt_shares WHERE receipt_ref = ?", customer.customer_code);
      const counts = { devices, documents, receiptShares };
      if (devices > 0 || documents > 0 || receiptShares > 0) {
        return json({ error: "Cannot delete this customer because linked records exist.", counts }, 409);
      }
      await env.DB.prepare("DELETE FROM customers WHERE id = ?").bind(customer.id).run();
      return json({ success: true, deletedCustomer: { id: customer.id, customer_code: customer.customer_code, customer_name: customer.customer_name } });
    }
    if (request.method === "PUT") {
      let data; try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
      const name = String(data.customerName || "").trim();
      const phone = String(data.contactNumber || "").trim();
      const nic = String(data.nic || "").trim();
      if (!name || !phone) return json({ error: "Customer name and phone number are required." }, 400);
      const current = await env.DB.prepare("SELECT id, customer_name, contact_number, second_phone, business_type, subcategory, nic FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(id, id).first();
      if (!current) return json({ error: "Customer not found." }, 404);
      const phoneDigits = value => String(value || "").replace(/\D/g, "");
      const normalizeName = value => String(value || "").trim().toLocaleLowerCase();
      const normalizeNic = value => String(value || "").replace(/\s+/g, "").toUpperCase();
      // Duplicate validation on EDIT applies only to fields that actually
      // changed, and always excludes this customer (id <> current.id).
      // Unchanged name/phone/NIC values already stored on this record can
      // therefore never block a save, even if another historical record
      // happens to share a name, phone number or NIC. A changed value is
      // still rejected when it belongs to a different existing customer.
      const changedFields = [], clauses = [], binds = [current.id];
      if (normalizeName(name) !== normalizeName(current.customer_name)) {
        changedFields.push("Customer Name");
        clauses.push("lower(trim(customer_name)) = lower(?)");
        binds.push(name);
      }
      if (phoneDigits(phone) && phoneDigits(phone) !== phoneDigits(current.contact_number)) {
        changedFields.push("Phone Number");
        clauses.push("replace(replace(replace(replace(replace(trim(contact_number), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') = ?");
        binds.push(phoneDigits(phone));
      }
      if (nic && normalizeNic(nic) !== normalizeNic(current.nic)) {
        changedFields.push("NIC Number");
        clauses.push("upper(trim(nic)) = upper(?)");
        binds.push(nic);
      }
      let duplicate = null;
      if (clauses.length) {
        duplicate = await env.DB.prepare(
          `SELECT customer_code, customer_name, contact_number, nic FROM customers WHERE id <> ? AND (${clauses.join(" OR ")}) LIMIT 1`
        ).bind(...binds).first();
      }
      if (duplicate) {
        const hit = [];
        if (changedFields.includes("Customer Name") && normalizeName(duplicate.customer_name) === normalizeName(name)) hit.push("Customer Name");
        if (changedFields.includes("Phone Number") && phoneDigits(duplicate.contact_number) === phoneDigits(phone)) hit.push("Phone Number");
        if (changedFields.includes("NIC Number") && normalizeNic(duplicate.nic) === normalizeNic(nic)) hit.push("NIC Number");
        const message = hit.includes("Phone Number")
          ? "This phone number already belongs to another customer."
          : hit.includes("NIC Number")
            ? "This NIC number already belongs to another customer."
            : hit.includes("Customer Name")
              ? "Another customer already has this customer name."
              : "This customer was already added";
        return json({ error: message, duplicate, matchedFields: hit }, 409);
      }
      // Assistant role: customer personal details are read-only. Assistants
      // may still update job-related accessories (handled below) but any
      // change to name, phone or NIC is rejected server-side.
      let actor = null;
      try { actor = await loadCurrentUser(request, env); } catch { actor = null; }
      if (actor?.role === "assistant") {
        const personalChanged =
          normalizeName(name) !== normalizeName(current.customer_name) ||
          phoneDigits(phone) !== phoneDigits(current.contact_number) ||
          normalizeNic(nic) !== normalizeNic(current.nic);
        if (personalChanged) return json({ error: "Assistants cannot change customer personal details." }, 403);
      }
      if (data.businessType !== undefined && !String(data.businessType || "").trim()) return json({ error: "Business type is required." }, 400);
      if (data.subcategory !== undefined && !String(data.subcategory || "").trim()) return json({ error: "Service / Subcategory is required." }, 400);
      const secondPhoneVal = data.secondPhone !== undefined ? (String(data.secondPhone || "").trim().slice(0, 30) || null) : (current.second_phone ?? null);
      const businessTypeVal = data.businessType !== undefined ? String(data.businessType || "").trim().slice(0, 100) : (current.business_type ?? null);
      const subcategoryVal = data.subcategory !== undefined ? String(data.subcategory || "").trim().slice(0, 100) : (current.subcategory ?? null);
      if (Array.isArray(data.accessories)) {
        // Accessories edit: normalize (trim, de-dupe case-insensitively, cap)
        // and update both accessories_json and the accessories list inside
        // service_notes so receipts (which read service_notes) stay correct.
        // Other service_notes keys are preserved. Omitting `accessories`
        // in the payload leaves both columns untouched (backward compatible).
        const seen = new Set();
        const accessories = data.accessories
          .map(x => String(x ?? "").trim().slice(0, 100))
          .filter(x => { const k = x.toLocaleLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; })
          .slice(0, 50);
        const currentRow = await env.DB.prepare("SELECT service_notes FROM customers WHERE id = ?").bind(current.id).first();
        let notes = {};
        try { const parsed = JSON.parse(currentRow?.service_notes || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) notes = parsed; } catch {}
        notes.accessories = accessories;
        if (!notes.type) notes.type = "repair_device";
        await env.DB.prepare("UPDATE customers SET customer_name = ?, contact_number = ?, second_phone = ?, nic = ?, business_type = ?, subcategory = ?, accessories_json = ?, service_notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .bind(name, phone, secondPhoneVal, nic || null, businessTypeVal, subcategoryVal, JSON.stringify(accessories), JSON.stringify(notes), current.id).run();
      } else {
        await env.DB.prepare("UPDATE customers SET customer_name = ?, contact_number = ?, second_phone = ?, nic = ?, business_type = ?, subcategory = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(name, phone, secondPhoneVal, nic || null, businessTypeVal, subcategoryVal, current.id).run();
      }
      const customer = await env.DB.prepare("SELECT * FROM customers WHERE id = ?").bind(current.id).first();
      return json({ success: true, customer });
    }
    return json({ error: "Method not allowed." }, 405);
  } catch (error) { return json({ error: "Could not process customer request.", detail: error.message }, 500); }
}
