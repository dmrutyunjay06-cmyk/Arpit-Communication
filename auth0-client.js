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
  let auth0 = null, supabase = null, publicSupabase = null, currentService = "", busy = false, setupPromise = null, notificationTimer = null, previousAnnouncement = null, previousStatuses = {};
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
        publicSupabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
        supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {accessToken});
      }
      if (await auth0.isAuthenticated()) await signedIn();
      else signedOut();
      await loadPublicContent();
      beginLiveNotifications();
    } catch (e) { say($("auth-status"), e.message || "Login setup failed."); }
  }
  function signedOut() {
    $("account-btn").textContent = "Customer login";
    $("admin-link").hidden = true; $("logout-btn").hidden = true; $("signup-btn").hidden = false;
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
      $("admin-link").hidden = !admin;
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
      await renderOrders(data || [], admin); await renderRewards(claims.sub);
      if(admin) await addAdminDashboard();
    } catch (e) { say($("account-content"), e.message); }
  }

  async function renderRewards(sub){
    const box=$("account-content");if(!box||!supabase)return;
    try{
      const {data,error}=await supabase.from("ac_rewards_ledger").select("points").eq("auth0_sub",sub).limit(500);
      if(error)throw error;
      const total=(data||[]).reduce((n,r)=>n+Number(r.points||0),0);
      const panel=document.createElement("section");panel.className="ac-reward-panel";
      panel.innerHTML='<div class="eb" style="color:#b9d9ff">AC REWARDS CLUB</div><h3>Your reward balance</h3><div class="ac-reward-points">'+safe(total)+' points</div><p>Earn 10 points for every completed service order.</p><small>Ask at the shop about redeeming your points.</small>';
      box.prepend(panel);
    }catch(e){console.warn("Rewards balance unavailable:",e.message);}
  }
