/* randomUUID fallback for older iOS Safari (< 15.4) */
if(window.crypto&&crypto.getRandomValues&&!crypto.randomUUID){crypto.randomUUID=function(){var b=new Uint8Array(16);crypto.getRandomValues(b);b[6]=b[6]&15|64;b[8]=b[8]&63|128;var h=[].map.call(b,function(x){return("0"+x.toString(16)).slice(-2)}).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)}}
/* Contact Pass prices are supplied by the Cashfree server endpoint. */
var PASS = { price: "$25.00", term: "one payment, valid for 7 months", environment: "sandbox" };

function passEl(tag, cls, text){ var e = document.createElement(tag); if(cls) e.className = cls; if(text !== undefined) e.textContent = text; return e; }
function passDate(d){ return new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }); }
async function passInfo(){
  try{
    var r = await sb.rpc("my_pass_info"); var d = r.data && r.data[0];
    return d ? { active: d.active === true, expires: d.expires_at, ever: d.ever_had === true } : { active: false, expires: null, ever: false };
  }catch(e){ return { active: false, expires: null, ever: false }; }
}
function passStatusText(i){
  if(i.active) return i.expires ? "Contact Pass active until " + passDate(i.expires) + "." : "Contact Pass active (no end date).";
  if(i.ever && i.expires) return "Your Contact Pass expired on " + passDate(i.expires) + ".";
  return "No active Contact Pass.";
}
async function passCall(body){
  body = Object.assign({ product: "pass" }, body || {});
  var r = await sb.functions.invoke("cashfree-payments", { body: body });
  if(r.error){
    var m = "Something went wrong. Please try again.";
    try{ var j = await r.error.context.json(); if(j && j.error){ m = j.error; } }catch(e){}
    throw new Error(m);
  }
  if(r.data && r.data.error) throw new Error(r.data.error);
  return r.data;
}
/* The payment box. A user who already has an active pass never sees a payment button,
   and the pay button only appears again after the pass has expired. */
