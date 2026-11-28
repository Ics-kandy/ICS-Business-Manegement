const $ = id => document.getElementById(id);
$("todayDate").textContent = new Date().toLocaleDateString(undefined,{weekday:"short",year:"numeric",month:"short",day:"numeric"});
$("year").textContent = new Date().getFullYear();
$("accountButton").addEventListener("click",()=>$("accountMenu").classList.toggle("open"));
document.addEventListener("click",e=>{if(!e.target.closest(".account-wrap"))$("accountMenu").classList.remove("open")});
let toastTimer;
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2400);}
$("viewActivities").addEventListener("click",()=>toast("Activity history page will be connected in a later stage."));
document.querySelectorAll('.quick-action[href="#"]').forEach(a=>a.addEventListener("click",e=>{e.preventDefault();toast("This module is planned for a future development stage.");}));
