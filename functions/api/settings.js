const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const DEFAULTS = {
  profile:{businessName:"INET COMPUTER SYSTEMS",phone:"077 236 3599",email:"mail4inets@gmail.com",logo:""},
  general:{currency:"LKR",dateFormat:"YYYY-MM-DD",language:"English"},
  paymentMethods:["Cash","Bank Transfer","Card","Cheque","Bank Payment"],
  theme:"default"
};
const ALLOWED_THEMES = new Set(["default","ocean","dark","emerald","purple","teal"]);
const ALLOWED_METHODS = new Set(["Cash","Bank Transfer","Card","Cheque","Bank Payment"]);
function cleanText(v,max){return String(v??"").trim().slice(0,max);}
export async function onRequest({request,env}) {
  if(!env.DB) return json({success:false,error:"D1 binding 'DB' is missing."},500);
  try {
    if(request.method === "GET") {
      const result = await env.DB.prepare("SELECT setting_key, setting_value FROM app_settings").all();
      const data = {...DEFAULTS};
      for(const row of (result.results||[])) {
        try { data[row.setting_key] = JSON.parse(row.setting_value); } catch {}
      }
      return json({success:true,settings:data,hasStoredSettings:(result.results||[]).length>0});
    }
    if(request.method !== "PUT") return json({success:false,error:"Method not allowed."},405);
    const body = await request.json();
    const updates = {};
    if(body.profile && typeof body.profile === "object") {
      const profile = {
        businessName:cleanText(body.profile.businessName,100),
        phone:cleanText(body.profile.phone,40),
        email:cleanText(body.profile.email,160),
        logo:typeof body.profile.logo === "string" ? body.profile.logo : ""
      };
      if(!profile.businessName) return json({success:false,error:"Business name is required."},400);
      if(profile.logo.length > 2100000 || (profile.logo && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(profile.logo))) return json({success:false,error:"Logo must be a supported image smaller than 1.5 MB."},400);
      updates.profile = profile;
    }
    if(body.general && typeof body.general === "object") {
      const currency = cleanText(body.general.currency,3), dateFormat = cleanText(body.general.dateFormat,20), language = cleanText(body.general.language,20);
      if(!["LKR","USD"].includes(currency) || !["YYYY-MM-DD","DD/MM/YYYY","DD-MM-YYYY"].includes(dateFormat) || !["English","Sinhala"].includes(language)) return json({success:false,error:"Invalid general preferences."},400);
      updates.general = {currency,dateFormat,language};
    }
    if(Array.isArray(body.paymentMethods)) {
      if(body.paymentMethods.some(v=>!ALLOWED_METHODS.has(v))) return json({success:false,error:"Invalid payment method."},400);
      updates.paymentMethods = [...new Set(body.paymentMethods)];
    }
    if(typeof body.theme === "string") {
      if(!ALLOWED_THEMES.has(body.theme)) return json({success:false,error:"Invalid theme."},400);
      updates.theme = body.theme;
    }
    if(!Object.keys(updates).length) return json({success:false,error:"No valid settings were supplied."},400);
    const now = new Date().toISOString();
    const statements = Object.entries(updates).map(([key,value]) => env.DB.prepare(`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=excluded.updated_at`).bind(key,JSON.stringify(value),now));
    await env.DB.batch(statements);
    const result = await env.DB.prepare("SELECT setting_key, setting_value FROM app_settings").all();
    const data = {...DEFAULTS};
    for(const row of (result.results||[])) { try { data[row.setting_key] = JSON.parse(row.setting_value); } catch {} }
    return json({success:true,message:"Settings saved to D1.",settings:data});
  } catch(error) { return json({success:false,error:"Could not process settings in D1.",detail:error.message},500); }
}
