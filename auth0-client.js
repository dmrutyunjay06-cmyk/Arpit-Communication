/* Auth0 customer portal. Public client-side values only; API secrets stay in Cloudflare. */
(function(){
"use strict";
const AUTH0_DOMAIN="dev-ge3kqtml77xmhrw3.us.auth0.com";
const AUTH0_CLIENT_ID="bietpG3tFYtpKNSaOAaXEIXKdZlJOSK0";
const AUTH0_AUDIENCE="https://arpit-communication-api";
const $=id=>document.getElementById(id);
let auth0=null,currentService="",busy=false;
const statuses={received:"Received",reviewing:"Under review",documents_required:"Documents required",in_progress:"In progress",completed:"Completed",rejected:"Rejected"};
function say(el,msg){if(el)el.textContent=msg}
async function setup(){
 try{
  if(!window.auth0||!window.auth0.createAuth0Client)throw new Error("Auth0 SDK did not load. Refresh the page.");
  auth0=await window.auth0.createAuth0Client({domain:AUTH0_DOMAIN,clientId:AUTH0_CLIENT_ID,authorizationParams:{redirect_uri:location.origin+location.pathname,audience:AUTH0_AUDIENCE,scope:"openid profile email"}});
  if(location.search.includes("code=")&&location.search.includes("state=")){await auth0.handleRedirectCallback();history.replaceState({},document.title,location.pathname+location.hash)}
  if(await auth0.isAuthenticated())await signedIn();else signedOut();
 }catch(e){say($("auth-status"),e.message||"Login setup failed.");}
}
function signedOut(){ $("account-btn").textContent="Customer login";$("account-btn").onclick=login; }
async function login(){await auth0.loginWithRedirect({authorizationParams:{redirect_uri:location.origin+location.pathname,audience:AUTH0_AUDIENCE,screen_hint:"login"}})}
async function signup(){await auth0.loginWithRedirect({authorizationParams:{redirect_uri:location.origin+location.pathname,audience:AUTH0_AUDIENCE,screen_hint:"signup"}})}
async function logout(){await auth0.logout({logoutParams:{returnTo:location.origin+location.pathname}})}
async function token(){if(!auth0||!(await auth0.isAuthenticated())){await login();throw new Error("Please sign in.");}return auth0.getTokenSilently({authorizationParams:{audience:AUTH0_AUDIENCE}})}
async function api(url,opts={}){const t=await token();const h=new Headers(opts.headers||{});h.set("Authorization","Bearer "+t);if(opts.body&&!(opts.body instanceof FormData))h.set("Content-Type","application/json");const r=await fetch(url,{...opts,headers:h});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||"Request failed ("+r.status+")");return j}
async function signedIn(){
 $("account-btn").textContent="My account";$("account-btn").onclick=openDashboard;
 try{const me=await api("/api/me");$("auth-status").textContent="Signed in as "+(me.user.name||me.user.email);$("admin-link").hidden=!me.user.isAdmin;}catch(e){say($("auth-status"),e.message)}
}
window.ACAuth={login,signup,logout,api,token,openDashboard};
function showAccount(){ $("account-dialog").showModal(); }
async function openDashboard(){showAccount();$("account-content").innerHTML='<p>Loading your orders…</p>';try{const me=await api("/api/me");const data=me.user.isAdmin?await api("/api/admin/orders"):await api("/api/orders");renderOrders(data.orders||[],me.user.isAdmin)}catch(e){$("account-content").textContent=e.message}}
function renderOrders(orders,admin){
 const box=$("account-content");
 if(!orders.length){box.innerHTML="<p>No orders yet. Choose a service and submit your documents to get started.</p>";return}
 box.innerHTML=orders.map(o=>'<article class="order-item"><div class="order-head"><b>'+safe(o.service_name)+'</b><span class="order-status">'+safe(statuses[o.status]||o.status)+'</span></div><small>Order '+safe(o.id)+' · '+safe(o.customer_name)+' · '+safe(o.mobile)+' · '+safe(o.created_at)+' · '+o.document_count+' file(s)</small><p>'+safe(o.notes||"No additional notes")+'</p><div class="order-actions"><button class="x" data-docs="'+safe(o.id)+'">View documents</button>'+(admin?'<select data-status="'+safe(o.id)+'">'+Object.keys(statuses).map(s=>'<option value="'+s+'" '+(o.status===s?'selected':'')+'>'+statuses[s]+'</option>').join("")+'</select><button class="x" data-save="'+safe(o.id)+'">Update</button>':"")+'</div></article>').join("");
 box.querySelectorAll("[data-docs]").forEach(b=>b.onclick=()=>downloadDocs(b.dataset.docs));
 box.querySelectorAll("[data-save]").forEach(b=>b.onclick=async()=>{const id=b.dataset.save,status=box.querySelector('[data-status="'+id+'"]').value;b.disabled=true;try{await api("/api/admin/orders",{method:"PATCH",body:JSON.stringify({id,status})});await openDashboard()}catch(e){alert(e.message)}finally{b.disabled=false}});
}
async function downloadDocs(orderId){
 try{const data=await api("/api/admin/orders");const order=data.orders.find(o=>o.id===orderId);if(!order)throw new Error("Order not found");const ids=await api("/api/order-documents?orderId="+encodeURIComponent(orderId));if(!ids.documents.length){alert("No documents uploaded.");return}for(const d of ids.documents){const t=await token();const r=await fetch("/api/documents?id="+encodeURIComponent(d.id),{headers:{Authorization:"Bearer "+t}});if(!r.ok)throw new Error("Could not download "+d.name);const a=document.createElement("a"),u=URL.createObjectURL(await r.blob());a.href=u;a.download=d.name;a.click();URL.revokeObjectURL(u)}}catch(e){alert(e.message)}
}
function safe(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
window.ACServiceOrder=async function(service){
 currentService=service;
 if(!(await auth0?.isAuthenticated())){await login();return}
 $("order-service").textContent=service;$("service-order-form").reset();$("order-files").value="";$("order-dialog").showModal();
};
document.addEventListener("click",e=>{
 if(e.target.id==="account-btn")openDashboard();
 if(e.target.id==="order-from-service")window.ACServiceOrder(document.getElementById("dt").textContent);
 if(e.target.id==="welcome-login"){$("welcome-dialog").close();login()}
 if(e.target.id==="welcome-close")$("welcome-dialog").close();
 if(e.target.id==="account-close")$("account-dialog").close();
 if(e.target.id==="order-close")$("order-dialog").close();
 if(e.target.id==="logout-btn")logout();
 if(e.target.id==="signup-btn")signup();
 if(e.target.id==="admin-link")openDashboard();
});
$("service-order-form").addEventListener("submit",async e=>{
 e.preventDefault();if(busy)return;busy=true;const btn=$("order-submit");btn.disabled=true;btn.textContent="Submitting…";
 try{
  const form=new FormData(e.currentTarget),files=$("order-files").files;
  if(files.length>5)throw new Error("Please upload up to 5 files per order.");
  for(const f of files)if(f.size>8*1024*1024)throw new Error(f.name+" is over 8 MB.");
  const result=await api("/api/orders",{method:"POST",body:JSON.stringify({serviceName:currentService,customerName:form.get("customerName"),mobile:form.get("mobile"),notes:form.get("notes")})});
  for(const file of files){const fd=new FormData();fd.append("orderId",result.order.id);fd.append("file",file);await api("/api/documents",{method:"POST",body:fd})}
  $("order-dialog").close();alert("Your request was submitted. Order ID: "+result.order.id);openDashboard();
 }catch(err){alert(err.message||"Could not submit order.")}finally{busy=false;btn.disabled=false;btn.textContent="Submit service request"}
});
document.addEventListener("DOMContentLoaded",setup);
})();