\n  async function renderOrders(orders, admin) {
    const box = $("account-content");
    if (!orders.length) { box.innerHTML = '<div class="ac-locker-head"><h3>My Digital Locker</h3></div><p>No orders yet. Choose a service and submit your documents to get started.</p>'; return; }
    const ids = orders.map(o=>o.id);
    const {data:docs,error} = await supabase.from("documents").select("order_id,id,original_name,size_bytes").in("order_id",ids);
    if (error) throw error;
    const counts={}; (docs||[]).forEach(d=>counts[d.order_id]=(counts[d.order_id]||0)+1);
    box.innerHTML='<div class="ac-locker-head"><div><div class="eb">PRIVATE CUSTOMER AREA</div><h3>My Digital Locker</h3><small style="color:var(--mute)">Your service history and uploaded documents</small></div></div>'+orders.map(o=>'<article class="order-item"><div class="order-head"><b>'+safe(o.service_name)+'</b><span class="order-status">'+safe(statuses[o.status]||o.status)+'</span></div><small>Order '+safe(o.id)+' · '+safe(o.customer_name)+' · '+safe(o.mobile)+' · '+safe(new Date(o.created_at).toLocaleString())+' · '+(counts[o.id]||0)+' file(s)</small><p>'+safe(o.notes||"No additional notes")+'</p><div class="order-actions"><button class="x" data-docs="'+safe(o.id)+'">View / download documents</button><button class="x" data-receipt="'+safe(o.id)+'">Print receipt</button>'+(admin?'<select data-status="'+safe(o.id)+'">'+Object.keys(statuses).map(s=>'<option value="'+s+'" '+(o.status===s?'selected':'')+'>'+statuses[s]+'</option>').join("")+'</select><button class="x" data-save="'+safe(o.id)+'">Update status</button>':"")+'</div></article>').join("");
    box.querySelectorAll("[data-docs]").forEach(b=>b.addEventListener("click",()=>downloadDocs(b.dataset.docs)));
    box.querySelectorAll("[data-receipt]").forEach(b=>b.addEventListener("click",()=>printReceipt(orders.find(o=>String(o.id)===b.dataset.receipt))));
    box.querySelectorAll("[data-save]").forEach(b=>b.addEventListener("click",async()=>{
      const id=b.dataset.save,status=box.querySelector('[data-status="'+id+'"]').value;b.disabled=true;
      try { const {error}=await supabase.from("orders").update({status,updated_at:new Date().toISOString()}).eq("id",id);if(error)throw error;await openDashboard(); }
      catch(e){alert(e.message);} finally{b.disabled=false;}
    }));
  }

  function printReceipt(o){
    if(!o)return;
    const w=window.open("","_blank","width=720,height=800");
    if(!w){alert("Please allow pop-ups to print the receipt.");return;}
    w.document.write('<html><head><title>Service Receipt</title><style>body{font:14px Arial;padding:28px;color:#111}h1,h2{text-align:center}table{width:100%;border-collapse:collapse}td{padding:10px;border-bottom:1px solid #ddd}td:last-child{text-align:right;font-weight:bold}.meta{border-block:1px dashed #777;padding:12px;margin:18px 0}</style></head><body><h1>ARPIT COMMUNICATION</h1><p style="text-align:center">Digital Seva Kendra · Kulhapal, Kansa, Mitrapur, Baleshwar, Odisha<br>+91-7077630139</p><h2>SERVICE REQUEST RECEIPT</h2><div class="meta"><b>Order ID:</b> '+safe(o.id)+'<br><b>Date:</b> '+safe(new Date(o.created_at).toLocaleString())+'</div><table><tr><td>Customer</td><td>'+safe(o.customer_name)+'</td></tr><tr><td>Mobile</td><td>'+safe(o.mobile)+'</td></tr><tr><td>Service</td><td>'+safe(o.service_name)+'</td></tr><tr><td>Status</td><td>'+safe(statuses[o.status]||o.status)+'</td></tr><tr><td>Details</td><td>'+safe(o.notes||"—")+'</td></tr></table><p style="margin-top:28px">This is a service request acknowledgement, not a payment receipt.</p><p style="text-align:center;margin-top:35px">Thank you for choosing Arpit Communication.</p><script>window.onload=()=>window.print()<\/script></body></html>');
    w.document.close();
  }
  async function downloadDocs(orderId) {
    const {data,error}=await supabase.from("documents").select("storage_path,original_name").eq("order_id",orderId);
    if(error){alert(error.message);return;} if(!data?.length){alert("No documents uploaded.");return;}
    for(const d of data){const r=await supabase.storage.from("customer-documents").download(d.storage_path);if(r.error){alert(r.error.message);continue;}const url=URL.createObjectURL(r.data),a=document.createElement("a");a.href=url;a.download=d.original_name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }


  function reviewCard(r){
    const rating=Math.max(1,Math.min(5,Number(r.rating)||0));
    const stars="★".repeat(rating)+"☆".repeat(5-rating);
    const date=r.created_at?new Date(r.created_at).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}):"";
    return '<article class="feature-card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><b>'+safe(r.customer_name)+'</b><span class="stars" aria-label="'+rating+' out of 5 stars">'+stars+'</span></div><p>'+safe(r.message)+'</p><small style="color:var(--mute)">'+safe(date)+'</small></article>';
  }
  function reviewStats(data){
    const total=data.length,avg=total?(data.reduce((sum,r)=>sum+Number(r.rating||0),0)/total):0;
    const bars=[5,4,3,2,1].map(n=>{
      const count=data.filter(r=>Number(r.rating)===n).length;
      const pct=total?Math.round(count/total*100):0;
      return '<div style="display:grid;grid-template-columns:34px 1fr 34px;gap:9px;align-items:center;font-size:12px;margin:5px 0"><span>'+n+' ★</span><span style="height:8px;background:var(--line);border-radius:99px;overflow:hidden"><span style="display:block;height:100%;width:'+pct+'%;background:var(--brick);border-radius:99px"></span></span><span style="text-align:right;color:var(--mute)">'+count+'</span></div>';
    }).join("");
    return {avg:avg.toFixed(1),total,bars};
  }
  function renderReviewSummary(target,data){
    if(!target)return;
    if(!data.length){target.innerHTML='<div class="box">No reviews yet. Be the first to share your experience.</div>';return;}
    const stats=reviewStats(data);
    target.innerHTML='<button type="button" class="feature-card review-summary" style="width:100%;text-align:left;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:16px" aria-label="View all customer reviews"><span><b style="display:block;font-size:21px">⭐ '+stats.avg+' / 5</b><span style="display:block;color:var(--mute);margin-top:5px">'+stats.total+' customer review'+(stats.total===1?'':'s')+'</span><small style="display:block;margin-top:8px;color:var(--brick);font-weight:700">See rating breakdown & all reviews →</small></span><span aria-hidden="true" style="font-size:30px">💬</span></button>';
    target.querySelector("button").addEventListener("click",()=>openAllReviews(data));
  }
  function openAllReviews(data){
    let dialog=$("all-reviews-dialog");
    if(!dialog){
      dialog=document.createElement("dialog");dialog.id="all-reviews-dialog";dialog.className="portal-dialog";
      dialog.innerHTML='<button type="button" class="x" id="close-all-reviews" style="float:right">Close ✕</button><div class="eb">CUSTOMER FEEDBACK</div><h2>Customer reviews</h2><div id="all-reviews-summary"></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:16px 0"><input id="review-search" class="search" type="search" placeholder="Search reviews…"><select id="review-sort" class="search"><option value="newest">Newest first</option><option value="highest">Highest rating</option><option value="lowest">Lowest rating</option></select></div><select id="review-filter" class="search" style="margin-bottom:14px"><option value="all">All ratings</option><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select><div id="all-reviews-list" style="display:grid;gap:12px"></div><div id="review-pagination" style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px"></div>';
      document.body.appendChild(dialog);
      dialog.querySelector("#close-all-reviews").addEventListener("click",()=>dialog.close());
    }
    const stats=reviewStats(data);
    dialog.querySelector("#all-reviews-summary").innerHTML='<div class="box"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><b style="font-size:30px">⭐ '+stats.avg+'</b><span><b>'+stats.total+' reviews</b><small style="display:block;color:var(--mute)">Average customer rating</small></span></div><div style="margin-top:12px">'+stats.bars+'</div></div>';
    const search=dialog.querySelector("#review-search"),sort=dialog.querySelector("#review-sort"),filter=dialog.querySelector("#review-filter");
    let page=0;const pageSize=6;
    const draw=()=>{
      const term=search.value.trim().toLowerCase(),rating=filter.value;
      let items=data.filter(r=>(rating==="all"||String(r.rating)===rating)&&(!term||(String(r.customer_name||"")+" "+String(r.message||"")).toLowerCase().includes(term)));
      if(sort.value==="highest")items.sort((a,b)=>Number(b.rating)-Number(a.rating)||new Date(b.created_at)-new Date(a.created_at));
      else if(sort.value==="lowest")items.sort((a,b)=>Number(a.rating)-Number(b.rating)||new Date(b.created_at)-new Date(a.created_at));
      else items.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
      const pages=Math.max(1,Math.ceil(items.length/pageSize));page=Math.min(page,pages-1);
      dialog.querySelector("#all-reviews-list").innerHTML=items.slice(page*pageSize,(page+1)*pageSize).map(reviewCard).join("")||'<div class="box">No reviews match your search.</div>';
      dialog.querySelector("#review-pagination").innerHTML='<small style="color:var(--mute)">'+items.length+' result(s) · Page '+(page+1)+' of '+pages+'</small><span style="display:flex;gap:8px"><button class="x" id="review-prev" '+(page===0?'disabled':'')+'>Previous</button><button class="x" id="review-next" '+(page>=pages-1?'disabled':'')+'>Next</button></span>';
      dialog.querySelector("#review-prev").onclick=()=>{page--;draw();};
      dialog.querySelector("#review-next").onclick=()=>{page++;draw();};
    };
    [search,sort,filter].forEach(el=>el.addEventListener("input",()=>{page=0;draw();}));
    draw();
    if(!dialog.open)dialog.showModal();
  }
  async function loadPublicContent(){
    const homeReviews=$("home-review-preview"),publicReviews=$("public-reviews"),homeUpdates=$("home-update-preview"),publicUpdates=$("public-updates");
    if(publicSupabase){
      try{
        const {data,error}=await publicSupabase.from("reviews").select("id,customer_name,rating,message,created_at").order("created_at",{ascending:false}).limit(500);
        if(error)throw error;
        const reviews=data||[];
        renderReviewSummary(homeReviews,reviews);
        renderReviewSummary(publicReviews,reviews);
      }catch(e){
        if(homeReviews)homeReviews.innerHTML='<div class="box">Customer reviews are temporarily unavailable.</div>';
        if(publicReviews)publicReviews.innerHTML='<div class="box">Customer reviews are temporarily unavailable.</div>';
        console.warn("Could not load public reviews:",e.message);
      }
      try{
        const {data,error}=await publicSupabase.from("announcements").select("id,title,message,created_at").eq("active",true).order("created_at",{ascending:false}).limit(6);
        if(error)throw error;
        const cards=(data||[]).map(a=>'<article class="feature-card"><h3>'+safe(a.title)+'</h3><p>'+safe(a.message)+'</p><small style="color:var(--mute)">'+safe(a.created_at?new Date(a.created_at).toLocaleDateString():"")+'</small></article>').join("");
        if(homeUpdates)homeUpdates.innerHTML=cards;
        if(publicUpdates)publicUpdates.innerHTML=cards||'<div class="box">No updates at the moment.</div>';
      }catch(e){console.warn("Could not load announcements:",e.message);}
    }else{
      if(homeReviews)homeReviews.innerHTML="";
      if(publicReviews)publicReviews.innerHTML='<div class="box">Reviews are not configured yet.</div>';
    }
  }

  function beginLiveNotifications(){
    if(notificationTimer)clearInterval(notificationTimer);
    notificationTimer=setInterval(async()=>{
      if(!supabase||document.visibilityState==="hidden")return;
      try{
        const {data}=await supabase.from("announcements").select("id,title,message").eq("active",true).order("created_at",{ascending:false}).limit(1);
        if(data&&data[0]){if(previousAnnouncement&&previousAnnouncement!==data[0].id&&Notification.permission==="granted")new Notification(data[0].title,{body:data[0].message,icon:"logo.jpg"});previousAnnouncement=data[0].id;}
        if(auth0&&await auth0.isAuthenticated()){
          const claims=await auth0.getIdTokenClaims();
          const {data:orders}=await supabase.from("orders").select("id,status").eq("auth0_sub",claims.sub).limit(30);
          (orders||[]).forEach(o=>{if(previousStatuses[o.id]&&previousStatuses[o.id]!==o.status&&Notification.permission==="granted")new Notification("Order status updated",{body:"Order "+o.id+": "+(statuses[o.status]||o.status),icon:"logo.jpg"});previousStatuses[o.id]=o.status;});
        }
      }catch(e){}
    },60000);
  }
  $("notify-enable")?.addEventListener("click",async()=>{
    if(!("Notification" in window)){say($("notify-status"),"This browser does not support notifications.");return;}
    const p=await Notification.requestPermission();
    say($("notify-status"),p==="granted"?"Notifications enabled. Keep the website open for live updates.":"Notifications were not enabled.");
  });


  async function refreshQueue(){
    const serving=$("ac-now-serving"),summary=$("ac-queue-summary");
    if(!serving||!publicSupabase)return;
    try{
      const {data,error}=await publicSupabase.from("service_tokens").select("token_number,status").in("status",["serving","waiting"]).order("token_number",{ascending:true}).limit(100);
      if(error)throw error;
      const rows=data||[],current=rows.find(x=>x.status==="serving");
      serving.textContent=current?String(current.token_number).padStart(3,"0"):"—";
      summary.textContent=rows.filter(x=>x.status==="waiting").length+" customer(s) waiting.";
    }catch(e){summary.textContent="Queue is not configured yet. Please contact the shop.";}
  }
  $("ac-queue-refresh")?.addEventListener("click",refreshQueue);
  $("ac-token-form")?.addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,msg=$("ac-token-message"),v=new FormData(form);
    try{
      await startSetup();
      if(!auth0||!(await auth0.isAuthenticated())){msg.textContent="Please sign in with Customer login first, then request your token.";await login();return;}
      if(!supabase)throw new Error("Queue service is not configured yet.");
      const claims=await auth0.getIdTokenClaims();
      const {data,error}=await supabase.from("service_tokens").insert({auth0_sub:claims.sub,customer_name:String(v.get("name")).trim(),mobile:String(v.get("mobile")).trim(),service_name:String(v.get("service")),status:"waiting"}).select("token_number").single();
      if(error)throw error;
      msg.innerHTML='Your token: <span class="ac-token-number">'+safe(data.token_number)+'</span><br>Show this number at the shop.';
      form.reset();await refreshQueue();
    }catch(err){msg.textContent=err.message||"Could not request a token.";}
  });
