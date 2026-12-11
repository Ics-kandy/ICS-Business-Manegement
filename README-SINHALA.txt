INET BUSINESS SYSTEM – SINGLE HTML BUILD

ප්‍රධාන Application එක index.html තුළ ඇත. Dashboard, Customers, Customer Registration, Quotations, Invoices සහ Inventory placeholder එක එකම index.html තුළින් පෙන්වයි.

Cloudflare Pages Functions සහ Authentication functions/ තුළ තබා ඇත. දැනට ඇති D1 binding නම DB සහ SESSION_SECRET වෙනස් නොකරන්න.

මෙම ZIP එක Extract කර එහි ඇතුළත Files සියල්ල GitHub repository root එකට upload කරන්න. ZIP එකම upload නොකරන්න. Cloudflare Pages build command හිස්ව තබා output directory ලෙස / භාවිතා කරන්න.

Website එකේ root URL එකෙන් Login කරන්න. Login සාර්ථක වූ විට එකම SPA එකට යයි.

සටහන: Inventory menu/section එක දැනට placeholder එකකි. ලබාදුන් V18 source එකේ Inventory database හෝ actions නොතිබූ නිසා ඒවා අලුතින් උපකල්පනය කර එකතු කර නැත.


INVENTORY MODULE UPDATE
1. Run inventory-migration.sql once against the existing Cloudflare D1 database bound as DB.
2. Keep the existing DB binding and SESSION_SECRET. Do not recreate the database.
3. Upload the updated index.html, functions/api/inventory.js and inventory-migration.sql. Keep all existing auth and customer files.
4. Inventory supports products, opening stock, weighted-average cost, stock adjustments, negative-stock warning/override, stock movement history, low-stock alerts and customer return inspection.
5. Automatic deductions from Sales and Repair Jobs, supplier purchasing and serial-number entry workflows are not connected in this step.


LOGIN REDIRECT FIX
- Password verification now uses PBKDF2-HMAC-SHA256 with 210,000 iterations to match auth-migration.sql.
- Successful login redirects to /#dashboard, the single-page application route. It no longer redirects to the removed dashboard.html file.
- Existing D1 database and SESSION_SECRET are retained. Do not rerun auth-migration.sql or reset the owner account for this code fix.
