import { loadCurrentUser } from "../../users.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (!["POST", "PUT", "DELETE"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
  const key = String(params.id || "");
  let data; try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const brand = String(data.brand || "").trim();
  const deviceType = String(data.deviceType || "").trim();
  const model = String(data.model || "").trim();
  const serial = String(data.serialNumber || "").trim();
  const deviceNotes = data.notes === undefined ? null : String(data.notes || "").trim().slice(0, 500);
  const normalizeAccessories = value => {
    if (!Array.isArray(value)) return undefined;
    const seen = new Set();
    return value.map(x => String(x ?? "").trim().slice(0, 100)).filter(x => { const k = x.toLocaleLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 50);
  };
  const deviceAccessories = normalizeAccessories(data.accessories);
  const allowedStatuses = ["Pending", "Customer not received", "Completed / Done"];
  const jobStatus = data.jobStatus == null ? null : String(data.jobStatus);
  if (jobStatus !== null && !allowedStatuses.includes(jobStatus)) return json({ error: "Invalid job status." }, 400);
  if (request.method !== "DELETE" && !brand && !deviceType && !model && !serial && jobStatus === null) return json({ error: "Enter at least one device detail." }, 400);
  try {
    const customer = await env.DB.prepare("SELECT id, customer_code, customer_name FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(key, key).first();
    if (!customer) return json({ error: "Customer not found." }, 404);
    if (request.method === "DELETE") {
      // Operator-only device deletion. Only this device row is removed,
      // and only when the customer has no linked documents/receipt shares.
      let actor = null;
      try { actor = await loadCurrentUser(request, env); } catch { actor = null; }
      if (!actor || !actor.isActive) return json({ error: "Unauthorized. Please log in." }, 401);
      if (actor.role !== "operator") return json({ error: "Only an Operator can delete devices." }, 403);
      const deviceId = Number(data.deviceId || new URL(request.url).searchParams.get("deviceId"));
      if (!Number.isInteger(deviceId) || deviceId < 1) return json({ error: "A valid device ID is required." }, 400);
      const existingDevice = await env.DB.prepare("SELECT * FROM customer_devices WHERE id = ? AND customer_id = ?").bind(deviceId, customer.id).first();
      if (!existingDevice) return json({ error: "Device not found for this customer." }, 404);
      const countOf = async (sql, ...binds) => {
        try { const row = await env.DB.prepare(sql).bind(...binds).first(); return Number(row?.total || 0); }
        catch (e) { if (/no such table/i.test(String(e?.message || ""))) return 0; throw e; }
      };
      const documents = await countOf("SELECT COUNT(*) AS total FROM business_documents WHERE customer_id = ? OR customer_code = ?", customer.id, customer.customer_code);
      const receiptShares = customer.customer_code ? await countOf("SELECT COUNT(*) AS total FROM receipt_shares WHERE receipt_ref = ?", customer.customer_code) : 0;
      if (documents > 0 || receiptShares > 0) {
        return json({ error: "Cannot delete this device because linked quotation, invoice or receipt-share records exist for this customer.", counts: { documents, receiptShares } }, 409);
      }
      await env.DB.prepare("DELETE FROM customer_devices WHERE id = ? AND customer_id = ?").bind(deviceId, customer.id).run();
      return json({ success: true, deletedDevice: { id: existingDevice.id, brand: existingDevice.brand || null, device_type: existingDevice.device_type || null, model: existingDevice.model || null, serial_number: existingDevice.serial_number || null } });
    }
    if (request.method === "PUT") {
      let actor = null;
      try { actor = await loadCurrentUser(request, env); } catch { actor = null; }
      if (!actor?.isActive) return json({ error: "Unauthorized. Please log in." }, 401);
      // Older devices stored on the original customer record (no
      // customer_devices row yet): update those legacy fields in place
      // on the customers row. No new row is created and no other
      // record is touched.
      if (String(data.deviceId) === "legacy") {
        const legacyRow = await env.DB.prepare("SELECT brand, product_type, model, serial_number, service_notes, accessories_json FROM customers WHERE id = ?").bind(customer.id).first();
        if (!legacyRow) return json({ error: "Customer not found." }, 404);
        if (actor?.role === "assistant") {
          const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
          if (!same(brand, legacyRow.brand) || !same(deviceType, legacyRow.product_type) || !same(model, legacyRow.model) || !same(serial, legacyRow.serial_number)) {
            return json({ error: "Assistants can update job status only." }, 403);
          }
        }
        // Job status for legacy records is stored in service_notes JSON
        // (preserving accessories and other keys); no schema change.
        let notes = {};
        try { const parsed = JSON.parse(legacyRow.service_notes || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) notes = parsed; } catch {}
        if (jobStatus !== null) notes.jobStatus = jobStatus;
        if (deviceAccessories !== undefined) notes.accessories = deviceAccessories;
        await env.DB.prepare("UPDATE customers SET brand = ?, product_type = ?, model = ?, serial_number = ?, accessories_json = ?, service_notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(brand || null, deviceType || null, model || null, serial || null, deviceAccessories !== undefined ? JSON.stringify(deviceAccessories) : (legacyRow.accessories_json || "[]"), JSON.stringify(notes), customer.id).run();
        if (deviceNotes !== null) await env.DB.prepare("UPDATE customers SET service_description = ? WHERE id = ?").bind(deviceNotes || null, customer.id).run();
        return json({ success: true, message: "Device updated.", legacy: true, jobStatus: notes.jobStatus || "Pending" });
      }
      const deviceId = Number(data.deviceId);
      if (!Number.isInteger(deviceId) || deviceId < 1) return json({ error: "A valid device ID is required." }, 400);
      const existing = await env.DB.prepare("SELECT * FROM customer_devices WHERE id = ? AND customer_id = ?").bind(deviceId, customer.id).first();
      if (!existing) return json({ error: "Device not found for this customer." }, 404);
      // Assistant role: job-status updates only. Device identity fields
      // must remain exactly as stored; enforced server-side.
      if (actor?.role === "assistant") {
        const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
        if (!same(brand, existing.brand) || !same(deviceType, existing.device_type) || !same(model, existing.model) || !same(serial, existing.serial_number)) {
          return json({ error: "Assistants can update job status only." }, 403);
        }
      }
      const deviceStmt = jobStatus !== null
        ? env.DB.prepare("UPDATE customer_devices SET brand = ?, device_type = ?, model = ?, serial_number = ?, job_status = ? WHERE id = ? AND customer_id = ?").bind(brand || null, deviceType || null, model || null, serial || null, jobStatus, deviceId, customer.id)
        : env.DB.prepare("UPDATE customer_devices SET brand = ?, device_type = ?, model = ?, serial_number = ? WHERE id = ? AND customer_id = ?").bind(brand || null, deviceType || null, model || null, serial || null, deviceId, customer.id);
      if (deviceNotes !== null || deviceAccessories !== undefined) {
        const custRow = await env.DB.prepare("SELECT service_notes FROM customers WHERE id = ?").bind(customer.id).first();
        let custNotes = {};
        try { const parsed = JSON.parse(custRow?.service_notes || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) custNotes = parsed; } catch {}
        if (deviceNotes !== null) {
          if (!custNotes.deviceNotes || typeof custNotes.deviceNotes !== "object" || Array.isArray(custNotes.deviceNotes)) custNotes.deviceNotes = {};
          if (deviceNotes) custNotes.deviceNotes[String(deviceId)] = deviceNotes; else delete custNotes.deviceNotes[String(deviceId)];
        }
        if (deviceAccessories !== undefined) {
          if (!custNotes.deviceAccessories || typeof custNotes.deviceAccessories !== "object" || Array.isArray(custNotes.deviceAccessories)) custNotes.deviceAccessories = {};
          if (deviceAccessories.length) custNotes.deviceAccessories[String(deviceId)] = deviceAccessories; else delete custNotes.deviceAccessories[String(deviceId)];
        }
        await env.DB.batch([deviceStmt, env.DB.prepare("UPDATE customers SET service_notes = ? WHERE id = ?").bind(JSON.stringify(custNotes), customer.id)]);
      } else {
        await deviceStmt.run();
      }
      return json({ success: true, message: "Device updated." });
    }
    let postActor = null;
    try { postActor = await loadCurrentUser(request, env); } catch { postActor = null; }
    if (!postActor?.isActive) return json({ error: "Unauthorized. Please log in." }, 401);
    const inserted = await env.DB.prepare("INSERT INTO customer_devices (customer_id, brand, device_type, model, serial_number) VALUES (?, ?, ?, ?, ?)").bind(customer.id, brand || null, deviceType || null, model || null, serial || null).run();
    let newDeviceId = inserted.meta?.last_row_id;
    if (!newDeviceId) {
      const row = await env.DB.prepare("SELECT id FROM customer_devices WHERE customer_id = ? ORDER BY id DESC LIMIT 1").bind(customer.id).first();
      newDeviceId = row?.id;
    }
    if (deviceAccessories !== undefined && deviceAccessories.length && newDeviceId) {
      try {
        const custRow = await env.DB.prepare("SELECT service_notes FROM customers WHERE id = ?").bind(customer.id).first();
        let custNotes = {};
        try { const parsed = JSON.parse(custRow?.service_notes || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) custNotes = parsed; } catch {}
        if (!custNotes.deviceAccessories || typeof custNotes.deviceAccessories !== "object" || Array.isArray(custNotes.deviceAccessories)) custNotes.deviceAccessories = {};
        custNotes.deviceAccessories[String(newDeviceId)] = deviceAccessories;
        await env.DB.prepare("UPDATE customers SET service_notes = ? WHERE id = ?").bind(JSON.stringify(custNotes), customer.id).run();
      } catch (accError) {
        try { await env.DB.prepare("DELETE FROM customer_devices WHERE id = ? AND customer_id = ?").bind(newDeviceId, customer.id).run(); } catch {}
        return json({ error: "Accessories could not be saved. The device was not added — please try again.", detail: accError.message }, 500);
      }
    }
    const device = newDeviceId ? { id: newDeviceId, customer_id: customer.id, brand: brand || null, device_type: deviceType || null, model: model || null, serial_number: serial || null, job_status: "Pending", accessories: deviceAccessories || [] } : null;
    return json({ success: true, message: "Device added.", device }, 201);
  } catch (error) { return json({ error: "Could not save device. Apply customer-devices-migration.sql first if this table is missing.", detail: error.message }, 500); }
}
