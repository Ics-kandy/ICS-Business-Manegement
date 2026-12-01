const $ = id => document.getElementById(id);
$("todayDate").textContent = new Date().toLocaleDateString(undefined, { weekday:"short", year:"numeric", month:"short", day:"numeric" });
$("year").textContent = new Date().getFullYear();
$("accountButton").addEventListener("click", () => $("accountMenu").classList.toggle("open"));
document.addEventListener("click", e => { if (!e.target.closest(".account-wrap")) $("accountMenu").classList.remove("open"); });
let toastTimer;
function toast(message) { const el = $("toast"); el.textContent = message; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2400); }
$("viewActivities").addEventListener("click", () => toast("Customer activity shown here is loaded from the D1 database."));
document.querySelectorAll('.quick-action[href="#"]').forEach(a => a.addEventListener("click", e => { e.preventDefault(); toast("This module is not connected yet."); }));
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function loadDashboardCustomers() {
  const rows = $("recentCustomerRows");
  try {
    const response = await fetch("/api/customers?limit=5");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Database unavailable");
    $("totalCustomers").textContent = data.total ?? 0;
    if (!data.customers?.length) { rows.innerHTML = '<tr><td colspan="4">No customer records have been saved yet.</td></tr>'; return; }
    rows.innerHTML = data.customers.map(c => `<tr><td><b>Customer registered</b><small>${esc(c.customer_name)}</small></td><td>${esc(c.customer_code)}</td><td>${c.created_at ? new Date(c.created_at).toLocaleString() : "—"}</td><td><span class="pill green">Registered</span></td></tr>`).join("");
  } catch (error) {
    $("totalCustomers").textContent = "—";
    rows.innerHTML = `<tr><td colspan="4">Could not load database records: ${esc(error.message)}</td></tr>`;
  }
}
loadDashboardCustomers();


// Secure logout: clear the server-side session cookie before returning to login.
document.querySelectorAll(".logout").forEach(button => {
  button.addEventListener("click", async () => {
    button.disabled = true;
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); }
    finally { window.location.replace("/login.html"); }
  });
});
