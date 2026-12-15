INET VERSION 41 – NAVIGATION FIX

මෙම ZIP එකේ ප්‍රධාන නිවැරදි කිරීම:
- Sidebar Navigation එක capture-phase click handler එකකින් bind කර ඇත.
- Purchases, Payments & Income සහ Settings සඳහා නිවැරදි SPA route/template initialization එක යොදා ඇත.
- Purchases සහ Inventory initialization දෙවරක් ක්‍රියාත්මක වීම වැළැක්වීය.
- Browser Back/Forward සහ URL hash වෙනස්වීම් සඳහා route handling එක එක් කර ඇත.

Deploy:
1. ZIP එක Extract කරන්න.
2. Project එකේ සියලුම files/folders GitHub repository root එකට upload/replace කරන්න.
3. Cloudflare Pages deployment එක සාර්ථක වනතුරු රැඳී සිටින්න.
4. Browser එකේ Ctrl+Shift+R (hard refresh) කරන්න.
5. Sidebar එකෙන් Dashboard, Customers, Quotations, Invoices, Inventory, Purchases, Payments & Income, Settings එකින් එක පරීක්ෂා කරන්න.

සටහන:
- මෙය Navigation/SPA routing නිවැරදි කිරීමකි.
- Purchases සහ Payments & Income records දැනට localStorage demo data ලෙස පවතී; D1 synchronization මෙම ZIP එකෙන් සම්පූර්ණ කර නැත.
- Settings API route нь functions/api/settings.js; D1 migration settings-migration.sql.
- Cloudflare Pages live deployment дээр test කර නැත; deploy කළ පසු live verification අවශ්‍යය.
