const $ = id => document.getElementById(id);
const defaults = { Repair: ["Laptop & Desktop Repair", "Hardware Upgrade"], Service: ["CCTV Installation", "Networking", "Social Media Marketing", "Software Troubleshooting", "Starlink"], Sales: ["Computer Sales"] };
let categories = JSON.parse(JSON.stringify(defaults));
let accessories = ["Battery", "Power Cable", "Charger", "Bag"];
let savedCustomer = null;
$("customerId").textContent = "Assigned after saving";

function renderSubs() {
  const list = categories[$("businessType").value] || [];
  $("subcategory").innerHTML = "";
  (list.length ? list : ["No subcategories"]).forEach(v => $("subcategory").add(new Option(v, v)));
  renderServiceFields();
}
function renderServiceFields() {
  const sub = $("subcategory").value || "", isStar = sub === "Starlink";
  const isDevice = ["Laptop & Desktop Repair", "Hardware Upgrade", "Computer Sales"].includes(sub);
  $("detailsHeading").textContent = isStar ? "Starlink Service Details" : isDevice ? (sub === "Computer Sales" ? "Sales Product Details" : "Product Details") : sub + " Details";
  $("deviceFields").classList.toggle("hidden", !isDevice);
  $("starlinkFields").classList.toggle("hidden", !isStar);
  $("otherServiceFields").classList.toggle("hidden", isDevice || isStar);
  $("servicePlaceLabel").textContent = sub === "CCTV Installation" || sub === "Networking" ? "Installation Address" : "Service Location";
  $("serviceDescriptionLabel").textContent = sub === "Social Media Marketing" ? "Marketing Requirements" : "Service Details";
}
$("businessType").addEventListener("change", renderSubs);
$("subcategory").addEventListener("change", renderServiceFields);
$("addSubcategory").onclick = () => { const v = $("newSubcategory").value.trim(), c = $("businessType").value; if (!v) return; if (!categories[c].some(x => x.toLowerCase() === v.toLowerCase())) categories[c].push(v); $("newSubcategory").value = ""; renderSubs(); $("subcategory").value = v; renderServiceFields(); };
$("removeSubcategory").onclick = () => { const c = $("businessType").value, v = $("subcategory").value; categories[c] = categories[c].filter(x => x !== v); renderSubs(); };
$("addPhone").onchange = e => $("secondPhone").classList.toggle("hidden", !e.target.checked);
function renderAccessories() {
  const root = $("accessoryList"); root.innerHTML = "";
  accessories.forEach(v => { const label = document.createElement("label"); label.className = "accessory"; const cb = document.createElement("input"); cb.type = "checkbox"; cb.value = v; cb.className = "accessory-check"; const span = document.createElement("span"); span.textContent = v; label.append(cb, span); root.append(label); });
}
$("addAccessory").onclick = () => { const v = $("newAccessory").value.trim(); if (!v) return; if (!accessories.some(x => x.toLowerCase() === v.toLowerCase())) accessories.push(v); $("newAccessory").value = ""; renderAccessories(); };
const brandNames = ["Dell", "Dell Alienware", "Dell Latitude", "Dell Inspiron", "HP", "HP EliteBook", "Lenovo", "ThinkPad", "ASUS", "Acer", "MSI", "Apple", "Samsung", "Toshiba"];
$("brand").oninput = () => { const q = $("brand").value.toLowerCase(), box = $("suggestions"); box.innerHTML = ""; if (!q) { box.classList.add("hidden"); return; } const matches = brandNames.filter(x => x.toLowerCase().includes(q)).slice(0, 7); matches.forEach(v => { const d = document.createElement("div"); d.className = "suggestion"; d.textContent = v; d.onclick = () => { $("brand").value = v; box.classList.add("hidden"); }; box.append(d); }); if (!matches.length) { const d = document.createElement("div"); d.className = "suggestion"; d.textContent = "No match — you can enter your own brand."; box.append(d); } box.classList.remove("hidden"); };
document.addEventListener("click", e => { if (!e.target.closest(".autocomplete")) $("suggestions").classList.add("hidden"); if (!e.target.closest(".account")) $("accountMenu").classList.remove("open"); });
$("accountButton").onclick = () => $("accountMenu").classList.toggle("open");
const checkedAccessories = () => [...document.querySelectorAll(".accessory-check:checked")].map(x => x.value);
function collectCustomer() {
  return {
    customerName: $("customerName").value.trim(), contactNumber: $("contactNumber").value.trim(),
    secondPhone: $("addPhone").checked ? $("secondPhone").value.trim() : "", nic: $("nic").value.trim(),
    businessType: $("businessType").value, subcategory: $("subcategory").value,
    productType: $("productType").value, brand: $("brand").value.trim(), model: $("model").value.trim(), serial: $("serial").value.trim(),
    serviceLocation: $("serviceLocation").value.trim(), serviceDate: $("serviceDate").value,
    serviceDescription: ["Laptop & Desktop Repair", "Hardware Upgrade", "Computer Sales"].includes($("subcategory").value) ? $("serviceDescription").value.trim() : $("otherServiceDescription").value.trim(), otherServiceNotes: $("otherServiceNotes").value.trim(),
    starlinkSerial: $("starlinkSerial").value.trim(), routerSerial: $("routerSerial").value.trim(), starlinkPlan: $("starlinkPlan").value.trim(),
    starlinkDate: $("starlinkDate").value, starlinkAddress: $("starlinkAddress").value.trim(), starlinkDescription: $("starlinkDescription").value.trim(),
    accessories: checkedAccessories()
  };
}
function validate(data) {
  const missing = [];
  if (!data.customerName) missing.push("Customer Name");
  if (!data.contactNumber) missing.push("Contact Number");
  if (!data.subcategory || data.subcategory === "No subcategories") missing.push("Service / Subcategory");
  if (["Laptop & Desktop Repair", "Hardware Upgrade", "Computer Sales"].includes(data.subcategory) && !data.brand) missing.push("Brand");
  return missing;
}
function fillReceipt(customer) {
  const sub = customer.subcategory || "—", isStar = sub === "Starlink";
  const isDevice = ["Laptop & Desktop Repair", "Hardware Upgrade", "Computer Sales"].includes(sub);
  const desc = isStar ? customer.starlinkDescription : isDevice ? customer.serviceDescription : customer.serviceDescription;
  const values = {
    rId: customer.customer_code || "—", rDate: customer.created_at ? new Date(customer.created_at).toLocaleString() : new Date().toLocaleString(),
    rName: customer.customer_name, rPhone: customer.contact_number, rOther: customer.second_phone || "—", rNic: customer.nic || "—",
    rCategory: customer.business_type, rSub: sub, rProduct: isStar ? (customer.starlink_plan || "Starlink Kit") : isDevice ? (customer.product_type || "—") : "—",
    rBrand: isDevice ? (customer.brand || "—") : "—", rModel: isDevice ? (customer.model || "—") : "—",
    rSerial: isStar ? (customer.starlink_serial || "—") : isDevice ? (customer.serial_number || "—") : "—", rDescription: desc || customer.service_notes || "—"
  };
  Object.entries(values).forEach(([id, value]) => { $(id).textContent = value || "—"; });
  $("rAccessories").innerHTML = "";
  let selected = []; try { selected = JSON.parse(customer.accessories_json || "[]"); } catch {}
  (selected.length ? selected : ["None selected"]).forEach(v => { const li = document.createElement("li"); li.textContent = v; $("rAccessories").append(li); });
}
async function saveCustomer() {
  const data = collectCustomer(), missing = validate(data);
  if (missing.length) { $("status").textContent = "Please complete: " + missing.join(", "); return null; }
  const saveButton = $("save"), original = saveButton.textContent;
  saveButton.disabled = true; saveButton.textContent = "Saving…"; $("status").textContent = "Saving customer to database…";
  try {
    const response = await fetch("/api/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Database save failed.");
    savedCustomer = result.customer;
    $("customerId").textContent = savedCustomer.customer_code;
    $("status").textContent = `Customer saved successfully. Customer ID: ${savedCustomer.customer_code}`;
    return savedCustomer;
  } catch (error) {
    $("status").textContent = `Save failed: ${error.message}`;
    return null;
  } finally { saveButton.disabled = false; saveButton.textContent = original; }
}
$("save").onclick = async () => { await saveCustomer(); };
$("saveNew").onclick = async () => {
  const customer = await saveCustomer(); if (!customer) return;
  ["customerName", "contactNumber", "secondPhone", "nic", "brand", "model", "serial", "serviceDescription", "serviceLocation", "serviceDate", "otherServiceDescription", "otherServiceNotes", "starlinkSerial", "routerSerial", "starlinkPlan", "starlinkDate", "starlinkAddress", "starlinkDescription"].forEach(id => { if ($(id)) $(id).value = ""; });
  $("addPhone").checked = false; $("secondPhone").classList.add("hidden"); document.querySelectorAll(".accessory-check").forEach(x => x.checked = false);
  savedCustomer = null; $("customerId").textContent = "Assigned after saving"; $("status").textContent = `Saved ${customer.customer_code}. Form cleared for the next customer.`;
};
$("printReceipt").onclick = async () => {
  if (!savedCustomer) { const customer = await saveCustomer(); if (!customer) return; }
  fillReceipt(savedCustomer); window.print();
};
renderSubs(); renderAccessories();
