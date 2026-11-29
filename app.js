const $ = id => document.getElementById(id);
const defaults = {
  Repair: ["Laptop & Desktop Repair", "Hardware Upgrade"],
  Service: ["CCTV Installation", "Networking", "Social Media Marketing", "Software Troubleshooting", "Starlink"],
  Sales: ["Computer Sales"]
};
let categories = JSON.parse(JSON.stringify(defaults));
let savedCustomer = null;
let quoteItems = [{ description: "", qty: 1, rate: 0 }];
const money = value => `Rs. ${Number(value || 0).toLocaleString("en-LK", {minimumFractionDigits:2, maximumFractionDigits:2})}`;

function renderSubs() {
  const type = $("businessType").value;
  const quotationPanel = $("quotationPanel");
  const devicePanel = $("deviceFields");
  const isRepair = type === "Repair", isSales = type === "Sales";
  devicePanel.classList.toggle("hidden", !isRepair);
  quotationPanel.classList.toggle("hidden", isRepair);
  $("quotationHeading").textContent = isSales ? "▤　Invoice Details" : "▤　Quotation Details";
  $("save").textContent = isSales ? "Save Invoice" : isRepair ? "Save Repair Registration" : "Save Quotation";
  $("saveNew").textContent = isSales ? "Save Invoice & New" : isRepair ? "Save & New" : "Save as Draft";
  $("printReceipt").textContent = isSales ? "▣　Print Invoice" : isRepair ? "▣　Print Collection Receipt" : "▣　Print Quotation";
  const list = categories[type] || [];
  $("subcategory").innerHTML = "";
  (list.length ? list : ["No subcategories"]).forEach(v => $("subcategory").add(new Option(v, v)));
}
$("businessType").addEventListener("change", renderSubs);
$("addSubcategory").onclick = () => {
  const value = $("newSubcategory").value.trim(), type = $("businessType").value;
  if (!value) return;
  if (!categories[type].some(x => x.toLowerCase() === value.toLowerCase())) categories[type].push(value);
  $("newSubcategory").value = ""; renderSubs(); $("subcategory").value = value;
};
$("removeSubcategory").onclick = () => {
  const type = $("businessType").value, value = $("subcategory").value;
  categories[type] = categories[type].filter(x => x !== value); renderSubs();
};
$("addPhone").onchange = e => $("secondPhone").classList.toggle("hidden", !e.target.checked);
$("addAccessory").onclick = () => {
  const input = $("newAccessory"), value = input.value.trim();
  if (!value) return;
  const exists = [...document.querySelectorAll('input[name="deviceAccessories"]')].some(el => el.value.toLowerCase() === value.toLowerCase());
  if (!exists) {
    const label = document.createElement("label"); label.className = "accessory";
    const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.name = "deviceAccessories"; checkbox.value = value; checkbox.checked = true;
    label.append(checkbox, document.createTextNode(" " + value)); $("accessoryOptions").append(label);
  }
  input.value = "";
};

function calculateQuote() {
  const subtotal = quoteItems.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.rate) || 0), 0);
  const discount = Math.min(subtotal, Math.max(0, Number($("quoteDiscount").value) || 0));
  const total = Math.max(0, subtotal - discount);
  const advance = Math.min(total, Math.max(0, Number($("quoteAdvance").value) || 0));
  $("quoteSubtotal").textContent = money(subtotal);
  $("quoteFinal").textContent = money(total);
  $("quoteBalance").textContent = money(total - advance);
  return { items: quoteItems.map(x => ({description: x.description.trim(), qty: Number(x.qty)||0, rate: Number(x.rate)||0, amount: (Number(x.qty)||0)*(Number(x.rate)||0)})), subtotal, discount, total, advance, balance: total-advance };
}
function renderQuoteItems() {
  const body = $("quotationItems"); body.innerHTML = "";
  quoteItems.forEach((item, index) => {
    const tr = document.createElement("tr");
    const cells = ["number", "description", "qty", "rate", "amount", "action"];
    cells.forEach(type => {
      const td = document.createElement("td");
      if (type === "number") td.textContent = String(index + 1);
      if (type === "description") {
        const input = document.createElement("input"); input.placeholder = "Enter item or service"; input.value = item.description; input.setAttribute("aria-label", "Description");
        input.oninput = () => { item.description = input.value; }; td.append(input);
      }
      if (type === "qty" || type === "rate") {
        const input = document.createElement("input"); input.type = "number"; input.min = type === "qty" ? "1" : "0"; input.step = "0.01"; input.value = item[type]; input.className = type === "qty" ? "qty-input" : "rate-input"; input.setAttribute("aria-label", type === "qty" ? "Quantity" : "Rate");
        input.oninput = () => { item[type] = Math.max(0, Number(input.value)||0); calculateQuote(); }; td.append(input);
      }
      if (type === "amount") { td.className = "quote-amount"; td.textContent = money((Number(item.qty)||0)*(Number(item.rate)||0)); }
      if (type === "action") {
        const wrap = document.createElement("div"); wrap.className = "quote-actions";
        const del = document.createElement("button"); del.type = "button"; del.className = "delete-item"; del.textContent = "✕"; del.title = "Remove item"; del.onclick = () => { if (quoteItems.length > 1) quoteItems.splice(index, 1); else quoteItems[0] = {description:"", qty:1, rate:0}; renderQuoteItems(); };
        wrap.append(del); td.append(wrap);
      }
      tr.append(td);
    });
    body.append(tr);
  });
  calculateQuote();
}
$("addQuoteItem").onclick = () => { quoteItems.push({description:"", qty:1, rate:0}); renderQuoteItems(); };
$("quoteDiscount").oninput = calculateQuote;
$("quoteAdvance").oninput = calculateQuote;