function passBox(onDone){
  var d = passEl("div", "pass");
  d.appendChild(passEl("p", "passfine", "Checking your Contact Pass..."));
  Promise.all([passInfo(), sb.auth.getSession()]).then(async function(r){
    var info = r[0], session = r[1].data.session; d.textContent = "";
    var profileResult = session ? await sb.from("profiles").select("role,phone").eq("id", session.user.id).maybeSingle() : null;
    var role = profileResult && profileResult.data ? profileResult.data.role : null;
    if(session && role === "landlord"){
      d.appendChild(passEl("p", "passfine", "The Contact Pass is for renter accounts. As a landlord, you get Listing Premium ($35 for 7 months) for each property. It unlocks the enquiries sent to that property."));
      var lp = passEl("a", "", "Open My Listings"); lp.href = "my-listings.html"; d.appendChild(lp);
      return;
    }
    if(session && role === "admin"){
      d.appendChild(passEl("p", "", "Admin accounts can review listing contacts without purchasing a renter pass."));
      return;
    }
    var returnParams = new URLSearchParams(location.search);
    var returnedOrder = returnParams.get("cashfree_order_id");
    if(returnedOrder && returnParams.get("cashfree_product") === "pass"){
      d.appendChild(passEl("p","passfine","Verifying your Cashfree card payment..."));
      try{
        var returned = await passCall({action:"verify",order_id:returnedOrder});
        if(returned && returned.ok){
          history.replaceState(null,"",location.pathname);
          d.textContent = "";
          d.appendChild(passEl("p","passfine","Payment successful! Your Renter Premium Contact Pass is active until " + passDate(returned.expires_at) + "."));
          if(window.renterHerePaymentToast) await window.renterHerePaymentToast("Payment successful","Your Renter Premium Contact Pass is active.");
          if(onDone) onDone();
          return;
        }
        if(returned && returned.pending){
          d.textContent = "";
          d.appendChild(passEl("p","passnote","Cashfree is still confirming this payment. Do not pay again. Refresh this page shortly to check the final status."));
          return;
        }
        throw new Error("Cashfree has not confirmed this payment. Please contact support before trying again.");
      }catch(returnError){
        d.textContent = "";
        d.appendChild(passEl("p","passnote",returnError.message || "We could not verify this payment yet. Please do not pay again."));
        return;
      }
    }
    if(info.active){
      var usageResult = await sb.rpc("my_contact_usage");
      var used = usageResult.error ? 0 : Math.max(0, Number(usageResult.data) || 0);
      d.appendChild(passEl("p", "", passStatusText(info) + " This pass includes up to 3 different listing contact details. Used: " + Math.min(used, 3) + "/3. You do not need to pay again while it is active."));
      if(used >= 3){ var more = passEl("a", "", "Contact us for a bigger premium offer"); more.href = "contact.html?topic=premium-upgrade"; d.appendChild(more); }
      return;
    }
    if(!session){
      d.appendChild(passEl("p", "", "Log in to buy a Contact Pass."));
      var lg = passEl("a", "", "Log in or sign up"); lg.href = "login.html"; d.appendChild(lg); return;
    }
    if(info.ever && info.expires){ d.appendChild(passEl("p", "passfine", "Your last pass expired on " + passDate(info.expires) + ".")); }
    try{
      var quote = await passCall({ action: "config" });
      if(quote && quote.price){ PASS.price = "$" + Number(quote.price).toFixed(2); }
      if(quote && quote.days){ PASS.term = Number(quote.days) === 210 ? "one payment, valid for 7 months" : "one payment, valid for " + Number(quote.days) + " days"; }
      if(quote && quote.environment){ PASS.environment = quote.environment; }
    }catch(e){
      d.appendChild(passEl("p", "passnote", e.message || "Could not load the Premium price. Please refresh and try again."));
      try{
        await passCall({action:"report-failure",attempt_id:crypto.randomUUID(),stage:"sdk-load",reason:String(e&&e.message||e).slice(0,450)});
      }catch(reportError){ console.warn("RenterHere config failure alert could not be queued:",reportError); }
      return;
    }
    if(!quote || quote.ready!==true || !quote.environment){
      d.appendChild(passEl("p","passnote","Cashfree card checkout is not configured yet. Please contact support@renterhere.com."));
      try{
        await passCall({action:"report-failure",attempt_id:crypto.randomUUID(),stage:"sdk-load",reason:"The Cashfree payment config is not ready."});
      }catch(reportError){ console.warn("RenterHere config readiness alert could not be queued:",reportError); }
      return;
    }
    buildPay(d, onDone, role, profileResult && profileResult.data ? profileResult.data.phone : null);
  });
  return d;
}
function ensurePassCheckoutStyles(){
  if(document.getElementById("rhPassCheckoutStyles")) return;
  var style = passEl("style", "");
  style.id = "rhPassCheckoutStyles";
  style.textContent = [
    ".rh-checkout-overlay{position:fixed;inset:0;z-index:100001;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(4,25,30,.78);overflow-y:auto;overscroll-behavior:contain}",
    ".rh-checkout-overlay.hide{display:none!important}",
    ".rh-checkout-dialog{width:min(100%,560px);max-height:calc(100dvh - 36px);overflow-y:auto;overscroll-behavior:contain;background:#fff;border:1px solid #d6e8e3;border-radius:20px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.32);color:#1a2e2c}",
    ".rh-checkout-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}",
    ".rh-checkout-kicker{display:block;color:#0b7a6e;font-size:.68rem;font-weight:800;letter-spacing:.12em;margin-bottom:5px}",
    ".rh-checkout-head h2{margin:0;color:#0a2e36;font-size:1.25rem;line-height:1.2}",
    ".rh-checkout-close{width:38px;height:38px;min-width:38px;margin:0;padding:0;border:1px solid #d6e8e3;border-radius:50%;background:#f4faf8;color:#0a2e36;font-size:1.55rem;line-height:1;cursor:pointer}",
    ".rh-checkout-total{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 14px;margin-bottom:10px;border:1px solid #d6e8e3;border-radius:12px;background:#f4faf8}",
    ".rh-checkout-total b,.rh-checkout-total span{display:block}",
    ".rh-checkout-total span{margin-top:3px;color:#5a6e6b;font-size:.78rem;line-height:1.35}",
    ".rh-checkout-total>strong{white-space:nowrap;color:#0a2e36;font-size:1.25rem}",
    ".rh-checkout-total>strong small{font-size:.7rem}",
    ".rh-checkout-safe,.rh-checkout-foot{margin:8px 0;color:#5a6e6b;font-size:.78rem;line-height:1.45}",
    ".rh-checkout-loading{display:flex;align-items:center;gap:12px;margin:10px 0;padding:13px;border:1px solid #cde4dc;border-radius:12px;background:#f3faf7;color:#1a2e2c}",
    ".rh-checkout-loading.hide{display:none!important}",
    ".rh-checkout-loading .rh-checkout-spinner{width:23px;height:23px;flex:none;border:3px solid #cfe3dc;border-top-color:#0b7a6e;border-radius:50%;animation:rhPassSpin .8s linear infinite}",
    ".rh-checkout-loading strong{display:block;font-size:.88rem}",
    ".rh-checkout-loading small{display:block;margin-top:2px;color:#5a6e6b;font-size:.76rem;line-height:1.4}",
    ".rh-card-panel{margin-top:14px;padding:16px;border:1px solid #d6e8e3;border-radius:14px;background:#fbfefd}",
    ".rh-standard-card-slot{width:100%;min-width:0;min-height:56px;overflow:visible}",
    ".rh-standard-card-source{width:100%;min-width:0;margin:0 0 10px;overflow:visible}",
    ".rh-standard-card-source:last-child{margin-bottom:0}",
    ".rh-standard-card-slot iframe{width:100%!important;max-width:100%!important}",
    ".rh-card-panel h3{margin:0 0 8px;color:#0a2e36;font-size:1rem}",
    ".rh-card-panel label{display:block;margin:10px 0 5px;color:#25423e;font-size:.83rem;font-weight:650}",
    ".rh-card-field{min-height:46px;width:100%;padding:9px 11px;border:1px solid #cbdcd7;border-radius:9px;background:#fff;overflow:hidden}",
    ".rh-card-field:focus-within{outline:2px solid #0b7a6e;outline-offset:1px}",
    ".rh-card-field iframe{width:100%;min-height:26px}",
    ".rh-card-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}",
    ".rh-card-pay{width:100%;min-height:48px;margin:16px 0 0;padding:12px 16px;border:0;border-radius:11px;background:#0b7a6e;color:#fff;font:700 1rem system-ui,sans-serif;cursor:pointer}",
    ".rh-card-pay:disabled{opacity:.55;cursor:wait}",
    ".rh-card-pay.is-loading{opacity:.9}",
    ".rh-card-pay.is-loading::before{content:\"\";display:inline-block;width:16px;height:16px;margin-right:9px;vertical-align:-3px;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;animation:rhPassSpin .8s linear infinite}",
    "@keyframes rhPassSpin{to{transform:rotate(360deg)}}",
    ".rh-card-pay.is-paid,.rh-card-pay.is-paid:disabled{background:#0f6b4f;opacity:1;cursor:default}",
    ".rh-billing-toggle{display:flex;align-items:center;gap:8px;margin-top:12px;padding:10px 12px;border:1px solid #cbdcd7;border-radius:9px;background:#f4faf8;color:#0b6b60;font:650 .84rem system-ui,sans-serif;cursor:pointer}",
    ".rh-billing-toggle:hover{background:#eaf6f2}",
    ".rh-billing-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;padding:12px;border:1px solid #d6e8e3;border-radius:11px;background:#fff}",
    ".rh-billing-item{min-width:0}",
    ".rh-billing-item.wide{grid-column:1/-1}",
    ".rh-billing-item label{display:block;margin:0 0 5px;color:#25423e;font-size:.78rem;font-weight:650}",
    ".rh-billing-input{width:100%;min-height:42px;padding:9px 10px;border:1px solid #cbdcd7;border-radius:8px;background:#fff;color:#1a2e2c;font:400 .9rem system-ui,sans-serif;box-sizing:border-box}",
    ".rh-billing-input:focus{outline:2px solid #0b7a6e;outline-offset:1px}",
    "@media(max-width:440px){.rh-billing-fields{grid-template-columns:1fr}.rh-billing-item.wide{grid-column:auto}}",
    ".rh-checkout-foot{text-align:center;margin-top:11px}",
    "#renterPassCheckoutMessage{min-height:1.3em;margin:9px 0 0;font-size:.86rem;line-height:1.4}",
    "#renterPassCheckoutMessage.err{color:#b3261e}",
    "#renterPassCheckoutMessage.ok{color:#0f6b4f}",
    "@media(max-width:600px){.rh-checkout-overlay{align-items:center;padding:10px}.rh-checkout-dialog{width:100%;max-height:calc(100dvh - 20px);padding:calc(15px + env(safe-area-inset-top)) 14px calc(15px + env(safe-area-inset-bottom));border-radius:16px}.rh-checkout-head{margin-bottom:9px}.rh-checkout-head h2{font-size:1.08rem}.rh-checkout-total{padding:9px 10px}.rh-card-panel{padding:12px}.rh-card-field{min-height:43px;padding:8px}.rh-card-panel label{margin:8px 0 4px}.rh-card-pay{min-height:46px;margin-top:13px}}",
    "@media(max-width:360px){.rh-checkout-overlay{padding:7px}.rh-checkout-dialog{max-height:calc(100dvh - 14px);padding:13px 11px}.rh-card-grid{gap:8px}.rh-checkout-safe,.rh-checkout-foot{font-size:.72rem}}",
    "@media(max-height:650px){.rh-checkout-dialog{padding-top:12px;padding-bottom:12px}.rh-checkout-head{margin-bottom:7px}.rh-card-panel label{margin:6px 0 3px}.rh-card-field{min-height:38px}.rh-card-pay{min-height:42px;margin-top:10px}}"
  ].join("\n");
  document.head.appendChild(style);
}

