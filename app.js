const $=id=>document.getElementById(id);
const defaults={Repair:["Laptop & Desktop Repair","Hardware Upgrade"],Service:["CCTV Installation","Networking","Social Media Marketing","Software Troubleshooting","Starlink"],Sales:["Computer Sales"]};
let categories=JSON.parse(JSON.stringify(defaults)),accessories=["Battery","Power Cable","Charger","Bag"];
const demoId="INET-CUS-"+String(Math.floor(100000+Math.random()*900000));
$("customerId").textContent=demoId;
function renderSubs(){const list=categories[$("businessType").value]||[];$("subcategory").innerHTML="";(list.length?list:["No subcategories"]).forEach(v=>$("subcategory").add(new Option(v,v)));renderServiceFields();}
function renderServiceFields(){
 const sub=$("subcategory").value||"", isStar=sub==="Starlink", isDevice=["Laptop & Desktop Repair","Hardware Upgrade","Computer Sales"].includes(sub);
 $("detailsHeading").textContent=isStar?"Starlink Service Details":isDevice?(sub==="Computer Sales"?"Sales Product Details":"Product Details"):sub+" Details";
 $("deviceFields").classList.toggle("hidden",!isDevice);
 $("starlinkFields").classList.toggle("hidden",!isStar);
 $("otherServiceFields").classList.toggle("hidden",isDevice||isStar);
 $("servicePlaceLabel").textContent=sub==="CCTV Installation"||sub==="Networking"?"Installation Address":"Service Location";
 $("serviceDescriptionLabel").textContent=sub==="Social Media Marketing"?"Marketing Requirements":"Service Details";
}
$("businessType").addEventListener("change",renderSubs);
$("subcategory").addEventListener("change",renderServiceFields);
$("addSubcategory").onclick=()=>{let v=$("newSubcategory").value.trim(),c=$("businessType").value;if(!v)return;if(!categories[c].some(x=>x.toLowerCase()===v.toLowerCase()))categories[c].push(v);$("newSubcategory").value="";renderSubs();$("subcategory").value=v;renderServiceFields();};
$("removeSubcategory").onclick=()=>{let c=$("businessType").value,v=$("subcategory").value;categories[c]=categories[c].filter(x=>x!==v);renderSubs();};
$("addPhone").onchange=e=>$("secondPhone").classList.toggle("hidden",!e.target.checked);
function renderAccessories(){let root=$("accessoryList");root.innerHTML="";accessories.forEach(v=>{let label=document.createElement("label");label.className="accessory";let cb=document.createElement("input");cb.type="checkbox";cb.value=v;cb.className="accessory-check";let span=document.createElement("span");span.textContent=v;label.append(cb,span);root.append(label);});}
$("addAccessory").onclick=()=>{let v=$("newAccessory").value.trim();if(!v)return;if(!accessories.some(x=>x.toLowerCase()===v.toLowerCase()))accessories.push(v);$("newAccessory").value="";renderAccessories();};
const brandNames=["Dell","Dell Alienware","Dell Latitude","Dell Inspiron","HP","HP EliteBook","Lenovo","ThinkPad","ASUS","Acer","MSI","Apple","Samsung","Toshiba"];
$("brand").oninput=()=>{let q=$("brand").value.toLowerCase(),box=$("suggestions");box.innerHTML="";if(!q){box.classList.add("hidden");return;}let matches=brandNames.filter(x=>x.toLowerCase().includes(q)).slice(0,7);matches.forEach(v=>{let d=document.createElement("div");d.className="suggestion";d.textContent=v;d.onclick=()=>{$("brand").value=v;box.classList.add("hidden");};box.append(d);});if(!matches.length){let d=document.createElement("div");d.className="suggestion";d.textContent="No match — you can enter your own brand.";box.append(d);}box.classList.remove("hidden");};
document.addEventListener("click",e=>{if(!e.target.closest(".autocomplete"))$("suggestions").classList.add("hidden");if(!e.target.closest(".account"))$("accountMenu").classList.remove("open");});
$("accountButton").onclick=()=>$("accountMenu").classList.toggle("open");
function checkedAccessories(){return [...document.querySelectorAll(".accessory-check:checked")].map(x=>x.value);}
function prepareReceipt(){
 const sub=$("subcategory").value||"—";
 const isStar=sub==="Starlink";
 const isDevice=["Laptop & Desktop Repair","Hardware Upgrade","Computer Sales"].includes(sub);
 const desc=isStar?$("starlinkDescription").value:(isDevice?$("serviceDescription").value:$("otherServiceDescription").value);
 const values={
  rId:demoId,rDate:new Date().toLocaleString(),rName:$("customerName").value||"—",
  rPhone:$("contactNumber").value||"—",rOther:$("addPhone").checked?$("secondPhone").value||"—":"—",
  rNic:$("nic").value||"—",rCategory:$("businessType").value,rSub:sub,
  rProduct:isStar?($("starlinkPlan").value||"Starlink Kit"):isDevice?$("productType").value:"—",
  rBrand:isDevice?($("brand").value||"—"):"—",
  rModel:isDevice?($("model").value||"—"):"—",
  rSerial:isStar?($("starlinkSerial").value||"—"):isDevice?($("serial").value||"—"):"—",
  rDescription:desc||"—"
 };
 Object.entries(values).forEach(([id,v])=>$(id).textContent=v);
 $("rAccessories").innerHTML="";
 const selected=checkedAccessories();
 (selected.length?selected:["None selected"]).forEach(v=>{let li=document.createElement("li");li.textContent=v;$("rAccessories").append(li);});
}
$("printReceipt").onclick=()=>{prepareReceipt();window.print();};
$("save").onclick=()=>{let missing=[];if(!$("customerName").value.trim())missing.push("Customer Name");if(!$("contactNumber").value.trim())missing.push("Contact Number");const sub=$("subcategory").value;if(["Laptop & Desktop Repair","Hardware Upgrade","Computer Sales"].includes(sub)&&!$("brand").value.trim())missing.push("Brand");$("status").textContent=missing.length?"Please complete: "+missing.join(", "):"Demo validation passed. No database is connected and nothing was stored.";};
$("saveNew").onclick=()=>{["customerName","contactNumber","secondPhone","nic","brand","model","serial","serviceDescription","serviceLocation","serviceDate","otherServiceDescription","otherServiceNotes","starlinkSerial","routerSerial","starlinkPlan","starlinkDate","starlinkAddress","starlinkDescription"].forEach(id=>{if($(id))$(id).value="";});$("addPhone").checked=false;$("secondPhone").classList.add("hidden");document.querySelectorAll(".accessory-check").forEach(x=>x.checked=false);$("status").textContent="Form cleared for a new demo entry. No data was saved.";};
renderSubs();renderAccessories();
