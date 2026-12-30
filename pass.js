/* randomUUID fallback for older iOS Safari (< 15.4) */
if(window.crypto&&crypto.getRandomValues&&!crypto.randomUUID){crypto.randomUUID=function(){var b=new Uint8Array(16);crypto.getRandomValues(b);b[6]=b[6]&15|64;b[8]=b[8]&63|128;var h=[].map.call(b,function(x){return("0"+x.toString(16)).slice(-2)}).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)}}
/* Contact Pass settings. Keep the price text in sync with the PASS_PRICE / PASS_DAYS secrets of the paypal-pass function.
   Put your PayPal Client ID (it is public, it is safe here) in clientId. Leave it empty to keep payment switched off. */
var PASS = { price: "$25.00", term: "one payment, valid for 7 months", clientId: "" };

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
  var r = await sb.functions.invoke("paypal-pass", { body: body });
  if(r.error){
    var m = "Something went wrong. Please try again.";
    try{ var j = await r.error.context.json(); if(j && j.error){ m = j.error; } }catch(e){}
    throw new Error(m);
  }
  return r.data;
}
/* The payment box. A user who already has an active pass never sees a payment button,
   and the pay button only appears again after the pass has expired. */
function passBox(onDone){
  var d = passEl("div", "pass");
  d.appendChild(passEl("p", "passfine", "Checking your Contact Pass..."));
  Promise.all([passInfo(), sb.auth.getSession()]).then(async function(r){
    var info = r[0], session = r[1].data.session; d.textContent = "";
    var profileResult = session ? await sb.from("profiles").select("role").eq("id", session.user.id).maybeSingle() : null;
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
      if(quote && quote.client_id){ PASS.clientId = quote.client_id; }
      if(quote && quote.environment){ PASS.environment = quote.environment; }
    }catch(e){
      d.appendChild(passEl("p", "passnote", e.message || "Could not load the Premium price. Please refresh and try again."));
      try{
        await passCall({action:"report-failure",attempt_id:crypto.randomUUID(),stage:"sdk-load",reason:String(e&&e.message||e).slice(0,450)});
      }catch(reportError){ console.warn("RenterHere config failure alert could not be queued:",reportError); }
      return;
    }
    if(!quote || quote.ready!==true || !quote.client_id || quote.environment!=="live"){
      d.appendChild(passEl("p","passnote","Live PayPal checkout is not ready. Please contact support@renterhere.com before trying again."));
      try{
        await passCall({action:"report-failure",attempt_id:crypto.randomUUID(),stage:"sdk-load",reason:"The payment config response was not ready for Live checkout."});
      }catch(reportError){ console.warn("RenterHere config readiness alert could not be queued:",reportError); }
      return;
    }
    buildPay(d, onDone, role);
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

function buildPay(d, onDone, role){
  ensurePassCheckoutStyles();
  var price = passEl("p", "pass-plan-price");
  price.appendChild(document.createTextNode(PASS.price + " USD "));
  price.appendChild(passEl("small", "", "/ 7 months"));
  d.appendChild(price);
  d.appendChild(passEl("p", "pass-plan-intro", "One secure payment for " + PASS.term + ". No automatic renewal. Your Renter Premium access starts after PayPal confirms the payment."));
  var benefits = passEl("ul", "pass-plan-benefits");
  ["Unlock landlord phone numbers when provided","View landlord email and WhatsApp details when available","Get up to 3 distinct listing contact leads per pass period","Use the pass while searching across available rental listings","No automatic renewal — one-time payment"].forEach(function(item){ benefits.appendChild(passEl("li", "", item)); });
  d.appendChild(benefits);
  d.appendChild(passEl("p", "passfine", "Need more than 3 contact leads? Contact RenterHere about additional access."));

  var continueButton = passEl("button", "main", "Get Verified");
  continueButton.type = "button";
  continueButton.style.cssText = "margin-top:14px;min-height:48px;padding:12px 22px;border-radius:12px;background:var(--blue);color:#fff;font-weight:700";
  d.appendChild(continueButton);
  d.appendChild(passEl("p", "passfine", "Pay securely by Debit or Credit Card in the next popup."));
  var modal = null, sdkPromise = null, paymentUiReady = false, paymentLoading = false;
  var cardFields = null, paymentBusy = false, paid = false, errorShown = false, watchdog = null, billingAddressUi = null, activeOrderID = null;
  var paymentAttemptId = null, paymentFailureReported = false;

  async function reportPaymentFailure(stage, reason, orderID){
    if(paymentFailureReported) return;
    if(!paymentAttemptId) paymentAttemptId=crypto.randomUUID();
    paymentFailureReported=true;
    try{
      var result=await passCall({action:"report-failure",attempt_id:paymentAttemptId,orderID:orderID||null,stage:stage,reason:String(reason||"Payment did not complete.").slice(0,450)});
      if(!result || result.emailed!==true) console.warn("RenterHere payment alert was not accepted by Resend:",result);
      return result;
    }catch(error){
      paymentFailureReported=false;
      console.warn("RenterHere payment alert could not be queued:",error);
      return null;
    }
  }
  function note(message, kind){
    var el = modal && modal.querySelector("#renterPassCheckoutMessage");
    if(el){ el.textContent = message || ""; el.className = "note" + (kind ? " " + kind : ""); }
  }
  function setPayState(state){
    var b = modal && modal._payButton; if(!b) return;
    b.classList.remove("is-loading","is-paid");
    b.setAttribute("aria-busy", state === "loading" ? "true" : "false");
    if(state === "loading"){ b.disabled = true; b.classList.add("is-loading"); b.textContent = "Processing payment..."; }
    else if(state === "paid"){ b.disabled = true; b.classList.add("is-paid"); b.textContent = "\u2713 Payment successful"; }
    else if(state === "ready"){ b.disabled = false; b.textContent = "Get Verified"; }
    else { b.disabled = true; b.textContent = "Get Verified"; }
  }
  function clearWatchdog(){ if(watchdog){ clearTimeout(watchdog); watchdog = null; } }
  function startWatchdog(){
    clearWatchdog();
    watchdog = setTimeout(function(){
      watchdog = null; paymentBusy = false; errorShown = true; setPayState("ready");
      note("PayPal is taking longer than usual. Do not submit another payment until the final status is checked. If you were charged but Premium is not active, contact support@renterhere.com.","err");
      reportPaymentFailure("capture","Checkout confirmation timed out in the browser; the final PayPal payment status needs review.",activeOrderID);
    }, 180000);
  }
  function closeModal(){
    if(!modal) return;
    clearWatchdog();
    if(!paid){ paymentBusy = false; if(paymentUiReady && cardFields) setPayState("ready"); }
    modal.classList.add("hide");
    document.body.style.overflow = modal.dataset.previousOverflow || "";
  }
  function createModal(){
    if(modal) return modal;
    modal = passEl("div", "rh-checkout-overlay hide");
    modal.id = "renterPassCheckoutModal";
    modal.setAttribute("role","dialog");
    modal.setAttribute("aria-modal","true");
    modal.setAttribute("aria-labelledby","renterPassCheckoutTitle");
    var dialog = passEl("div","rh-checkout-dialog");
    var head = passEl("div","rh-checkout-head");
    var heading = passEl("div","");
    heading.appendChild(passEl("span","rh-checkout-kicker","RENTERHERE SECURE CHECKOUT"));
    var title = passEl("h2","", "Complete your Renter Premium purchase");
    title.id = "renterPassCheckoutTitle";
    heading.appendChild(title);
    var close = passEl("button","rh-checkout-close","×");
    close.type = "button"; close.setAttribute("aria-label","Close checkout");
    close.onclick = closeModal;
    head.appendChild(heading); head.appendChild(close); dialog.appendChild(head);

    var total = passEl("div","rh-checkout-total");
    var totalText = passEl("div","");
    totalText.appendChild(passEl("b","","Renter Premium"));
    totalText.appendChild(passEl("span","","One-time payment · " + PASS.term + " · No automatic renewal"));
    total.appendChild(totalText);
    var amount = passEl("strong", "", PASS.price + " ");
    amount.appendChild(passEl("small","","USD"));
    total.appendChild(amount); dialog.appendChild(total);
    dialog.appendChild(passEl("p","rh-checkout-safe","🔒 Card details are entered into secure PayPal-hosted fields. RenterHere does not receive or store your card number or CVV."));

    var terms = passEl("p","pass-consent-copy");
    terms.style.cssText = "margin:8px 0;padding:10px 12px;border:1px solid #d6e8e3;border-radius:10px;background:#f4faf8;color:#526966;font-size:13px;line-height:1.45";
    terms.appendChild(document.createTextNode("By continuing with payment, you agree to the "));
    var link=passEl("a","","Terms of Service"); link.href="terms.html"; link.target="_blank"; link.rel="noopener";
    terms.appendChild(link);
    terms.appendChild(document.createTextNode(". This is a one-time payment with no automatic renewal."));
    dialog.appendChild(terms);

    var loading=passEl("div","rh-checkout-loading hide");
    loading.id="renterPassCheckoutLoading";
    loading.setAttribute("role","status");
    loading.setAttribute("aria-live","polite");
    loading.setAttribute("aria-busy","true");
    loading.appendChild(passEl("span","rh-checkout-spinner"));
    var loadingCopy=passEl("span","");
    loadingCopy.appendChild(passEl("strong","","Loading secure and safe checkout…"));
    loadingCopy.appendChild(passEl("small","","PayPal is securely preparing your card payment options. Please wait."));
    loading.appendChild(loadingCopy);
    dialog.appendChild(loading);

    var card=passEl("section","rh-card-panel");
    card.appendChild(passEl("h3","","Pay with Debit or Credit Card"));
    var advancedFields=passEl("div","hide");
    advancedFields.id="renterPassAdvancedCardFields";
    var nameLabel=passEl("label","","Cardholder name");
    advancedFields.appendChild(nameLabel);
    var nameSlot=passEl("div","rh-card-field"); nameSlot.id="renterPassCardNameField"; advancedFields.appendChild(nameSlot);

    var numberLabel=passEl("label","","Card number");
    advancedFields.appendChild(numberLabel);
    var numberSlot=passEl("div","rh-card-field"); numberSlot.id="renterPassCardNumberField"; advancedFields.appendChild(numberSlot);

    var grid=passEl("div","rh-card-grid");
    var expiryWrap=passEl("div","");
    expiryWrap.appendChild(passEl("label","","Expiry date"));
    var expirySlot=passEl("div","rh-card-field"); expirySlot.id="renterPassCardExpiryField"; expiryWrap.appendChild(expirySlot);
    var cvvWrap=passEl("div","");
    cvvWrap.appendChild(passEl("label","","Security code (CVV)"));
    var cvvSlot=passEl("div","rh-card-field"); cvvSlot.id="renterPassCardCvvField"; cvvWrap.appendChild(cvvSlot);
    grid.appendChild(expiryWrap); grid.appendChild(cvvWrap); advancedFields.appendChild(grid);

    card.appendChild(advancedFields);

    billingAddressUi=passBillingAddressBlock("renterPassBillingAddress");
    card.appendChild(billingAddressUi.element);

    var standardFields=passEl("div","hide");
    standardFields.id="renterPassStandardCardFields";
    var standardSlot=passEl("div","rh-standard-card-slot");
    standardSlot.id="renterPassStandardCardButton";
    var renterCardFundingSlot=passEl("div","rh-standard-card-source");
    renterCardFundingSlot.id="renterPassCardFundingButton";
    var renterWalletFundingSlot=passEl("div","rh-standard-card-source");
    renterWalletFundingSlot.id="renterPassWalletFundingButton";
    standardSlot.appendChild(renterCardFundingSlot);
    standardSlot.appendChild(renterWalletFundingSlot);
    standardFields.appendChild(standardSlot);
    card.appendChild(standardFields);

    var payButton=passEl("button","rh-card-pay","Get Verified");
    payButton.type="button"; payButton.disabled=true; payButton.id="renterPassCardPay";
    payButton.onclick=submitCardPayment;
    card.appendChild(payButton);

    dialog.appendChild(card);
    var message=passEl("p","note","");
    message.id="renterPassCheckoutMessage";
    message.setAttribute("role","status");
    message.setAttribute("aria-live","polite");
    dialog.appendChild(message);
    dialog.appendChild(passEl("p","rh-checkout-foot","No automatic renewal. Your pass activates after PayPal confirms the payment."));
    modal.appendChild(dialog);
    modal.addEventListener("click",function(event){if(event.target===modal) closeModal();});
    document.addEventListener("keydown",function(event){if(event.key==="Escape" && !modal.classList.contains("hide")) closeModal();});
    document.body.appendChild(modal);
    modal._payButton=payButton;
    modal._billingAddressReader=billingAddressUi.read;
    return modal;
  }
  async function loadSdk(config){
    if(sdkPromise) return sdkPromise;
    if(window.paypal && typeof window.paypal.Buttons==="function"){
      sdkPromise=Promise.resolve(); return sdkPromise;
    }
    sdkPromise=new Promise(function(resolve,reject){
      var staleScript=document.querySelector('script[data-rh-renter-paypal="1"]');
      // A script that previously timed out or errored will not fire its old load/error event again.
      // Remove it so a buyer retry starts a fresh PayPal SDK request.
      if(staleScript) staleScript.remove();

      var script=document.createElement("script");
      var settled=false, timeoutId;
      function finish(error){
        if(settled) return;
        settled=true;
        if(timeoutId) clearTimeout(timeoutId);
        if(error){
          script.remove();
          sdkPromise=null;
          reject(error);
        }else if(window.paypal && typeof window.paypal.Buttons==="function"){
          resolve();
        }else{
          script.remove();
          sdkPromise=null;
          reject(new Error("PayPal checkout could not be loaded. Please retry."));
        }
      }
      script.dataset.rhRenterPaypal="1";
      script.dataset.rhComponents="buttons-funding-eligibility";
      var params="client-id="+encodeURIComponent(config.client_id)+"&components=buttons,funding-eligibility&currency=USD&intent=capture&locale=en_US";
      // Live checkout must not send the Sandbox-only buyer-country parameter.
      script.src="https://www.paypal.com/sdk/js?"+params;
      script.async=true;
      script.onload=function(){ finish(); };
      script.onerror=function(){ finish(new Error("PayPal's secure card checkout could not be reached. Check your connection and try again.")); };
      document.head.appendChild(script);
      timeoutId=setTimeout(function(){
        finish(new Error("PayPal is taking too long to respond. Check your connection and try again."));
      },20000);
    });
    return sdkPromise;
  }
  async function createOrder(){
    paymentAttemptId=crypto.randomUUID();
    paymentFailureReported=false;
    note("Preparing your secure card payment...");
    try{
      var result=await passCall({action:"create",attempt_id:paymentAttemptId});
      if(!result || !result.id) throw new Error("Could not create the PayPal order.");
      activeOrderID=result.id;
      note("");
      return result.id;
    }catch(error){
      clearWatchdog(); paymentBusy=false; errorShown=true; setPayState(cardFields ? "ready" : "off");
      note(error.message || "Could not start the payment. Please try again.","err");
      await reportPaymentFailure("create",error.message);
      throw error;
    }
  }
  async function capture(data, actions){
    var orderID=data && data.orderID;
    if(orderID) activeOrderID=orderID;
    try{
      if(!orderID) throw new Error("PayPal did not return a payment order ID.");
      clearWatchdog(); setPayState("loading");
      note("Verifying your payment and activating Renter Premium...");
      var result=await passCall({action:"capture",orderID:orderID,attempt_id:paymentAttemptId});
      if(result && result.restart===true){
        clearWatchdog(); paymentBusy=false; errorShown=true; setPayState("ready");
        note(result.error||"PayPal could not approve this card. Please choose another payment method.","err");
        if(result.alerted===true) paymentFailureReported=true;
        else await reportPaymentFailure("capture",result.error||"PayPal declined the selected card.",orderID);
        if(actions && typeof actions.restart==="function") return actions.restart();
        return null;
      }
      if(result && result.pending===true){
        clearWatchdog(); paymentBusy=false; errorShown=true; setPayState("off");
        note(result.error||"PayPal is still processing this payment. Do not submit another payment. Contact support if this continues.","err");
        await reportPaymentFailure("capture",result.error||"Payment pending confirmation.",orderID);
        return null;
      }
      if(result && result.requires_action===true) throw new Error(result.error||"Your bank requires an additional security check. Complete the PayPal verification, then try again.");
      if(!result || result.ok!==true) throw new Error(result && result.error ? result.error : "Payment verification is still pending. Please contact support.");
      var expiry=result.expires_at ? " until " + passDate(result.expires_at) : "";
      paid = true; paymentBusy = false; paymentAttemptId=null; activeOrderID=null;
      setPayState("paid");
      note("Payment successful! Your Renter Premium is active" + expiry + ".","ok");
      if(window.renterHerePaymentToast){
        await window.renterHerePaymentToast("Payment successful","Your Renter Premium is active" + expiry + ".");
      }
      closeModal();
      if(onDone) onDone();
      return result;
    }catch(error){
      clearWatchdog(); paymentBusy=false; errorShown=true;
      setPayState(cardFields ? "ready" : "off");
      note(error.message || "Your payment could not be confirmed. Please try again.","err");
      await reportPaymentFailure("capture",error.message,orderID);
      throw error;
    }
  }
  async function initialise(){
    if(paymentUiReady || paymentLoading) return;
    paymentLoading=true;
    var checkoutLoader=modal && modal.querySelector("#renterPassCheckoutLoading");
    if(checkoutLoader) checkoutLoader.classList.remove("hide");
    note("Loading secure and safe checkout...");
    try{
      if(!PASS.clientId || PASS.environment!=="live") {
        throw new Error("Live PayPal checkout is not ready for this account yet. Please contact support@renterhere.com.");
      }
      await loadSdk({client_id:PASS.clientId,environment:"live"});

      cardFields=null;
      /* Let PayPal select all funding methods eligible for this renter.
         Forcing CARD alone can fail for India-based merchants/buyers. */
      var checkoutCallbacks={
        style:{layout:"vertical",shape:"rect",height:48,label:"pay",color:"black"},
        createOrder:createOrder,
        onApprove:capture,
        onCancel:async function(data){
          var cancelledOrderID=(data&&data.orderID)||activeOrderID;
          paymentBusy=false; note("Payment canceled. You can try again.");
          // A PayPal guest-card iframe may fail to add a card without firing onError.
          // Record the checkout exit as an incomplete attempt, not as a confirmed card decline.
          await reportPaymentFailure(
            "paypal-checkout",
            "Buyer closed the PayPal checkout before a completed payment was confirmed. Check the final PayPal order status before any retry.",
            cancelledOrderID
          );
          activeOrderID=null;
        },
        onError:async function(error){
          console.error("Renter Premium PayPal checkout error:",error);
          paymentBusy=false;
          if(!errorShown) note("PayPal could not complete this payment. Please check your PayPal account or choose another available payment method.","err");
          await reportPaymentFailure("paypal-checkout",error&&error.message?error.message:"PayPal reported a checkout error.",activeOrderID);
          activeOrderID=null;
          errorShown=false;
        }
      };
      var cardAvailable=false, walletAvailable=false, renderErrors=[];
      var cardButtons=window.paypal.Buttons(Object.assign({},checkoutCallbacks,{
        fundingSource:window.paypal.FUNDING.CARD,
        style:{layout:"vertical",shape:"rect",height:48,label:"pay",color:"black"}
      }));
      if(cardButtons && cardButtons.isEligible()){
        try{
          await cardButtons.render("#renterPassCardFundingButton");
          cardAvailable=true;
        }catch(cardRenderError){
          renderErrors.push("Card: "+String(cardRenderError&&cardRenderError.message||cardRenderError));
          console.warn("Renter Premium standalone card button could not render:",cardRenderError);
        }
      }
      var walletButtons=window.paypal.Buttons(Object.assign({},checkoutCallbacks,{
        fundingSource:window.paypal.FUNDING.PAYPAL,
        style:{layout:"vertical",shape:"rect",height:48,label:"pay",color:"gold"}
      }));
      if(walletButtons && walletButtons.isEligible()){
        try{
          await walletButtons.render("#renterPassWalletFundingButton");
          walletAvailable=true;
        }catch(walletRenderError){
          renderErrors.push("PayPal Wallet: "+String(walletRenderError&&walletRenderError.message||walletRenderError));
          console.warn("Renter Premium PayPal Wallet button could not render:",walletRenderError);
        }
      }
      if(!cardAvailable && !walletAvailable){
        await reportPaymentFailure("eligibility","Neither standalone PayPal Card nor PayPal Wallet is eligible or renderable. "+renderErrors.join(" | "));
        paymentAttemptId=null;
        throw new Error("PayPal does not currently offer card or wallet checkout for this buyer and merchant. Please contact support@renterhere.com.");
      }
      modal.querySelector("#renterPassStandardCardFields").classList.remove("hide");
      modal.querySelector("#renterPassAdvancedCardFields").classList.add("hide");
      modal._payButton.classList.add("hide");
      paymentUiReady=true;
      var availabilityMessage=cardAvailable && walletAvailable
        ? "Choose Debit/Credit Card for direct card checkout, or PayPal to pay with your wallet."
        : (cardAvailable ? "Direct Debit/Credit Card checkout is available for this buyer." : "Card checkout is not eligible here. You can still pay with your PayPal account.");
      note(availabilityMessage + (renderErrors.length ? " Some payment methods could not be displayed." : ""));
    }catch(error){
      console.error("Renter Premium card checkout initialization:",error);
      note(error.message || "Could not load secure card checkout. Please try again.","err");
      await reportPaymentFailure("sdk-load",error.message);
      paymentAttemptId=null;
    }finally{
      if(checkoutLoader) checkoutLoader.classList.add("hide");
      paymentLoading=false;
    }
  }
  continueButton.onclick=function(){
    createModal();
    modal.dataset.previousOverflow=document.body.style.overflow || "";
    modal.classList.remove("hide");
    document.body.style.overflow="hidden";
    if(!paymentUiReady) initialise();
    modal.querySelector(".rh-checkout-close").focus();
  };
  async function submitCardPayment(){
    var payButton=modal && modal._payButton;
    if(!payButton || !paymentUiReady || paymentBusy || paid) return;
    if(!cardFields){ note("The secure card form is not ready yet. Please refresh and try again.","err"); return; }
    var billingAddress=null;
    try{ billingAddress=modal._billingAddressReader ? modal._billingAddressReader() : null; }
    catch(error){ note(error.message || "Please check the billing address or leave it empty.","err"); return; }
    paymentBusy=true; errorShown=false;
    setPayState("loading");
    note("Submitting your card payment securely...");
    startWatchdog();
    try{
      await cardFields.submit(billingAddress?{billingAddress:billingAddress}:{});
    }catch(error){
      console.error("Renter Premium card submission:",error);
      clearWatchdog(); paymentBusy=false; setPayState("ready");
      note("Please check your card details and try again.","err");
      await reportPaymentFailure("card-checkout",error&&error.message?error.message:"Card form submission failed.",activeOrderID);
    }
  }
}