function passBillingAddressBlock(prefix){
  var root=passEl("div","rh-billing-wrap hide");
  var toggle=passEl("button","rh-billing-toggle","+ Add billing address (Optional)");
  toggle.type="button";
  toggle.setAttribute("aria-expanded","false");
  var fields=passEl("div","rh-billing-fields hide");
  function makeField(key,labelText,placeholder,autocomplete,wide){
    var item=passEl("div","rh-billing-item"+(wide?" wide":""));
    var label=passEl("label","",labelText);
    var input=passEl("input","rh-billing-input");
    input.type="text";
    input.id=prefix+"-"+key;
    input.placeholder=placeholder||"";
    input.autocomplete=autocomplete||"off";
    label.htmlFor=input.id;
    item.appendChild(label);
    item.appendChild(input);
    fields.appendChild(item);
    return input;
  }
  var line1=makeField("line1","Street address","Street address","address-line1",true);
  var line2=makeField("line2","Apartment, suite or unit","Apt, suite, unit","address-line2",true);
  var city=makeField("city","City","City","address-level2",false);
  var state=makeField("state","State / Province","State or province","address-level1",false);
  var postal=makeField("postal","ZIP / Postal code","ZIP or postal code","postal-code",false);
  var country=makeField("country","Country code","US","country",false);
  country.value="US";
  toggle.onclick=function(){
    var opening=fields.classList.contains("hide");
    fields.classList.toggle("hide");
    toggle.setAttribute("aria-expanded",opening?"true":"false");
    toggle.textContent=opening?"− Hide billing address":"+ Add billing address (Optional)";
  };
  root.appendChild(toggle);
  root.appendChild(fields);
  return {
    element:root,
    read:function(){
      if(fields.classList.contains("hide")) return null;
      var a={
        addressLine1:line1.value.trim(),
        addressLine2:line2.value.trim(),
        adminArea1:state.value.trim(),
        adminArea2:city.value.trim(),
        postalCode:postal.value.trim(),
        countryCode:country.value.trim().toUpperCase()
      };
      if(![a.addressLine1,a.addressLine2,a.adminArea1,a.adminArea2,a.postalCode].some(Boolean)) return null;
      if(!a.addressLine1||!a.adminArea2||!a.postalCode||!a.countryCode){
        throw new Error("Complete the street address, city, ZIP / postal code and country code, or leave the optional address empty.");
      }
      if(!/^[A-Z]{2}$/.test(a.countryCode)){
        throw new Error("Enter a valid 2-letter country code, such as US.");
      }
      Object.keys(a).forEach(function(key){if(!a[key]) delete a[key];});
      return a;
    },
    reset:function(){
      [line1,line2,city,state,postal,country].forEach(function(input){input.value="";});
      fields.classList.add("hide");
      toggle.textContent="+ Add billing address (Optional)";
      toggle.setAttribute("aria-expanded","false");
    }
  };
}

