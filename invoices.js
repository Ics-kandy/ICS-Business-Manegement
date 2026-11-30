const $ = id => document.getElementById(id);
let customers = [];
let items = [{ description: "", qty: 1, rate: 0 }];
const money = value => `Rs. ${Number(value || 0).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
function selectedCustomer() {
  const q = $("customerSearch").value.trim().toLowerCase();
  return customers.find(c => [c.customer_code,c.customer_name,c.contact_number].some(v => String(v || "").toLowerCase() === q));
}
function syncCustomer() {
  const c = selectedCustomer();
  if (c) {
    $("customerName").value = c.customer_name || "";
    $("customerPhone").value = c.contact_number || "";
    $("customerStatus").textContent = `Selected: ${c.customer_code || ""} — ${c.customer_name}`;
  } else {
    $("customerStatus").textContent = $("customerSearch").value.trim()
      ? "No exact customer match. Choose a customer from the suggestions, or enter customer details manually."
      : "You can select an existing customer or enter the details manually.";
  }
  syncPrintDetails();
}
function syncPrintDetails() {
  $("printInvoiceNumber").textContent = $("invoiceNumber").value.trim() || "________________";
  const date = $("invoiceDate").value;
  $("printInvoiceDate").textContent = date ? new Date(date + "T00:00:00").toLocaleDateString("en-GB") : "____ / ____ / ______";
  $("printCustomerName").textContent = $("customerName").value.trim() || "__________________________________";
  $("printCustomerPhone").textContent = $("customerPhone").value.trim() || "________________________";
}
async function loadCustomers() {
  try {
    const response = await fetch("/api/customers");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Customer list unavailable");
    customers = data.customers || [];
    $("customerOptions").innerHTML = customers.map(c => `<option value="${esc(c.customer_code || "")}">${esc(c.customer_name)} · ${esc(c.contact_number)}</option><option value="${esc(c.customer_name)}">${esc(c.customer_code || "")} · ${esc(c.contact_number)}</option>`).join("");
    $("customerStatus").textContent = `Loaded ${customers.length} customer record(s) from D1.`;
    const params = new URLSearchParams(location.search);
    const initial = params.get("customer");
    if (initial) {
      const c = customers.find(x => x.customer_code === initial);
      if (c) { $("customerSearch").value = c.customer_code; syncCustomer(); }
    }
  } catch (error) {
    $("customerStatus").textContent = `Could not load customers: ${error.message}. You can still enter customer details manually.`;
  }
}
function calculate() {
  const subtotal = items.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.rate) || 0), 0);
  const discount = Math.min(subtotal, Math.max(0, Number($("invoiceDiscount").value) || 0));
  const total = Math.max(0, subtotal - discount);
  const advance = Math.min(total, Math.max(0, Number($("invoiceAdvance").value) || 0));
  $("invoiceSubtotal").textContent = money(subtotal);
  if ($("invoiceFinal")) $("invoiceFinal").textContent = money(total);
  $("invoiceBalance").textContent = money(total - advance);
  return { subtotal, discount, total, advance, balance: total - advance };
}
function renderItems() {
  const body = $("invoiceItems");
  body.innerHTML = "";
  items.forEach((item, index) => {
    const tr = document.createElement("tr");
    const number = document.createElement("td"); number.textContent = index + 1; tr.append(number);
    const descCell = document.createElement("td");
    const desc = document.createElement("input"); desc.className = "no-print"; desc.value = item.description; desc.placeholder = "Enter item or service"; desc.setAttribute("aria-label", `Item ${index + 1} description`);
    const descPrint = document.createElement("span"); descPrint.className = "print-value"; descPrint.textContent = item.description;
    desc.oninput = () => { item.description = desc.value; descPrint.textContent = desc.value; }; descCell.append(desc, descPrint); tr.append(descCell);
    ["qty","rate"].forEach(type => {
      const td = document.createElement("td"), input = document.createElement("input");
      input.type = "number"; input.min = type === "qty" ? "1" : "0"; input.step = ".01"; input.value = item[type]; input.className = "no-print";
      input.setAttribute("aria-label", type === "qty" ? "Quantity" : "Rate");
      input.oninput = () => { item[type] = Math.max(type === "qty" ? 1 : 0, Number(input.value) || 0); printed.textContent = type === "qty" ? item.qty : money(item.rate).replace("Rs. ",""); amount.textContent = money(item.qty * item.rate); calculate(); };
      td.append(input);
      const printed = document.createElement("span"); printed.className = "print-value"; printed.textContent = type === "qty" ? item.qty : money(item.rate).replace("Rs. ",""); td.append(printed);
      tr.append(td);
    });
    const amount = document.createElement("td"); amount.className = "amount-cell"; amount.textContent = money(item.qty * item.rate); tr.append(amount);
    const action = document.createElement("td"); action.className = "no-print";
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "remove-item"; remove.textContent = "×"; remove.title = "Remove item";
    remove.onclick = () => { if (items.length > 1) items.splice(index,1); else items[0] = {description:"",qty:1,rate:0}; renderItems(); };
    action.append(remove); tr.append(action); body.append(tr);
  });
  calculate();
}
$("addInvoiceItem").addEventListener("click", () => { items.push({description:"",qty:1,rate:0}); renderItems(); });
$("invoiceDiscount").addEventListener("input", calculate);
$("invoiceAdvance").addEventListener("input", calculate);
["invoiceNumber","invoiceDate","customerName","customerPhone"].forEach(id => $(id).addEventListener("input", syncPrintDetails));
$("customerSearch").addEventListener("input", syncCustomer);
$("customerSearch").addEventListener("change", syncCustomer);
$("clearInvoice").addEventListener("click", () => {
  items = [{description:"",qty:1,rate:0}];
  ["invoiceNumber","customerSearch","customerName","customerPhone"].forEach(id => $(id).value = "");
  $("invoiceDate").value = new Date().toISOString().slice(0,10);
  $("invoiceDiscount").value = "0"; $("invoiceAdvance").value = "0";
  $("invoiceStatus").textContent = "Invoice cleared."; syncPrintDetails(); renderItems();
});
$("printInvoice").addEventListener("click", () => {
  if (!items.some(x => x.description.trim())) { $("invoiceStatus").textContent = "Please enter at least one item or service description."; return; }
  if (!$("customerName").value.trim()) { $("invoiceStatus").textContent = "Please enter or select a customer."; return; }
  $("invoiceStatus").textContent = "Print dialog opened. Select your printer or Save as PDF.";
  window.print();
});
const accountButton = $("accountButton"), accountMenu = $("accountMenu");
accountButton.addEventListener("click", () => accountMenu.classList.toggle("open"));
document.addEventListener("click", e => { if (!e.target.closest(".account-wrap")) accountMenu.classList.remove("open"); });
$("year").textContent = new Date().getFullYear();
$("invoiceDate").value = new Date().toISOString().slice(0,10);
["invoiceNumber","invoiceDate","customerName","customerPhone"].forEach(id => $(id).addEventListener("change", syncPrintDetails));
renderItems(); syncPrintDetails(); loadCustomers();
