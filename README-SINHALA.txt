INET BUSINESS SYSTEM – SINGLE HTML BUILD

ප්‍රධාන Application එක index.html තුළ ඇත. Dashboard, Customers, Customer Registration, Quotations, Invoices සහ Inventory placeholder එක එකම index.html තුළින් පෙන්වයි.

Cloudflare Pages Functions සහ Authentication functions/ තුළ තබා ඇත. දැනට ඇති D1 binding නම DB සහ SESSION_SECRET වෙනස් නොකරන්න.

මෙම ZIP එක Extract කර එහි ඇතුළත Files සියල්ල GitHub repository root එකට upload කරන්න. ZIP එකම upload නොකරන්න. Cloudflare Pages build command හිස්ව තබා output directory ලෙස / භාවිතා කරන්න.

Website එකේ root URL එකෙන් Login කරන්න. Login සාර්ථක වූ විට එකම SPA එකට යයි.

සටහන: Inventory menu/section එක දැනට placeholder එකකි. ලබාදුන් V18 source එකේ Inventory database හෝ actions නොතිබූ නිසා ඒවා අලුතින් උපකල්පනය කර එකතු කර නැත.


DASHBOARD / CUSTOMER CORRECTIONS
- Quick Actions වලින් New Repair Job ඉවත් කර ඇත.
- Active Repair Jobs label එක Active Jobs ලෙස වෙනස් කර ඇත.
- Recent Activities customer rows click කළ විට අදාළ Customer Details විවෘත වේ.
- Customer Details තුළ Edit Customer, Edit Repair Job සහ Add a New Device buttons ඇත.
- Duplicate customer check: Name / Phone / NIC එකක් හෝ ගැළපුණොත් save කිරීම නවතා warning පෙන්වයි.
- Add a New Device සඳහා customer-devices-migration.sql එක D1 වෙත එක් වරක් apply කරන්න.
- Edit Repair Job button එක දැනට Repair Jobs module සම්බන්ධ නොමැති බව දන්වයි; Repair Jobs module එක පසුව සම්බන්ධ කළ යුතුය.


CUSTOMER DETAILS PAGE UPDATE
- Clicking a customer row or View Details opens that customer in a separate browser tab.
- The separate page shows a compact customer summary, device list, selected-device actions, and previous-jobs area.
- Selecting a device shows Add Quotation For This Job, Add Invoice For This Job, and Edit This Job.
- Quotation and invoice actions prefill the customer and add the selected device description as the first line item.
- Edit This Job updates the selected device record in customer_devices.
- No new SQL migration is required for this update. The existing customer-devices-migration.sql must already have been applied for device features.
- Previous Jobs is informational only because a Repair Jobs database module/table is not included in this version.


JOB STATUS UPDATE (NEW)
-----------------------
Run job-status-migration.sql ONCE against the same Cloudflare D1 database bound as DB.
This adds a status field to each customer device. Existing devices default to Pending.
Available statuses:
1. Pending
2. Customer not received
3. Completed / Done

After the migration succeeds, deploy the updated ZIP.
Do not run job-status-migration.sql more than once; SQLite will report a duplicate column if repeated.

CUSTOMER DUPLICATE PREVENTION (UPDATED)
---------------------------------------
New customer registration is blocked when an existing record has a matching
Customer Name OR Phone Number OR NIC Number. Matching ignores name letter case
and surrounding spaces, phone formatting characters, and NIC letter case/spaces.
The API returns HTTP 409 and the message "This customer was already added".
This prevents duplicate records from being saved. Existing duplicate records
already in D1 are not automatically deleted or merged.