\n  async function addAdminDashboard(){
    const box=document.createElement("section");box.className="admin-panel";box.innerHTML="<h3>Admin dashboard · Orders, Reviews &amp; Updates</h3><h3>Review moderation</h3><div id='admin-reviews'>Loading…</div><h3>Publish an update or offer</h3><form id='announcement-form'><label class='fl'>Title<input name='title' required maxlength='100'></label><label class='fl'>Message<textarea name='message' required maxlength='700' rows='3'></textarea></label><button class='b g' type='submit'>Publish update</button><p id='announcement-message'></p></form><div id='admin-announcements'></div>";
    $("account-content").appendChild(box);
    try{

      const {data:tokens,error:tokenError}=await supabase.from("service_tokens").select("id,token_number,customer_name,mobile,service_name,status").in("status",["waiting","serving"]).order("token_number",{ascending:true}).limit(100);
      if(tokenError)throw tokenError;
      const qbox=document.createElement("div");qbox.className="admin-panel";qbox.innerHTML="<h3>Smart Token Queue</h3>";
      qbox.innerHTML+=(tokens||[]).map(t=>'<div class="admin-row"><b>#'+safe(t.token_number)+' · '+safe(t.customer_name)+'</b><small>'+safe(t.mobile)+' · '+safe(t.service_name)+' · '+safe(t.status)+'</small><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="x" data-token="'+safe(t.id)+'" data-token-status="serving">Now serving</button><button class="x" data-token="'+safe(t.id)+'" data-token-status="done">Complete</button><button class="x" data-token="'+safe(t.id)+'" data-token-status="cancelled">Cancel</button></div></div>').join("")||"<p>No active tokens.</p>";
      box.appendChild(qbox);
      qbox.querySelectorAll("[data-token]").forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await supabase.from("service_tokens").update({status:b.dataset.tokenStatus}).eq("id",b.dataset.token);if(r.error)alert(r.error.message);else await openDashboard();b.disabled=false;});
