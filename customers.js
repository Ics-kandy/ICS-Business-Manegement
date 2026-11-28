const accountButton = document.getElementById('accountButton');
const accountMenu = document.getElementById('accountMenu');
if (accountButton && accountMenu) {
  accountButton.addEventListener('click', () => accountMenu.classList.toggle('open'));
  document.addEventListener('click', e => { if (!e.target.closest('.account-wrap')) accountMenu.classList.remove('open'); });
}
document.getElementById('year').textContent = new Date().getFullYear();
const search = document.getElementById('customerSearch');
const list = document.getElementById('customerList');
const count = document.getElementById('resultCount');
const message = document.getElementById('customerMessage');
let allCustomers = [];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderCustomers() {
  const q = search.value.trim().toLowerCase();
  const rows = allCustomers.filter(c => [c.customer_code,c.customer_name,c.contact_number,c.second_phone,c.nic,c.serial_number,c.subcategory].some(v => String(v || '').toLowerCase().includes(q)));
  count.textContent = `${rows.length} customer${rows.length === 1 ? '' : 's'}`;
  if (!rows.length) { list.innerHTML = `<p class="loading-note">${q ? 'No matching customers found.' : 'No customer records yet. Select “Add Customer” to register the first customer.'}</p>`; return; }
  list.innerHTML = rows.map(c => `<a class="customer-row" href="customer-registration.html?customer=${encodeURIComponent(c.customer_code)}"><div><strong>${esc(c.customer_code || `#${c.id}`)}</strong><span>${esc(c.customer_name)} · ${esc(c.contact_number)}${c.subcategory ? ` · ${esc(c.subcategory)}` : ''}</span></div><b>Registered</b><i>→</i></a>`).join('');
}
async function loadCustomers() {
  list.innerHTML = '<p class="loading-note">Loading customer records…</p>';
  try {
    const response = await fetch('/api/customers');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Database request failed.');
    allCustomers = data.customers || [];
    renderCustomers();
    message.textContent = 'Customer records are loaded from the connected D1 database.';
  } catch (error) {
    list.innerHTML = `<p class="loading-note">Could not load customers: ${esc(error.message)}. Check the D1 binding and database migration.</p>`;
    count.textContent = 'Unavailable';
    message.textContent = 'Database connection needs attention.';
  }
}
search.addEventListener('input', renderCustomers);
document.getElementById('searchView').addEventListener('click', () => { document.getElementById('customerTools').scrollIntoView({behavior:'smooth',block:'center'}); search.focus(); });
loadCustomers();