async function loadCashfreeSdk(){
  if(window.Cashfree) return;
  if(window.rhCashfreeSdkPromise) return window.rhCashfreeSdkPromise;
  window.rhCashfreeSdkPromise = new Promise(function(resolve,reject){
    var old=document.querySelector('script[data-rh-cashfree-sdk="1"]');
    if(old) old.remove();
    var script=document.createElement("script");
    script.src="https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async=true;
    script.dataset.rhCashfreeSdk="1";
    script.onload=function(){ if(window.Cashfree) resolve(); else reject(new Error("Cashfree checkout could not be initialized.")); };
    script.onerror=function(){ window.rhCashfreeSdkPromise=null; reject(new Error("Could not load Cashfree secure checkout. Check your connection and try again.")); };
    document.head.appendChild(script);
  });
  return window.rhCashfreeSdkPromise;
}

function buildPay(d, onDone, role, savedPhone){
  ensurePassCheckoutStyles();
  var price = passEl("p", "pass-plan-price");
  price.appendChild(document.createTextNode(PASS.price + " USD "));
  price.appendChild(passEl("small", "", "/ 7 months"));
  d.appendChild(price);
  d.appendChild(passEl("p", "pass-plan-intro", "One secure Cashfree card payment for " + PASS.term + ". No automatic renewal. Your Renter Premium access starts after Cashfree confirms the payment."));
  var benefits = passEl("ul", "pass-plan-benefits");
  ["Unlock landlord phone numbers when provided","View landlord email and WhatsApp details when available","Get up to 3 distinct listing contact leads per pass period","Use the pass while searching across available rental listings","No automatic renewal — one-time payment"].forEach(function(item){ benefits.appendChild(passEl("li", "", item)); });
  d.appendChild(benefits);
  d.appendChild(passEl("p", "passfine", "Need more than 3 contact leads? Contact RenterHere about additional access."));

  var phoneLabel=passEl("label","","Mobile phone (include country code)");
  phoneLabel.style.cssText="display:block;margin:14px 0 5px;font-weight:650";
  var phone=passEl("input","pass-phone");
  phone.type="tel";
  phone.autocomplete="tel";
  phone.inputMode="tel";
  phone.placeholder="+1 555 123 4567";
  phone.value=String(savedPhone||"");
  phone.style.cssText="width:100%;min-height:44px;padding:10px 12px;border:1px solid #cbdcd7;border-radius:10px;font:inherit";
  phoneLabel.appendChild(phone);
  d.appendChild(phoneLabel);
  d.appendChild(passEl("p","passfine","Card details are entered securely on Cashfree. RenterHere never receives or stores your card number or CVV."));
  var pay=passEl("button","main","Get Verified · Pay "+PASS.price+" USD");
  pay.type="button";
  pay.style.cssText="margin-top:14px;min-height:48px;padding:12px 22px;border-radius:12px;background:var(--blue);color:#fff;font-weight:700";
  d.appendChild(pay);
  var status=passEl("p","passfine","");
  status.setAttribute("role","status");
  status.setAttribute("aria-live","polite");
  d.appendChild(status);
  var checkButton=null;
  var busy=false;
  var activeOrder=null;
  var attemptId=null;

  async function reportFailure(stage,reason,orderID){
    try{
      return await passCall({action:"report-failure",attempt_id:attemptId||crypto.randomUUID(),
        order_id:orderID||null,stage:stage,reason:String(reason||"Cashfree checkout did not complete.").slice(0,450)});
    }catch(error){ console.warn("RenterHere Cashfree payment alert could not be queued:",error); return null; }
  }
  function showPending(orderID){
    status.textContent="Cashfree is still confirming this payment. Do not pay again. Check the status again shortly.";
    pay.disabled=false;
    pay.textContent="Check payment status";
    pay.onclick=function(){ verifyOrder(orderID); };
  }
  async function verifyOrder(orderID){
    if(busy) return;
    busy=true;
    pay.disabled=true;
    pay.textContent="Verifying payment...";
    status.textContent="Checking the final Cashfree payment status. Please do not close this page.";
    try{
      var result=await passCall({action:"verify",order_id:orderID});
      if(result && result.ok){
        status.textContent="Payment successful! Your Renter Premium Contact Pass is active until "+passDate(result.expires_at)+".";
        pay.textContent="✓ Payment successful";
        pay.disabled=true;
        if(window.renterHerePaymentToast) await window.renterHerePaymentToast("Payment successful","Your Renter Premium Contact Pass is active until "+passDate(result.expires_at)+".");
        if(onDone) onDone();
        return;
      }
      if(result && result.pending){ showPending(orderID); return; }
      throw new Error(result && result.error ? result.error : "Cashfree has not confirmed this payment.");
    }catch(error){
      status.textContent=error.message||"Payment status could not be verified. Do not pay again until you check the order.";
      pay.disabled=false;
      pay.textContent="Check payment status";
      pay.onclick=function(){ verifyOrder(orderID); };
    }finally{
      busy=false;
    }
  }
  pay.onclick=async function(){
    if(busy) return;
    var phoneValue=phone.value.trim();
    if(phoneValue.replace(/[^\d]/g,"").length<8){
      status.textContent="Enter a valid phone number with country code.";
      phone.focus();
      return;
    }
    busy=true;
    pay.disabled=true;
    pay.textContent="Preparing secure checkout...";
    status.textContent="Creating your secure Cashfree card order...";
    attemptId=crypto.randomUUID();
    try{
      var order=await passCall({action:"create",attempt_id:attemptId,phone:phoneValue});
      if(order && order.ok && order.already_paid){
        busy=false;
        await verifyOrder(order.order_id);
        return;
      }
      if(!order || !order.payment_session_id || !order.order_id) throw new Error("Cashfree did not return a valid payment session.");
      activeOrder=order.order_id;
      await loadCashfreeSdk();
      var cashfree=window.Cashfree({mode:PASS.environment==="production"?"production":"sandbox"});
      pay.textContent="Complete card payment...";
      status.textContent="Cashfree secure checkout is opening. Follow the card verification steps.";
      var outcome=await cashfree.checkout({paymentSessionId:order.payment_session_id,redirectTarget:"_modal"});
      if(outcome && outcome.redirect){
        status.textContent="Cashfree redirected the checkout. Return here after payment to verify the result.";
        return;
      }
      busy=false;
      await verifyOrder(activeOrder);
      if(outcome && outcome.error && status.textContent.indexOf("still confirming")<0){
        await reportFailure("card-checkout",outcome.error.message||"Cashfree checkout reported a card error.",activeOrder);
      }
    }catch(error){
      status.textContent=error.message||"Cashfree could not complete checkout. Please try again.";
      pay.disabled=false;
      pay.textContent="Get Verified · Pay "+PASS.price+" USD";
      if(activeOrder) await reportFailure("card-checkout",error.message,activeOrder);
      else await reportFailure("create",error.message,null);
    }finally{
      busy=false;
      if(!pay.disabled && pay.textContent==="Preparing secure checkout...") pay.textContent="Get Verified · Pay "+PASS.price+" USD";
    }
  };
}
