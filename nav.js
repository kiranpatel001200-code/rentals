/* Header: Messages link with an unread count. Also: a blocked account sees only a 404 page, everywhere. */
(function(){

  /* Site-wide first-paint loader. Keep the page covered until browser load completes. */
  var rhLoaderStyle=document.createElement("style");
  rhLoaderStyle.id="rhGlobalLoaderStyles";
  rhLoaderStyle.textContent=
    "body.rh-loading{overflow:hidden!important}"+
    "body.rh-loading>*:not(#rhGlobalLoader){visibility:hidden!important}"+
    "#rhGlobalLoader{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#f7faff;color:#0b367d;visibility:visible!important;opacity:1;transition:opacity .22s ease}"+
    "#rhGlobalLoader .rh-loader-mark{width:62px;height:62px;object-fit:contain;animation:rhLoaderPulse 1.25s ease-in-out infinite}"+
    "#rhGlobalLoader .rh-loader-ring{width:34px;height:34px;border:3px solid #dbe6f5;border-top-color:#f36a16;border-right-color:#0b367d;border-radius:50%;animation:rhLoaderSpin .75s linear infinite}"+
    "#rhGlobalLoader .rh-loader-label{font:650 13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;letter-spacing:.02em;color:#526681}"+
    "#rhGlobalLoader.rh-loader-hide{opacity:0;pointer-events:none}"+
    "@keyframes rhLoaderSpin{to{transform:rotate(360deg)}}@keyframes rhLoaderPulse{50%{transform:scale(.94);opacity:.78}}"+
    "@media(prefers-reduced-motion:reduce){#rhGlobalLoader .rh-loader-mark,#rhGlobalLoader .rh-loader-ring{animation:none}#rhGlobalLoader{transition:none}}";
  document.head.appendChild(rhLoaderStyle);
  document.body.classList.add("rh-loading");
  var rhLoader=document.createElement("div");
  rhLoader.id="rhGlobalLoader";
  rhLoader.setAttribute("role","status");
  rhLoader.setAttribute("aria-live","polite");
  rhLoader.setAttribute("aria-label","Loading RenterHere");
  rhLoader.innerHTML='<img class="rh-loader-mark" src="/renterhere-mark.svg" width="62" height="62" alt="RenterHere"><span class="rh-loader-ring" aria-hidden="true"></span><span class="rh-loader-label">Getting everything ready…</span>';
  document.body.appendChild(rhLoader);
  var rhLoaderDone=false;
  var rhLoaderRemovalTimer=null;
  function finishRhLoader(){
    rhLoaderDone=true;
    document.body.classList.remove("rh-loading");
    rhLoader.classList.add("rh-loader-hide");
    if(rhLoaderRemovalTimer!==null) window.clearTimeout(rhLoaderRemovalTimer);
    if(rhLoader.parentNode){
      rhLoaderRemovalTimer=window.setTimeout(function(){
        if(rhLoader.parentNode) rhLoader.parentNode.removeChild(rhLoader);
        rhLoaderRemovalTimer=null;
      },260);
    }
  }
  if(document.readyState==="complete") window.setTimeout(finishRhLoader,0);
  else window.addEventListener("load",finishRhLoader,{once:true});
  window.setTimeout(finishRhLoader,15000);

  /* Browser Back/Forward may restore this exact DOM from bfcache. Always clear
     the old navigation overlay on pageshow, even when it was already finished. */
  window.addEventListener("pageshow",function(){
    finishRhLoader();
  });

  /* Same-document history navigation (for example listings filters) must also
     never leave the global loader covering the restored page. */
  window.addEventListener("popstate",function(){
    finishRhLoader();
  });

  document.addEventListener("click",function(ev){
    var a=ev.target&&ev.target.closest?ev.target.closest("a[href]"):null;
    if(!a||ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||a.target==="_blank"||a.hasAttribute("download"))return;
    var u;try{u=new URL(a.href,location.href)}catch(e){return}
    if(u.origin!==location.origin||u.hash&&u.pathname===location.pathname&&u.search===location.search)return;
    if(a.href.indexOf("javascript:")===0)return;
    var startUrl=location.href;
    document.body.classList.add("rh-loading");
    rhLoaderDone=false;
    rhLoader.classList.remove("rh-loader-hide");
    if(!rhLoader.parentNode)document.body.appendChild(rhLoader);

    /* A client-side handler may cancel the link after this capture listener.
       If the URL did not change, remove the overlay instead of trapping the user. */
    window.setTimeout(function(){
      if(location.href===startUrl && document.visibilityState!=="hidden"){
        finishRhLoader();
      }
    },1200);
  },true);

  /* One shared RenterHere site shell for every normal page. */
  function renderSharedShell(){
    var current=(location.pathname.split("/").pop() || "index").toLowerCase();
    if(current==="index") current="index.html";
    else if(current.indexOf(".")===-1) current += ".html";
    var headerHTML='<header class="top"><div class="wrap">'+
      '<a class="brand" href="index.html" aria-label="RenterHere home"><img class="brand-mark" src="renterhere-mark.svg" width="46" height="46" alt=""><span><b><span class="brand-main">Renter</span><span class="brand-accent">Here</span></b><small>Find • Rent • Live Better</small></span></a>'+
      '<button type="button" class="menu" id="menuBtn" aria-label="Open menu" aria-expanded="false" aria-controls="nav"><span></span><span></span><span></span></button>'+
      '<nav id="nav" aria-label="Main navigation">'+
      '<a href="index.html">Home</a>'+
      '<a href="create-listing.html">List your property</a>'+
      '<a href="messages.html" id="navMsg">Messages</a>'+
      '<a href="account.html" class="pill">My account</a>'+
      '</nav></div></header>';
    var navMount=document.getElementById("nav");
    if(navMount && navMount.tagName==="DIV"){
      navMount.outerHTML=headerHTML;
    }else{
      var oldHeader=document.querySelector("header");
      if(oldHeader) oldHeader.outerHTML=headerHTML;
      else document.body.insertAdjacentHTML("afterbegin",headerHTML);
    }

    var footerHTML='<footer class="site-footer"><div class="wrap">'+
      '<div class="ft-grid">'+
      '<div><b class="ft-logo">RenterHere</b><p style="margin:0">Find your perfect rental, directly from landlords. Easy search, clear listings, and rentals across the United States.</p></div>'+
      '<div><h3>Explore</h3><a href="index.html">Home</a><a href="reviews.html">Share feedback</a><a href="/blog">Rental Guides &amp; FAQ</a><a href="create-listing.html">List your property</a><a href="/list-a-room-for-rent">List a room for rent</a><a href="my-listings.html">My listings</a><a href="messages.html">Messages</a></div>'+
      '<div><h3>Why renters like RenterHere</h3><ul><li>Browse apartments, houses and rooms without signing in</li><li>Search by city, ZIP code or address</li><li>Message landlords directly through RenterHere</li><li>Optional Contact Pass unlocks direct contact details for up to three listings</li><li>Accounts are verified by email</li></ul></div>'+
      '</div>'+
      '<p class="ft-note"><b>Made for the U.S. rental market.</b> RenterHere helps renters and landlords connect across the United States. Rent prices are shown in U.S. dollars (USD).</p>'+
      '<p class="ft-note"><b>Equal Housing Opportunity.</b> Listings on RenterHere must comply with the federal Fair Housing Act and applicable state and local fair-housing laws. Discriminatory listings are not allowed.</p>'+
      '<p class="ft-note"><b>Stay safe when you rent.</b> We act on reports, but no website can promise that every listing is perfect. Always see the home in person, read the lease before you sign, and never send money to someone you have not met. If something feels wrong, walk away.</p>'+
      '<p class="ft-legal"><a href="contact.html">Contact Us</a><a href="privacy.html">Privacy Policy</a><a href="terms.html">Terms of Service</a><a href="safety.html">Rental safety tips</a><a href="sitemap.html">Sitemap</a></p>'+
      '<p class="ft-copy">&copy; '+new Date().getFullYear()+' RenterHere &middot; Better Homes. Happier Lives.</p>'+
      '<div class="ft-social-row" role="group" aria-label="Follow RenterHere"><span class="ft-social-label">Follow us</span><a class="ft-social-icon" href="https://www.facebook.com/61596672250086/" target="_blank" rel="noopener noreferrer" aria-label="RenterHere on Facebook" title="Facebook"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M13.3 21v-8.2h2.8l.4-3.2h-3.2V7.5c0-.9.3-1.5 1.5-1.5h1.8V3.1c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.2v2.4H7.1v3.2h2.8V21z"/></svg><span class="ft-sr-only">Facebook</span></a><a class="ft-social-icon" href="https://x.com/renterhere" target="_blank" rel="noopener noreferrer" aria-label="RenterHere on X" title="X"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.9 1.2h3.6l-7.9 9 9.3 12.6h-7.3l-5.7-7.5-6.6 7.5H.7l8.5-9.8L0 1.2h7.5l5.2 6.9zm-1.3 19.4h2L6.4 3.2H4.3z"/></svg><span class="ft-sr-only">X</span></a><a class="ft-social-icon" href="https://www.instagram.com/renterhereusa/" target="_blank" rel="noopener noreferrer" aria-label="RenterHere on Instagram" title="Instagram"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5" ry="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.2"/></svg><span class="ft-sr-only">Instagram</span></a></div>'+
      '</div></footer>';
    var footerMount=document.getElementById("footer");
    if(footerMount && footerMount.tagName==="DIV"){
      footerMount.outerHTML=footerHTML;
    }else{
      var oldFooter=document.querySelector("footer");
      if(oldFooter) oldFooter.outerHTML=footerHTML;
      else document.body.insertAdjacentHTML("beforeend",footerHTML);
    }

    var nav=document.getElementById("nav");
    if(nav){
      var active=current;
      if(current==="login.html") active="account.html";
      if(current==="my-listings.html") active="create-listing.html";
      if(current==="listing.html" || current==="listings.html") active="index.html";
      Array.prototype.forEach.call(nav.querySelectorAll("a[href]"),function(a){
        var target=(a.getAttribute("href").split("?")[0].split("#")[0] || "").toLowerCase();
        target=target.replace(/^\/+/, "");
        if(!target) target="index.html";
        else if(target.indexOf(".")===-1) target += ".html";
        if(target===active){
          a.classList.add("on");
          a.setAttribute("aria-current","page");
        }else{
          a.classList.remove("on");
          a.removeAttribute("aria-current");
        }
      });
    }
    var menu=document.getElementById("menuBtn");
    if(menu && nav){
      menu.addEventListener("click",function(){
        var open=nav.classList.toggle("open");
        menu.setAttribute("aria-expanded",open?"true":"false");
      });
    }
    if(!document.getElementById("rnSharedShellStyles")){
      var sharedStyle=document.createElement("style");
      sharedStyle.id="rnSharedShellStyles";
      sharedStyle.textContent=
        "header.top{background:#fff;border-bottom:1px solid #dce5f2;box-shadow:0 5px 22px rgba(11,40,88,.055);position:sticky;top:0;z-index:50}"+
        "header.top .wrap{max-width:1100px;margin:0 auto;padding:10px 22px;display:flex;justify-content:space-between;align-items:center;gap:16px}"+
        "header.top nav{display:flex;align-items:center;gap:24px;min-width:0}"+
        "header.top nav a{margin:0;padding:6px 0;border-bottom:2px solid transparent;text-decoration:none;color:#172b4d;font-weight:600;white-space:nowrap}"+
        "header.top nav a.on{color:#0b367d;border-bottom-color:#f36a16}"+
        "header.top nav a.pill{display:inline-flex;align-items:center;justify-content:center;padding:10px 22px;border:0;border-radius:99px;background:linear-gradient(135deg,#1768ca,#0b367d);color:#fff;box-shadow:0 5px 14px rgba(11,54,125,.2)}"+
        "header.top .menu{display:none;margin:0;padding:10px 12px;background:#fff;border:1px solid #dce5f2;border-radius:10px;cursor:pointer}"+
        "header.top .menu span{display:block;width:22px;height:2px;background:#0b2858;margin:5px 0;border-radius:2px}"+
        "@media(max-width:900px){header.top nav{gap:14px}header.top nav a{font-size:.94rem}}"+
        "@media(max-width:760px){header.top .wrap{flex-wrap:wrap;gap:10px}header.top .menu{display:block;min-width:44px;min-height:44px}header.top nav{display:none!important;width:100%;flex-direction:column;align-items:stretch;gap:0;padding:6px 0 4px}header.top nav.open{display:flex!important}header.top nav a{padding:13px 4px;border-bottom:1px solid #dce5f2;white-space:normal}header.top nav a.pill{margin-top:10px;text-align:center;border-radius:12px;border:0}}";
      /* Keep the shared footer after the page content, including while account data loads asynchronously. */
      sharedStyle.textContent +=
        "html,body{min-height:100%;}body{min-height:100vh;display:flex;flex-direction:column}"+
        "body>main{display:block;flex:1 0 auto;min-height:62vh}"+
        "body>.site-footer{flex:0 0 auto;margin-top:auto}"+
        "body>header.top,body>.banner{flex:0 0 auto}";
      sharedStyle.textContent +=
        ".ft-social-row{display:flex;align-items:center;justify-content:center;gap:12px;margin:18px auto 0;padding-top:18px;border-top:1px solid rgba(216,228,245,.14)}"+
        ".ft-social-label{margin-right:4px;color:#9eb2d0;font-size:.88rem;font-weight:650}"+
        ".ft-social-row a{display:inline-flex!important;align-items:center;justify-content:center;width:44px;height:44px;padding:0!important;margin:0!important;border:1px solid rgba(216,228,245,.22);border-radius:50%;background:rgba(255,255,255,.06);color:#fff!important;text-decoration:none!important;transition:transform .16s,background .16s,border-color .16s}"+
        ".ft-social-row a:hover{background:#155fc0;border-color:#ff9a45;color:#fff!important;transform:translateY(-2px)}"+
        ".ft-social-row svg{display:block;width:20px;height:20px;fill:currentColor}"+
        ".ft-social-row a:focus-visible{outline:3px solid #ff9a45;outline-offset:3px}"+
        ".ft-sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}"+
        "@media(max-width:760px){.ft-social-row{gap:10px;margin-top:16px;padding-top:16px}.ft-social-row a{width:44px;height:44px}}";

      sharedStyle.textContent +=
        "footer.site-footer{display:block!important;width:100%;box-sizing:border-box;margin:0;padding:48px 0 28px;background:#081f49;color:#d8e4f5;font:400 15px/1.65 system-ui,-apple-system,Segoe UI,sans-serif}"+
        "footer.site-footer>.wrap{display:block!important;width:min(1100px,100%);max-width:1100px;margin:0 auto;padding:0 22px;box-sizing:border-box}"+
        "footer.site-footer .ft-grid{display:grid!important;grid-template-columns:minmax(0,1.1fr) minmax(170px,.68fr) minmax(0,1.2fr);align-items:start;gap:34px;margin:0;padding:0}"+
        "footer.site-footer .ft-grid>div{display:block;min-width:0;max-width:100%}"+
        "footer.site-footer .ft-logo{display:inline-flex;align-items:center;gap:10px;margin:0 0 12px;color:#fff;font-size:1.55rem;font-weight:850;letter-spacing:-.04em;line-height:1.2}"+
        "footer.site-footer .ft-grid>div:first-child p{max-width:34rem;margin:0;color:#bacbe2;line-height:1.7}"+
        "footer.site-footer h3{display:block;margin:2px 0 14px;color:#ffb16b;font-size:.8rem;font-weight:800;letter-spacing:.12em;line-height:1.4;text-transform:uppercase}"+
        "footer.site-footer .ft-grid a{display:block!important;width:fit-content;max-width:100%;margin:0!important;padding:5px 0!important;border:0!important;background:transparent!important;border-radius:0!important;color:#d8e4f5!important;font-size:.94rem;font-weight:550;line-height:1.45;text-decoration:none!important;white-space:normal;overflow-wrap:anywhere}"+
        "footer.site-footer .ft-grid a:hover{color:#ffb16b!important;text-decoration:underline!important;text-underline-offset:3px}"+
        "footer.site-footer .ft-grid ul{display:block;margin:0;padding:0;list-style:none}"+
        "footer.site-footer .ft-grid li{position:relative;margin:0 0 9px;padding:0 0 0 20px;color:#bacbe2;font-size:.91rem;line-height:1.55;overflow-wrap:anywhere}"+
        "footer.site-footer .ft-grid li:before{content:'✓';position:absolute;left:0;top:0;color:#ff9a45;font-weight:800}"+
        "footer.site-footer .ft-note{display:block;margin:18px 0 0;padding:0;border:0;background:transparent;color:#bacbe2;font-size:.88rem;line-height:1.7}"+
        "footer.site-footer .ft-note:first-of-type{margin-top:30px;padding-top:22px;border-top:1px solid rgba(216,228,245,.14)}"+
        "footer.site-footer .ft-note b{color:#fff;font-weight:750}"+
        "footer.site-footer .ft-legal{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px 20px;margin:26px 0 0;padding:20px 0 0;border-top:1px solid rgba(216,228,245,.14);text-align:center}"+
        "footer.site-footer .ft-legal a{display:inline-flex!important;align-items:center;margin:0!important;padding:4px 0!important;color:#d8e4f5!important;font-size:.86rem;font-weight:600;line-height:1.4;text-decoration:none!important}"+
        "footer.site-footer .ft-copy{margin:14px 0 0;color:#9eb2d0;font-size:.84rem;line-height:1.5;text-align:center}"+
        "footer.site-footer .ft-social-row{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:12px;margin:18px auto 0;padding-top:18px;border-top:1px solid rgba(216,228,245,.14)}"+
        "footer.site-footer .ft-social-label{margin-right:4px;color:#9eb2d0;font-size:.88rem;font-weight:650}"+
        "footer.site-footer .ft-social-row a{display:inline-flex!important;align-items:center;justify-content:center;width:44px;height:44px;min-width:44px;margin:0!important;padding:0!important;border:1px solid rgba(216,228,245,.22)!important;border-radius:50%!important;background:rgba(255,255,255,.06)!important;color:#fff!important;text-decoration:none!important;transition:transform .16s,background .16s,border-color .16s}"+
        "footer.site-footer .ft-social-row a:hover{background:#155fc0!important;border-color:#ff9a45!important;color:#fff!important;transform:translateY(-2px)}"+
        "footer.site-footer .ft-social-row svg{display:block;width:20px;height:20px;fill:currentColor}"+
        "footer.site-footer .ft-sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}"+
        "footer.site-footer a:focus-visible{outline:3px solid #ff9a45;outline-offset:3px}"+
        "@media(max-width:900px){footer.site-footer .ft-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:26px}footer.site-footer .ft-grid>div:first-child{grid-column:1/-1}}"+
        "@media(max-width:640px){footer.site-footer{padding:38px 0 24px}footer.site-footer>.wrap{padding:0 18px}footer.site-footer .ft-grid{grid-template-columns:minmax(0,1fr);gap:22px}footer.site-footer .ft-grid>div:first-child{grid-column:auto}footer.site-footer .ft-grid>div:first-child p{max-width:36rem}footer.site-footer .ft-note{font-size:.84rem;margin-top:15px}footer.site-footer .ft-legal{justify-content:flex-start;gap:8px 16px;margin-top:22px;padding-top:18px;text-align:left}footer.site-footer .ft-social-row{justify-content:flex-start;gap:10px}}"+
        "@media(max-width:360px){footer.site-footer>.wrap{padding:0 14px}footer.site-footer .ft-logo{font-size:1.4rem}footer.site-footer .ft-grid a{font-size:.92rem}}";
      document.head.appendChild(sharedStyle);
    }
  }
  renderSharedShell();
  var URL_ = "https://abppfpgazlngdhrejrog.supabase.co", KEY = "sb_publishable_aDiJt8SXRag8hD73rhiFuQ_ezmlGWo5";
  function showPage(){ document.documentElement.style.display = ""; }
  function notFound(){
    try{ localStorage.setItem("rn_blk", "1"); }catch(e){}
    document.documentElement.style.display = "";
    document.documentElement.innerHTML = '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#0b367d"><link rel="icon" type="image/svg+xml" href="renterhere-mark.svg"><title>RenterHere | 404 Not Found</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f5f8fd;color:#172b4d;text-align:center}h1{font-size:4.5rem;margin:0}p{color:#66758f;margin:6px 0 0}</style></head><body><div><h1>404</h1><p>Page not found</p></div></body>';
  }

  /* Persistent mobile bottom navigation, shared across all primary app pages. */
  function addMobileNav(){
    if(document.getElementById("rnMobileNav")) return;
    var current = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    var items = [
      {href:"index.html",label:"Home",key:"home",paths:["","index.html"],icon:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'},
      {href:"messages.html",label:"Messages",key:"messages",paths:["messages.html"],icon:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>'},
      {href:"account.html",label:"My Account",key:"account",paths:["account.html","login.html"],icon:'<circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/>'},
      {href:"my-listings.html",label:"My Listings",key:"listings",paths:["my-listings.html","create-listing.html"],icon:'<path d="M3 5h18M3 12h18M3 19h18"/><path d="M7 5v0M7 12v0M7 19v0"/>'}
    ];
    var bar=document.createElement("nav");
    bar.id="rnMobileNav";bar.className="rn-mobile-nav";bar.setAttribute("aria-label","Mobile navigation");
    items.forEach(function(item){
      var a=document.createElement("a");a.href=item.href;a.className="rn-mobile-item";
      if(item.paths.indexOf(current)>=0){a.classList.add("active");a.setAttribute("aria-current","page");}
      var svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
      svg.innerHTML=item.icon; a.appendChild(svg);
      var label=document.createElement("span");label.textContent=item.label;a.appendChild(label);
      if(item.key==="messages"){
        var b=document.createElement("span");b.className="rn-mobile-badge";b.id="rnMobileUnread";b.hidden=true;b.textContent="";a.appendChild(b);
      }
      bar.appendChild(a);
    });
    document.body.appendChild(bar);
  }
  var mobileCss=document.createElement("style");
  mobileCss.textContent=
    ".rn-mobile-nav{display:none!important}" +
    "@media(max-width:760px){body{padding-bottom:calc(76px + env(safe-area-inset-bottom,0px))!important}.rn-mobile-nav{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr));align-items:stretch;gap:2px;position:fixed;z-index:10000;left:0;right:0;bottom:0;width:100%;box-sizing:border-box;padding:7px 5px calc(7px + env(safe-area-inset-bottom,0px));background:rgba(255,255,255,.97);border-top:1px solid #dce5f2;box-shadow:0 -5px 22px rgba(15,35,40,.09);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}.rn-mobile-item{position:relative;min-width:0;min-height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:4px 1px;margin:0!important;border:0!important;border-radius:12px;text-decoration:none!important;color:#66758f!important;font:600 10.5px/1.15 system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;white-space:nowrap;-webkit-tap-highlight-color:transparent}.rn-mobile-item svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:0 0 auto}.rn-mobile-item.active{color:#0b367d!important;background:#e8f0fc}.rn-mobile-item:focus-visible{outline:2px solid #f36a16;outline-offset:-2px}.rn-mobile-badge{position:absolute;top:0;left:calc(50% + 5px);min-width:15px;height:15px;padding:0 3px;border-radius:99px;background:#d93025;color:#fff;font:700 9px/15px system-ui,sans-serif;text-align:center}.rn-mobile-badge[hidden]{display:none!important}}@media(max-width:360px){.rn-mobile-item{font-size:9.5px;gap:3px}.rn-mobile-item svg{width:19px;height:19px}.rn-mobile-nav{padding-left:3px;padding-right:3px;gap:1px}}";
  document.head.appendChild(mobileCss);
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",addMobileNav,{once:true}); else addMobileNav();

  var nav = document.getElementById("nav");
  var css = document.createElement("style");
  css.textContent = ".mbadge{display:inline-block;min-width:20px;padding:0 6px;margin-left:6px;border-radius:99px;background:#d93025;color:#fff;font:700 .75rem/20px system-ui,sans-serif;text-align:center;vertical-align:middle}.mbadge.hide{display:none!important}";
  document.head.appendChild(css);

  /* Avoid loading the Supabase SDK on public pages for visitors without a saved session. */
  function hasStoredSession(){
    try { return !!localStorage.getItem("sb-abppfpgazlngdhrejrog-auth-token"); }
    catch(e) { return true; }
  }
  function loadOptionalScript(id, src){
    if(document.getElementById(id)) return;
    var s=document.createElement("script");
    s.id=id; s.src=src; s.async=true;
    document.head.appendChild(s);
  }
  if(!hasStoredSession()){
    try{ localStorage.removeItem("rn_blk"); }catch(e){}
    showPage();
    return;
  }
  function ready(cb){
    if(window.supabase && window.supabase.createClient) return cb();
    var s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"; s.onload = cb; s.onerror = showPage; document.head.appendChild(s);
  }
  ready(async function(){
    try{
      var client = (window.sb && window.sb.auth) ? window.sb : window.supabase.createClient(URL_, KEY);
      var s = await client.auth.getSession();
      if(!s.data.session){ try{ localStorage.removeItem("rn_blk"); }catch(e){} showPage(); return; }
      var b = await client.rpc("am_i_blocked");
      if(b.data === true){ notFound(); return; }
      try{ localStorage.removeItem("rn_blk"); }catch(e){}
      showPage();
      /* Load account-only enhancements after confirming an authenticated session. */
      if(!window.openPremium) loadOptionalScript("premJs","premium.js?v=20270102-paypal-only");
      if(!window.RoleSwitch) loadOptionalScript("rsJs","role-switch.js?v=20261212-cwv");
      /* Landlord reminder: once per browser session, a landlord who has a live listing without active Listing Premium
         (never paid, or the 7 months ended) is taken to the Listing Premium popup for that listing. */
      try{
        var uidNow = s.data.session.user.id, hereNow = (location.pathname.split("/").pop() || "index.html").toLowerCase();
        var promptKey = "rn_lp_prompt_" + uidNow;
        if(hereNow !== "login.html" && hereNow !== "create-listing.html" && !sessionStorage.getItem(promptKey)){
          sessionStorage.setItem(promptKey, "1");
          var me = await client.from("profiles").select("role").eq("id", uidNow).maybeSingle();
          if(me.data && me.data.role === "landlord"){
            var paid = await client.rpc("my_active_listing_premium_ids");
            var mine = await client.from("listings").select("id").eq("landlord_id", uidNow).is("deleted_at", null).in("status", ["approved", "inactive"]).order("created_at", { ascending: false });
            if(!paid.error && !mine.error){
              var paidIds = {}; (paid.data || []).forEach(function(x){ paidIds[x.listing_id] = true; });
              var unpaid = (mine.data || []).filter(function(x){ return !paidIds[x.id]; })[0];
              if(unpaid){ location.href = "my-listings.html?promote=" + encodeURIComponent(unpaid.id); return; }
            }
          }
        }
      }catch(e){}
      if(!nav) return;
      var link = nav.querySelector("#navMsg");
      if(!link){
        link = document.createElement("a");
        link.href = "messages.html"; link.id = "navMsg";
        link.appendChild(document.createTextNode("Messages"));
        nav.insertBefore(link, nav.querySelector("a.pill") || null);
      }
      var badge = link.querySelector(".mbadge");
      if(!badge){
        badge = document.createElement("span");
        badge.className = "mbadge hide";
        link.appendChild(badge);
      }
      if(location.pathname.split("/").pop() === "messages.html"){
        link.classList.add("on");
        link.setAttribute("aria-current","page");
      }
      var refresh = async function(){
        try{
          var r = await client.rpc("my_unread_count"); var n = typeof r.data === "number" ? r.data : 0;
          badge.textContent = n > 99 ? "99+" : String(n); badge.className = "mbadge" + (n > 0 ? "" : " hide");
          var mobileBadge=document.getElementById("rnMobileUnread");
          if(mobileBadge){mobileBadge.textContent=n>99?"99+":String(n);mobileBadge.hidden=!(n>0);}
          link.setAttribute("aria-label", n > 0 ? "Messages, " + n + " unread" : "Messages");
        }catch(e){}
      };
      var unreadTimer=null;
      function startUnreadPolling(){ if(unreadTimer===null && !document.hidden) unreadTimer=setInterval(refresh,60000); }
      function stopUnreadPolling(){ if(unreadTimer!==null){ clearInterval(unreadTimer); unreadTimer=null; } }
      refresh(); startUnreadPolling();
      window.addEventListener("focus", function(){ refresh(); startUnreadPolling(); });
      window.addEventListener("blur", stopUnreadPolling);
      window.addEventListener("rn:unread", refresh);
      document.addEventListener("visibilitychange", function(){
        if(!document.hidden){ refresh(); startUnreadPolling(); } else { stopUnreadPolling(); }
      });
    }catch(e){ showPage(); }
  });
})();
