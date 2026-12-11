/* Auth0 sign-in + Supabase customer portal. No server secrets belong in this file. */
(function () {
  "use strict";
  const AUTH0_DOMAIN = "dev-ge3kqtml77xmhrw3.us.auth0.com";
  const AUTH0_CLIENT_ID = "bietpG3tFYtpKNSaOAaXEIXKdZlJOSK0";
  const SUPABASE_URL = "https://fpwmzcojnnbckjwogrsh.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pnWi5-f5Zyav_07M4zpYEg_a3v9Zwxu";
  const ROLE_CLAIM = "https://arpit-communication.app/roles";
  const $ = (id) => document.getElementById(id);
  const statuses = {received:"Received",reviewing:"Under review",documents_required:"Documents required",in_progress:"In progress",completed:"Completed",rejected:"Rejected"};
  let auth0 = null, supabase = null, currentService = "", busy = false, setupPromise = null;
  const safe = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const say = (el, msg) => { if (el) el.textContent = msg; };
  const configured = () => !SUPABASE_URL.includes("YOUR_PROJECT_REF") && !SUPABASE_PUBLISHABLE_KEY.includes("YOUR_SUPABASE_PUBLISHABLE_KEY");

  async function accessToken() {
    if (!auth0 || !(await auth0.isAuthenticated())) throw new Error("Please sign in first.");
    const claims = await auth0.getIdTokenClaims();
    if (!claims || !claims.__raw) throw new Error("Could not get your secure sign-in token.");
    return claims.__raw;
  }
  function loadAuth0Sdk() {
    if (window.auth0?.createAuth0Client) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-ac-auth0-fallback="true"]');
      const script = existing || document.createElement("script");
      const finish = () => window.auth0?.createAuth0Client
        ? resolve()
        : reject(new Error("Auth0 SDK loaded but createAuth0Client is unavailable."));
      script.addEventListener("load", finish, {once:true});
      script.addEventListener("error", () => reject(new Error("Could not load the Auth0 login library. Check your connection and refresh.")), {once:true});
      if (!existing) {
        script.src = "https://cdn.auth0.com/js/auth0-spa-js/2.31/auth0-spa-js.production.js";
        script.async = true;
        script.dataset.acAuth0Fallback = "true";
        document.head.appendChild(script);
      }
    });
  }
  async function setup() {
    try {
      await loadAuth0Sdk();
      auth0 = await window.auth0.createAuth0Client({
        domain: AUTH0_DOMAIN, clientId: AUTH0_CLIENT_ID,
        authorizationParams: {redirect_uri: location.origin + location.pathname, scope:"openid profile email"},
        cacheLocation:"memory"
      });
      if (location.search.includes("code=") && location.search.includes("state=")) {
        await auth0.handleRedirectCallback();
        history.replaceState({}, document.title, location.pathname + location.hash);
      }
      if (!window.supabase?.createClient) throw new Error("Supabase library did not load.");
      if (configured()) {
        supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {accessToken});
      }
      if (await auth0.isAuthenticated()) await signedIn();
      else signedOut();
      await loadPublicContent();
    } catch (e) { say($("auth-status"), e.message || "Login setup failed."); }
  }
  function signedOut() {
    $("account-btn").textContent = "Customer login";
    $("admin-link").hidden = true; if($("admin-appointments-tab")) $("admin-appointments-tab").hidden = true; $("logout-btn").hidden = true; $("signup-btn").hidden = false;
    say($("auth-status"), "Sign in to submit service requests and view your orders.");
  }
  function startSetup() {
    if (!setupPromise) setupPromise = setup();
    return setupPromise;
  }
  async function login(hint) {
    await startSetup();
    if (!auth0) throw new Error("Login could not initialize. Check the status message and refresh the page.");
    await auth0.loginWithRedirect({authorizationParams:{redirect_uri:location.origin+location.pathname,...(hint?{screen_hint:hint}:{})}});
  }
  async function logout() { if (auth0) await auth0.logout({logoutParams:{returnTo:location.origin+location.pathname}}); }
  async function signedIn() {
    $("account-btn").textContent = "My account"; $("logout-btn").hidden = false; $("signup-btn").hidden = true;
    try {
      if (!supabase) throw new Error("The shop owner must finish Supabase setup before orders can be submitted.");
      const claims = await auth0.getIdTokenClaims();
      const {error} = await supabase.from("orders").select("id").limit(1);
      if (error) throw error;
      const admin = Array.isArray(claims[ROLE_CLAIM]) && claims[ROLE_CLAIM].includes("admin");
      $("admin-link").hidden = !admin; if($("admin-appointments-tab")) $("admin-appointments-tab").hidden = !admin;
      say($("auth-status"), "Signed in as " + (claims.name || claims.email || "customer") + (admin ? " · Admin access" : ""));
    } catch (e) { say($("auth-status"), e.message); }
  }
  async function openDashboard() {
    $("account-dialog").showModal(); $("account-content").textContent = "Loading your orders…";
    try {
      if (!supabase) throw new Error("Customer portal setup is not complete yet.");
      const claims = await auth0.getIdTokenClaims();
      const admin = Array.isArray(claims[ROLE_CLAIM]) && claims[ROLE_CLAIM].includes("admin");
      let q = supabase.from("orders").select("id,service_name,customer_name,mobile,notes,status,created_at").order("created_at",{ascending:false}).limit(300);
      if (!admin) q = q.eq("auth0_sub", claims.sub);
      const {data,error} = await q; if (error) throw error;
      await renderOrders(data || [], admin);\n      await addCustomerAppointments(claims);\n      if(admin) await addAdminDashboard();
    } catch (e) { say($("account-content"), e.message); }
  }
  async function renderOrders(orders, admin) {
    const box = $("account-content");
    if (!orders.length) { box.textContent = "No orders yet. Choose a service and submit your documents to get started."; return; }
    const ids = orders.map(o=>o.id);
    const {data:docs,error} = await supabase.from("documents").select("order_id,id,original_name,size_bytes").in("order_id",ids);
    if (error) throw error;
    const counts={}; (docs||[]).forEach(d=>counts[d.order_id]=(counts[d.order_id]||0)+1);
    box.innerHTML=orders.map(o=>'<article class="order-item"><div class="order-head"><b>'+safe(o.service_name)+'</b><span class="order-status">'+safe(statuses[o.status]||o.status)+'</span></div><small>Order '+safe(o.id)+' · '+safe(o.customer_name)+' · '+safe(o.mobile)+' · '+safe(new Date(o.created_at).toLocaleString())+' · '+(counts[o.id]||0)+' file(s)</small><p>'+safe(o.notes||"No additional notes")+'</p><div class="order-actions"><button class="x" data-docs="'+safe(o.id)+'">View / download documents</button>'+(admin?'<select data-status="'+safe(o.id)+'">'+Object.keys(statuses).map(s=>'<option value="'+s+'" '+(o.status===s?'selected':'')+'>'+statuses[s]+'</option>').join("")+'</select><button class="x" data-save="'+safe(o.id)+'">Update status</button>':"")+'</div></article>').join("");
    box.querySelectorAll("[data-docs]").forEach(b=>b.addEventListener("click",()=>downloadDocs(b.dataset.docs)));
    box.querySelectorAll("[data-save]").forEach(b=>b.addEventListener("click",async()=>{
      const id=b.dataset.save,status=box.querySelector('[data-status="'+id+'"]').value;b.disabled=true;
      try { const {error}=await supabase.from("orders").update({status,updated_at:new Date().toISOString()}).eq("id",id);if(error)throw error;await openDashboard(); }
      catch(e){alert(e.message);} finally{b.disabled=false;}
    }));
  }
  async function downloadDocs(orderId) {
    const {data,error}=await supabase.from("documents").select("storage_path,original_name").eq("order_id",orderId);
    if(error){alert(error.message);return;} if(!data?.length){alert("No documents uploaded.");return;}
    for(const d of data){const r=await supabase.storage.from("customer-documents").download(d.storage_path);if(r.error){alert(r.error.message);continue;}const url=URL.createObjectURL(r.data),a=document.createElement("a");a.href=url;a.download=d.original_name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }

  const apptLabels={requested:"Requested",confirmed:"Confirmed",completed:"Completed",cancelled:"Cancelled"};
  async function loadPublicContent(){
    if(!supabase)return;
    try{
      const [rv,up]=await Promise.all([supabase.from("reviews").select("id,customer_name,rating,message,created_at").eq("approved",true).order("created_at",{ascending:false}).limit(12),supabase.from("announcements").select("id,title,message,created_at").eq("active",true).order("created_at",{ascending:false}).limit(12)]);
      if(rv.error)throw rv.error;if(up.error)throw up.error;
      const reviews=(rv.data||[]).map(r=>'<article class="feature-card"><div class="stars">'+("★".repeat(Math.max(1,Math.min(5,Number(r.rating)||5))))+'</div><b>'+safe(r.customer_name)+'</b><p>'+safe(r.message)+'</p></article>').join("")||'<div class="box">No approved reviews yet. Share your experience.</div>';
      const updates=(up.data||[]).map(a=>'<article class="feature-card"><div class="eb">LATEST UPDATE</div><h3>'+safe(a.title)+'</h3><p>'+safe(a.message)+'</p><small>'+safe(new Date(a.created_at).toLocaleDateString())+'</small></article>').join("")||'<div class="box">No new announcements right now.</div>';
      ["public-reviews","home-review-preview"].forEach(id=>{if($(id))$(id).innerHTML=reviews;});
      ["public-updates","home-update-preview"].forEach(id=>{if($(id))$(id).innerHTML=updates;});
    }catch(e){["public-reviews","home-review-preview"].forEach(id=>{if($(id))$(id).textContent="Reviews will appear here once configured.";});["public-updates","home-update-preview"].forEach(id=>{if($(id))$(id).textContent="Updates will appear here once configured.";});console.warn(e);}
  }
  async function addCustomerAppointments(claims){
    const {data,error}=await supabase.from("appointments").select("id,service_name,preferred_date,preferred_time,status,notes").eq("auth0_sub",claims.sub).order("created_at",{ascending:false}).limit(30);
    if(error)throw error;
    const el=document.createElement("section");el.className="admin-panel";el.innerHTML="<h3>My appointments</h3>"+((data||[]).map(a=>'<div class="admin-row"><b>'+safe(a.service_name)+'</b><span>'+safe(a.preferred_date)+' · '+safe(a.preferred_time)+' · '+safe(apptLabels[a.status]||a.status)+'</span><small>'+safe(a.notes||"No notes")+'</small></div>').join("")||"<p>No appointments booked yet.</p>");
    $("account-content").appendChild(el);
  }
  async function openAppointmentsPage(){
    const msg=$("appointments-page-message"),list=$("appointments-page-list");
    if(!msg||!list)return;
    msg.textContent="Loading appointments…";list.innerHTML="";
    try{
      await startSetup();
      if(!auth0||!(await auth0.isAuthenticated()))throw new Error("Please sign in with the admin account.");
      const claims=await auth0.getIdTokenClaims();
      const admin=Array.isArray(claims[ROLE_CLAIM])&&claims[ROLE_CLAIM].includes("admin");
      if(!admin)throw new Error("Admin access is required to view all customer appointments.");
      if(!supabase)throw new Error("Supabase is not configured yet.");
      const {data,error}=await supabase.from("appointments").select("id,customer_name,mobile,service_name,preferred_date,preferred_time,status,notes,created_at").order("created_at",{ascending:false}).limit(200);
      if(error)throw error;
      const rows=data||[];
      list.innerHTML=rows.map(a=>'<article class="admin-row"><div class="order-head"><b>'+safe(a.customer_name)+' · '+safe(a.service_name)+'</b><span class="order-status">'+safe(apptLabels[a.status]||a.status)+'</span></div><span>'+safe(a.mobile)+' · '+safe(a.preferred_date)+' · '+safe(a.preferred_time)+'</span><small>'+safe(a.notes||"No notes")+'</small><div class="order-actions"><select data-page-appt="'+safe(a.id)+'">'+Object.keys(apptLabels).map(s=>'<option value="'+s+'" '+(a.status===s?'selected':'')+'>'+apptLabels[s]+'</option>').join("")+'</select><button class="x" data-page-appt-save="'+safe(a.id)+'">Save status</button></div></article>').join("")||"<p>No appointments booked yet.</p>";
      list.querySelectorAll("[data-page-appt-save]").forEach(b=>b.onclick=async()=>{b.disabled=true;const id=b.dataset.pageApptSave,status=list.querySelector('[data-page-appt="'+id+'"]').value;try{const r=await supabase.from("appointments").update({status}).eq("id",id);if(r.error)throw r.error;await openAppointmentsPage();}catch(e){msg.textContent=e.message;}finally{b.disabled=false;}});
      msg.textContent=rows.length+" appointment(s) found.";
    }catch(e){msg.textContent=e.message||"Could not load appointments.";}
  }
  async function addAdminDashboard(){
    const box=document.createElement("section");box.className="admin-panel";box.innerHTML="<h3>Admin dashboard · Appointments</h3><div id='admin-appointments'>Loading…</div><h3>Review moderation</h3><div id='admin-reviews'>Loading…</div><h3>Publish an update or offer</h3><form id='announcement-form'><label class='fl'>Title<input name='title' required maxlength='100'></label><label class='fl'>Message<textarea name='message' required maxlength='700' rows='3'></textarea></label><button class='b g' type='submit'>Publish update</button><p id='announcement-message'></p></form><div id='admin-announcements'></div>";
    $("account-content").appendChild(box);
    try{
      const [ap,rv,up]=await Promise.all([supabase.from("appointments").select("id,customer_name,mobile,service_name,preferred_date,preferred_time,status,notes").order("created_at",{ascending:false}).limit(100),supabase.from("reviews").select("id,customer_name,rating,message,approved").order("created_at",{ascending:false}).limit(100),supabase.from("announcements").select("id,title,message,active").order("created_at",{ascending:false}).limit(100)]);
      if(ap.error)throw ap.error;if(rv.error)throw rv.error;if(up.error)throw up.error;
      $("admin-appointments").innerHTML=(ap.data||[]).map(a=>'<div class="admin-row"><b>'+safe(a.customer_name)+' · '+safe(a.service_name)+'</b><span>'+safe(a.mobile)+' · '+safe(a.preferred_date)+' · '+safe(a.preferred_time)+'</span><small>'+safe(a.notes||"")+'</small><select data-appt="'+safe(a.id)+'">'+Object.keys(apptLabels).map(s=>'<option value="'+s+'" '+(a.status===s?'selected':'')+'>'+apptLabels[s]+'</option>').join("")+'</select><button class="x" data-appt-save="'+safe(a.id)+'">Save status</button></div>').join("")||"<p>No appointments yet.</p>";
      $("admin-reviews").innerHTML=(rv.data||[]).map(r=>'<div class="admin-row"><b>'+safe(r.customer_name)+' · '+safe(r.rating)+'/5</b><p>'+safe(r.message)+'</p><button class="x" data-review="'+safe(r.id)+'" data-approved="'+(!r.approved)+'">'+(r.approved?"Hide review":"Approve review")+'</button></div>').join("")||"<p>No reviews yet.</p>";
      $("admin-announcements").innerHTML=(up.data||[]).map(a=>'<div class="admin-row"><b>'+safe(a.title)+'</b><p>'+safe(a.message)+'</p><button class="x" data-ann="'+safe(a.id)+'" data-active="'+(!a.active)+'">'+(a.active?"Unpublish":"Publish")+'</button></div>').join("");
      box.querySelectorAll("[data-appt-save]").forEach(b=>b.onclick=async()=>{b.disabled=true;const id=b.dataset.apptSave,status=box.querySelector('[data-appt="'+id+'"]').value;const r=await supabase.from("appointments").update({status}).eq("id",id);if(r.error)alert(r.error.message);else await openDashboard();b.disabled=false;});
      box.querySelectorAll("[data-review]").forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await supabase.from("reviews").update({approved:b.dataset.approved==="true"}).eq("id",b.dataset.review);if(r.error)alert(r.error.message);else await openDashboard();b.disabled=false;});
      box.querySelectorAll("[data-ann]").forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await supabase.from("announcements").update({active:b.dataset.active==="true"}).eq("id",b.dataset.ann);if(r.error)alert(r.error.message);else await openDashboard();b.disabled=false;});
      $("announcement-form").onsubmit=async e=>{e.preventDefault();const v=new FormData(e.currentTarget);const r=await supabase.from("announcements").insert({title:String(v.get("title")).trim(),message:String(v.get("message")).trim(),active:true});if(r.error){$("announcement-message").textContent=r.error.message;return;}e.currentTarget.reset();$("announcement-message").textContent="Published successfully.";await openDashboard();};
    }catch(e){$("admin-appointments").textContent="Database setup required: "+e.message;}
  }
  $("appointment-form")?.addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,v=new FormData(form);$("appointment-message").textContent="Checking sign-in…";
    try{await startSetup();if(!auth0||!(await auth0.isAuthenticated())){await login();return;}if(!supabase)throw new Error("Booking is not configured yet.");const c=await auth0.getIdTokenClaims();const r=await supabase.from("appointments").insert({auth0_sub:c.sub,customer_name:String(v.get("name")).trim(),mobile:String(v.get("mobile")).trim(),service_name:String(v.get("service")),preferred_date:String(v.get("date")),preferred_time:String(v.get("time")),notes:String(v.get("notes")||"").trim()});if(r.error)throw r.error;form.reset();$("appointment-message").textContent="Appointment request submitted. Track it in My account.";}catch(err){$("appointment-message").textContent=err.message;}
  });
  $("review-form")?.addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,v=new FormData(form);$("review-message").textContent="Checking sign-in…";
    try{await startSetup();if(!auth0||!(await auth0.isAuthenticated())){await login();return;}if(!supabase)throw new Error("Reviews are not configured yet.");const c=await auth0.getIdTokenClaims();const r=await supabase.from("reviews").insert({auth0_sub:c.sub,customer_name:String(v.get("name")).trim(),rating:Number(v.get("rating")),message:String(v.get("message")).trim(),approved:false});if(r.error)throw r.error;form.reset();$("review-message").textContent="Thank you! Your review is waiting for admin approval.";}catch(err){$("review-message").textContent=err.message;}
  });

  window.ACAuth={login:()=>login(),signup:()=>login("signup"),logout,openDashboard,openAppointmentsPage};
  window.ACServiceOrder=async function(service){
    currentService=service;
    if(!auth0||!(await auth0.isAuthenticated())){await login();return;}
    if(!supabase){alert("The customer portal is not configured yet. Please contact the shop.");return;}
    $("order-service").textContent=service;$("service-order-form").reset();$("order-files").value="";$("order-dialog").showModal();
  };
  document.addEventListener("click",e=>{
    const id=e.target.id;
    if(id==="account-btn"){
      const dialog=$("account-dialog");
      if(dialog&&!dialog.open)dialog.showModal();
      say($("auth-status"),"Connecting to secure customer login…");
      say($("account-content"),"Please wait…");
      (async()=>{
        try{
          await startSetup();
          if(!auth0)throw new Error("Login could not initialize. Please refresh the page and try again.");
          if(await auth0.isAuthenticated())await openDashboard();
          else await login();
        }catch(err){
          say($("auth-status"),"Login problem: "+(err.message||"Please try again."));
          say($("account-content"),"If this continues, contact the shop on WhatsApp: +91-7077630139.");
        }
      })();
    }
    if(id==="order-from-service")window.ACServiceOrder($("dt").textContent);
    if(id==="welcome-login"){$("welcome-dialog").close();login();}
    if(id==="welcome-close")$("welcome-dialog").close();
    if(id==="account-close")$("account-dialog").close();
    if(id==="order-close")$("order-dialog").close();
    if(id==="logout-btn")logout();
    if(id==="signup-btn")login("signup");
    if(id==="admin-link")openDashboard();
    if(e.target.closest("[data-go=appointments]"))openAppointmentsPage();
    if(id==="refresh-admin-appointments")openAppointmentsPage();
  });
  $("service-order-form").addEventListener("submit",async e=>{
    e.preventDefault();if(busy)return;busy=true;const btn=$("order-submit");btn.disabled=true;btn.textContent="Submitting…";
    let orderId=null;
    try{
      const form=new FormData(e.currentTarget),files=Array.from($("order-files").files||[]);
      if(files.length>5)throw new Error("Please upload up to 5 files per order.");
      for(const f of files){if(f.size<1||f.size>8*1024*1024)throw new Error(f.name+" must be 8 MB or smaller.");if(!["application/pdf","image/jpeg","image/png","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(f.type))throw new Error("Unsupported file type: "+f.name);}
      const claims=await auth0.getIdTokenClaims();
      const {data:order,error}=await supabase.from("orders").insert({auth0_sub:claims.sub,customer_name:String(form.get("customerName")||"").trim(),mobile:String(form.get("mobile")||"").trim(),service_name:currentService,notes:String(form.get("notes")||"").trim()}).select("id").single();
      if(error)throw error;orderId=order.id;
      for(const f of files){
        const ext=(f.name.split(".").pop()||"bin").toLowerCase().replace(/[^a-z0-9]/g,"");
        const path=order.id+"/"+crypto.randomUUID()+"."+ext;
        const up=await supabase.storage.from("customer-documents").upload(path,f,{contentType:f.type,upsert:false});
        if(up.error)throw up.error;
        const saved=await supabase.from("documents").insert({order_id:order.id,auth0_sub:claims.sub,storage_path:path,original_name:f.name.slice(0,180),content_type:f.type,size_bytes:f.size});
        if(saved.error)throw saved.error;
      }
      $("order-dialog").close();alert("Your request was submitted. Order ID: "+order.id);await openDashboard();
    }catch(e){
      if(orderId)console.error("Order created; check uploaded files before retrying.",orderId,e);
      alert(e.message||"Could not submit your request.");
    }finally{busy=false;btn.disabled=false;btn.textContent="Submit service request";}
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ()=>{const d=document.querySelector("#appointment-form [name=date]");if(d)d.min=new Date().toLocaleDateString("en-CA");startSetup();}, {once:true});
  else {const d=document.querySelector("#appointment-form [name=date]");if(d)d.min=new Date().toLocaleDateString("en-CA");startSetup();}
})();
