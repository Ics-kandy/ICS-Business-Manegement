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
const detail = document.getElementById('customerDetail');
let allCustomers = [];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderCustomers() {
  const q = search.value.trim().toLowerCase();
  const rows = allCustomers.filter(c => [c.customer_code,c.customer_name,c.contact_number,c.second_phone,c.nic,c.serial_number,c.subcategory].some(v => String(v || '').toLowerCase().includes(q)));
  count.textContent = `${rows.length} customer${rows.length === 1 ? '' : 's'}`;
  if (!rows.length) { list.innerHTML = `<p class="loading-note">${q ? 'No matching customers found.' : 'No customer records yet. Select “Add Customer” to register the first customer.'}</p>`; return; }
  list.innerHTML = rows.map(c => `<button type="button" class="customer-row" data-customer="${esc(c.customer_code || c.id)}"><div><strong>${esc(c.customer_code || `#${c.id}`)}</strong><span>${esc(c.customer_name)} · ${esc(c.contact_number)}${c.subcategory ? ` · ${esc(c.subcategory)}` : ''}</span></div><b>View Details</b><i>→</i></button>`).join('');
  list.querySelectorAll('[data-customer]').forEach(button => button.addEventListener('click', () => showCustomer(button.dataset.customer)));
  if (detail.hidden === false && detail.dataset.customer) { const selected = allCustomers.find(c => String(c.customer_code || c.id) === detail.dataset.customer); if (selected) showCustomer(selected.customer_code || selected.id); else detail.hidden = true; }
}
function showCustomer(key) {
  const c = allCustomers.find(x => String(x.customer_code || x.id) === String(key));
  if (!c) return;
  detail.dataset.customer = String(c.customer_code || c.id);
  const fields = [
    ['Customer ID', c.customer_code || c.id], ['Customer Name', c.customer_name], ['Contact Number', c.contact_number],
    ['Second Phone', c.second_phone], ['NIC', c.nic], ['Business Type', c.business_type], ['Category', c.subcategory],
    ['Device / Product', [c.product_type, c.brand, c.model].filter(Boolean).join(' ')], ['Serial Number', c.serial_number],
    ['Service Location', c.service_location], ['Service Date', c.service_date], ['Service Description', c.service_description],
    ['Service Notes', c.service_notes], ['Starlink Serial', c.starlink_serial], ['Router Serial', c.router_serial],
    ['Starlink Plan', c.starlink_plan], ['Starlink Date', c.starlink_date], ['Starlink Address', c.starlink_address],
    ['Starlink Description', c.starlink_description]
  ].filter(([,v]) => v !== null && v !== undefined && String(v).trim() !== '');
  detail.innerHTML = `<div class="detail-heading"><div><h2>Customer Details</h2><p>${esc(c.customer_code || `#${c.id}`)} · ${esc(c.customer_name)}</p></div><button type="button" class="detail-close" id="closeCustomerDetail">×</button></div><div class="detail-grid">${fields.map(([label,value]) => `<div class="detail-field"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div><div class="detail-actions"><a class="create-quotation" href="quotations.html?customer=${encodeURIComponent(c.customer_code || c.id)}">＋ Create a Quotation</a><a class="create-invoice" href="invoices.html?customer=${encodeURIComponent(c.customer_code || c.id)}">＋ Create an Invoice</a></div>`;
  detail.hidden = false;
  detail.scrollIntoView({behavior:'smooth', block:'nearest'});
  document.getElementById('closeCustomerDetail').addEventListener('click', () => { detail.hidden = true; detail.innerHTML = ''; });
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