\n      const [rv,up,orders]=await Promise.all([supabase.from("reviews").select("id,customer_name,rating,message,approved").order("created_at",{ascending:false}).limit(100),supabase.from("announcements").select("id,title,message,active").order("created_at",{ascending:false}).limit(100),supabase.from("orders").select("id,status,service_name,customer_name,mobile,created_at").order("created_at",{ascending:false}).limit(500)]);
      if(rv.error)throw rv.error;if(up.error)throw up.error;if(orders.error)throw orders.error;
      const allOrders=orders.data||[];const summary=document.createElement("div");summary.className="admin-stats";const total=document.createElement("div");total.className="admin-stat";total.innerHTML="<b>"+allOrders.length+"</b><small>Total orders</small>";summary.appendChild(total);Object.entries(statuses).forEach(([key,label])=>{const n=document.createElement("div");n.className="admin-stat";n.innerHTML="<b>"+allOrders.filter(o=>o.status===key).length+"</b><small>"+safe(label)+"</small>";summary.appendChild(n)});box.appendChild(summary);
      const exportButton=document.createElement("button");exportButton.className="x";exportButton.textContent="Export orders CSV";exportButton.onclick=()=>{const rows=[["Order ID","Customer","Mobile","Service","Status","Created"],...allOrders.map(o=>[o.id,o.customer_name,o.mobile,o.service_name,statuses[o.status]||o.status,o.created_at])];const csv=rows.map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\\r\\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));const a=document.createElement("a");a.href=url;a.download="arpit-orders.csv";a.click();URL.revokeObjectURL(url)};box.appendChild(exportButton);
      $("admin-reviews").innerHTML=(rv.data||[]).map(r=>'<div class="admin-row"><b>'+safe(r.customer_name)+' · '+safe(r.rating)+'/5</b><p>'+safe(r.message)+'</p><button class="x" data-review="'+safe(r.id)+'" data-approved="'+(!r.approved)+'">'+(r.approved?"Hide review":"Approve review")+'</button></div>').join("")||"<p>No reviews yet.</p>";
      $("admin-announcements").innerHTML=(up.data||[]).map(a=>'<div class="admin-row"><b>'+safe(a.title)+'</b><p>'+safe(a.message)+'</p><button class="x" data-ann="'+safe(a.id)+'" data-active="'+(!a.active)+'">'+(a.active?"Unpublish":"Publish")+'</button></div>').join("");
      box.querySelectorAll("[data-review]").forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await supabase.from("reviews").update({approved:b.dataset.approved==="true"}).eq("id",b.dataset.review);if(r.error)alert(r.error.message);else{await loadPublicContent();await openDashboard();}b.disabled=false;});
      box.querySelectorAll("[data-ann]").forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await supabase.from("announcements").update({active:b.dataset.active==="true"}).eq("id",b.dataset.ann);if(r.error)alert(r.error.message);else await openDashboard();b.disabled=false;});
      $("announcement-form").onsubmit=async e=>{e.preventDefault();const v=new FormData(e.currentTarget);const r=await supabase.from("announcements").insert({title:String(v.get("title")).trim(),message:String(v.get("message")).trim(),active:true});if(r.error){$("announcement-message").textContent=r.error.message;return;}e.currentTarget.reset();$("announcement-message").textContent="Published successfully.";await openDashboard();};
    }catch(e){box.insertAdjacentHTML("beforeend",'<p class="admin-row">Admin tools could not load: '+safe(e.message)+'</p>');}
  }
  $("review-form")?.addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,v=new FormData(form);$("review-message").textContent="Submitting review…";
    try{await startSetup();if(!supabase)throw new Error("Reviews are not configured yet.");const r=await supabase.from("reviews").insert({auth0_sub:null,customer_name:String(v.get("name")).trim(),rating:Number(v.get("rating")),message:String(v.get("message")).trim(),approved:true});if(r.error)throw r.error;form.reset();$("review-message").textContent="Thank you! Your review is now published and visible to everyone.";await loadPublicContent();}catch(err){$("review-message").textContent=err.message;}
  });

  window.ACAuth={login:()=>login(),signup:()=>login("signup"),logout,openDashboard};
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
      $("order-dialog").close();const receiptData={id:order.id,customer_name:String(form.get("customerName")||"").trim(),mobile:String(form.get("mobile")||"").trim(),service_name:currentService,notes:String(form.get("notes")||"").trim(),status:"received",created_at:new Date().toISOString()};if(confirm("Your request was submitted. Order ID: "+order.id+"\\nWould you like to print your service receipt now?"))printReceipt(receiptData);await openDashboard();
    }catch(e){
      if(orderId)console.error("Order created; check uploaded files before retrying.",orderId,e);
      alert(e.message||"Could not submit your request.");
    }finally{busy=false;btn.disabled=false;btn.textContent="Submit service request";}
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ()=>{startSetup();}, {once:true});
  else startSetup();
})();
