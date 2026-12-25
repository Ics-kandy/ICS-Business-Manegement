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

INVENTORY MODULE – D1 API CONNECTION (NEW IN V39)
-------------------------------------------------
Inventory placeholder එක වෙනුවට live D1 Inventory module එකක් එක් කර ඇත.

1. Cloudflare Dashboard > Workers & Pages > D1 > ඔබගේ දැනට භාවිතා කරන database එක තෝරන්න.
2. Console එකේ inventory-migration.sql file එකේ SQL එක සම්පූර්ණයෙන් එක් වරක් run කරන්න.
3. දැනට ඇති D1 binding නම DB ලෙසම තබන්න. අලුත් database එකක් හෝ binding එකක් සාදන්න එපා.
4. ZIP එක extract කර සියලු files GitHub repository root එකට upload/commit කර deploy කරන්න.
5. Login වී Inventory වෙත යන්න. Add Product මගින් product එකක් සහ opening stock එකක් save කරන්න.
6. Stock Receiving මගින් දැනට ඇති product එකකට ලැබුණු stock ප්‍රමාණය එක් කරන්න.

Inventory API endpoints:
- GET /api/inventory                 – D1 statistics සහ product list
- POST /api/inventory/products       – Add product + optional opening stock
- POST /api/inventory/stock          – Receive stock for an existing product

Product fields: Product Name, Category, Brand, Model/Variant, Unit, Cost Price,
Selling Price, Opening Stock සහ Low Stock Alert Level.

Stock movements OPENING / RECEIVE ලෙස සටහන් වේ. Stock value එක Cost Price ×
Available Quantity ලෙස ගණනය වේ. Stock receiving විට product එකේ Cost Price
අලුත් received unit cost එකට update වේ; පෙර stock movements වෙනස් නොවේ.

IMPORTANT: inventory-migration.sql එක පමණක් අලුත් migration එකයි. එය එකම D1
Database එකට එක් වරක් පමණක් run කරන්න. Existing customer/auth/document tables
වෙනස් නොකරයි. DB binding සහ SESSION_SECRET වෙනස් නොකරන්න.

SETTINGS MODULE – CLOUDFLARE D1 CONNECTION (NEW)
------------------------------------------------
Settings data දැන් browser localStorage වෙනුවට දැනට භාවිතා කරන D1 database එකේ app_settings table එකට save/load වේ.

1. Cloudflare Dashboard > Workers & Pages > D1 වෙත යන්න.
2. දැනට INET System එක භාවිතා කරන D1 database එකම තෝරන්න (අලුත් database එකක් සාදන්න එපා).
3. settings-migration.sql file එකේ SQL එක සම්පූර්ණයෙන් එක් වරක් පමණක් Run කරන්න.
4. දැනට තිබෙන D1 binding නම DB ලෙසම තබන්න.
5. ZIP එක Extract කර සියලු files GitHub repository root එකට upload/commit කර Cloudflare Pages deploy කරන්න.
6. Login වී Settings වෙත ගොස් Business Profile, General Settings, Payment Methods සහ Theme save කර පරීක්ෂා කරන්න.

API:
- GET /api/settings  – D1 settings load කිරීම
- PUT /api/settings  – Settings D1 වෙත save කිරීම

සටහන්:
- Settings API එක දැනට ඇති authentication middleware යටතේ ආරක්ෂා කර ඇත.
- Business profile, logo, general preferences, payment methods සහ theme D1 තුළ save වේ.
- User Management තවම informational only වේ; මෙය user accounts/permissions වෙනස් නොකරයි.
- Backup & Restore මෙම update එකට ඇතුළත් නොවේ.
- settings-migration.sql එක එකම D1 database එකට එක් වරක් පමණක් run කරන්න.