function collectCustomer() {
  const type = $("businessType").value;
  const quote = calculateQuote();
  return {
    customerName: $("customerName").value.trim(),
    contactNumber: $("contactNumber").value.trim(),
    secondPhone: $("addPhone").checked ? $("secondPhone").value.trim() : "",
    nic: $("nic").value.trim(),
    businessType: $("businessType").value,
    subcategory: $("subcategory").value,
    productType: type === "Repair" ? $("deviceType").value : null,
    brand: type === "Repair" ? $("deviceBrand").value.trim() : null,
    model: type === "Repair" ? $("deviceModel").value.trim() : null,
    serial: type === "Repair" ? $("deviceSerial").value.trim() : null,
    serviceLocation: null, serviceDate: null,
    serviceDescription: type === "Repair" ? $("deviceFault").value.trim() : quote.items.filter(x => x.description).map(x => x.description).join("; "),
    otherServiceNotes: type === "Repair" ? JSON.stringify({ type: "repair_device", accessories: [...document.querySelectorAll('input[name="deviceAccessories"]:checked')].map(el => el.value) }) : JSON.stringify({ type: type === "Sales" ? "invoice" : "quotation", ...quote })
  };
}
function validate(data) {
  const missing = [];
  if (!data.customerName) missing.push("Customer Name");
  if (!data.contactNumber) missing.push("Contact Number");
  if (!data.subcategory || data.subcategory === "No subcategories") missing.push("Service / Subcategory");
  if (data.businessType !== "Repair" && !quoteItems.some(item => item.description.trim())) missing.push(data.businessType === "Sales" ? "At least one invoice item" : "At least one quotation description");
  return missing;
}
function fillReceipt(customer) {
  const receiptTitle = document.querySelector(".receipt-title");
  if (receiptTitle) receiptTitle.textContent = customer.business_type === "Sales" ? "SALES INVOICE" : customer.business_type === "Service" ? "SERVICE QUOTATION" : "PRODUCT COLLECTION RECEIPT";
  const data = {
    rId: customer.customer_code || "—", rDate: customer.created_at ? new Date(customer.created_at).toLocaleString() : new Date().toLocaleString(),
    rName: customer.customer_name || $("customerName").value, rPhone: customer.contact_number || $("contactNumber").value,
    rOther: customer.second_phone || "—", rNic: customer.nic || "—", rCategory: customer.business_type || $("businessType").value,
    rSub: customer.subcategory || $("subcategory").value, rProduct: customer.product_type || "—", rBrand: customer.brand || "—", rModel: customer.model || "—", rSerial: customer.serial_number || "—",
    rDescription: customer.service_description || calculateQuote().items.filter(x=>x.description).map(x=>`${x.description} — ${money(x.amount)}`).join("\n")
  };
  Object.entries(data).forEach(([id, value]) => { if ($(id)) $(id).textContent = value || "—"; });
  if ($("rAccessories")) { $("rAccessories").innerHTML = ""; const li = document.createElement("li"); let notes = {}; try { notes = JSON.parse(customer.service_notes || "{}"); } catch {} const accessoryList = Array.isArray(notes.accessories) ? notes.accessories : (notes.accessories ? String(notes.accessories).split(",").map(x => x.trim()).filter(Boolean) : []);
    if (accessoryList.length) accessoryList.forEach(item => { const itemLi = document.createElement("li"); itemLi.textContent = item; $("rAccessories").append(itemLi); });
    else { li.textContent = customer.business_type === "Repair" ? "No accessories specified" : "Items listed in the saved document"; $("rAccessories").append(li); } }
}
async function saveCustomer() {
  const data = collectCustomer(), missing = validate(data);
  if (missing.length) { $("status").textContent = "Please complete: " + missing.join(", "); return null; }
  const button = $("save"), original = button.textContent;
  button.disabled = true; button.textContent = "Saving…"; $("status").textContent = "Saving customer and quotation to D1 database…";
  try {
    const response = await fetch("/api/customers", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Database save failed.");
    savedCustomer = result.customer;
    $("customerId").textContent = savedCustomer.customer_code;
    $("status").textContent = `Customer and quotation saved. Customer ID: ${savedCustomer.customer_code}`;
    return savedCustomer;
  } catch (error) { $("status").textContent = `Save failed: ${error.message}`; return null; }
  finally { button.disabled = false; button.textContent = original; }
}
$("save").onclick = async () => { await saveCustomer(); };
$("saveNew").onclick = async () => {
  const customer = await saveCustomer(); if (!customer) return;
  ["customerName","contactNumber","secondPhone","nic"].forEach(id => $(id).value = "");
  $("addPhone").checked = false; $("secondPhone").classList.add("hidden");
  quoteItems = [{description:"", qty:1, rate:0}]; $("quoteDiscount").value = 0; $("quoteAdvance").value = 0; renderQuoteItems();
  savedCustomer = null; $("customerId").textContent = "Assigned after saving"; $("status").textContent = `Saved ${customer.customer_code}. Form cleared for the next customer.`;
};
$("printReceipt").onclick = async () => { if (!savedCustomer) { const customer = await saveCustomer(); if (!customer) return; } fillReceipt(savedCustomer); window.print(); };

document.addEventListener("click", e => { if (!e.target.closest(".account")) $("accountMenu").classList.remove("open"); });
$("accountButton").onclick = () => $("accountMenu").classList.toggle("open");
renderSubs(); renderQuoteItems();
