/* RenterHere low-cost US location autocomplete.
   Uses the public Photon/OSM demo service conservatively: one request/second per visitor,
   only after 3 characters, with in-session caching. Best-effort service; manual search remains available. */
(function(){
  "use strict";
  var forms = document.querySelectorAll("form.search, #f");
  var hasListingAddress = !!document.getElementById("street");
  if(!forms.length && !hasListingAddress) return;
  var cache = Object.create(null), timer = null, controller = null, active = -1;
  function make(tag, cls, txt){ var n=document.createElement(tag); if(cls)n.className=cls; if(txt!==undefined)n.textContent=txt; return n; }
  function stateName(p){ return p.statecode || p.state || ""; }
  function buildLabel(p){
    var bits=[];
    if(p.housenumber && p.street) bits.push(p.housenumber+" "+p.street);
    else if(p.street) bits.push(p.street);
    if(p.city) bits.push(p.city);
    else if(p.name && !p.street) bits.push(p.name);
    var st=stateName(p); if(st) bits.push(st);
    if(p.postcode && bits.indexOf(p.postcode)<0) bits.push(p.postcode);
    return bits.join(", ") || p.name || p.label || "";
  }
  function queryValue(p){
    if(p.housenumber || p.street) return buildLabel(p);
    if(p.postcode) return p.postcode;
    var city=p.city || p.name || "";
    var st=stateName(p);
    return city && st ? city+", "+st : buildLabel(p);
  }
  function close(box){ box.hidden=true; box.replaceChildren(); box._items=[]; active=-1; }
  function navigate(form, input, place){
    var params=new URLSearchParams();
    params.set("q", queryValue(place));
    params.set("near", place.lat.toFixed(6)+","+place.lng.toFixed(6));
    params.set("geo","1");
    if(stateName(place.props)) params.set("state",stateName(place.props));
    var beds=form.querySelector('[name="bedrooms"],#beds');
    var type=form.querySelector('[name="type"],#ptype');
    if(beds && beds.value) params.set("bedrooms",beds.value);
    if(type && type.value) params.set("type",type.value);
    var sort=form.querySelector("#sort"); if(sort && sort.value!=="near") params.set("sort",sort.value);
    location.href="listings.html?"+params.toString();
  }
  function setup(form){
    var input=form.querySelector('input[name="city"],#city');
    if(!input) return;
    input.setAttribute("autocomplete","off");
    input.setAttribute("aria-autocomplete","list");
    var wrap=make("div","rn-location-wrap"); input.parentNode.insertBefore(wrap,input); wrap.appendChild(input);
    var box=make("div","rn-location-suggestions"); box.hidden=true; box.setAttribute("role","listbox"); wrap.appendChild(box);
    var lastRequest=0, selected=null;
    function choose(item){ selected=item; input.value=item.label; close(box); input.dataset.rnSelected="1"; input.dispatchEvent(new Event("change",{bubbles:true})); navigate(form,input,item); }
    function render(items){
      close(box); box._items=items;
      items.forEach(function(item,i){
        var b=make("button","rn-location-option");
        b.type="button"; b.setAttribute("role","option");
        b.appendChild(make("span","rn-location-main",item.label));
        b.appendChild(make("small","rn-location-sub",item.sub));
        b.addEventListener("mousedown",function(e){e.preventDefault();choose(item);});
        box.appendChild(b);
      });
      if(items.length) box.hidden=false;
    }
    async function search(q){
      if(controller) controller.abort();
      controller=new AbortController();
      var now=Date.now(), wait=Math.max(0,1000-(now-lastRequest));
      if(wait) await new Promise(function(resolve){setTimeout(resolve,wait);});
      if(input.value.trim()!==q || q.length<3) return;
      lastRequest=Date.now();
      try{
        var url="https://photon.komoot.io/api/?q="+encodeURIComponent(q)+"&lat=37.0902&lon=-95.7129&limit=7&lang=en";
        var res=await fetch(url,{signal:controller.signal,headers:{"Accept":"application/json"}});
        if(!res.ok) throw new Error("Location suggestions unavailable");
        var data=await res.json(), seen=Object.create(null), items=[];
        (data.features||[]).forEach(function(f){
          var p=f.properties||{}, c=f.geometry&&f.geometry.coordinates;
          if(!c || !isFinite(c[0]) || !isFinite(c[1]) || c[1]<17 || c[1]>72 || c[0]<-180 || c[0]>-60) return;
          if((p.countrycode||"").toLowerCase()!=="us") return;
          var label=buildLabel(p); if(!label) return;
          var key=label.toLowerCase(); if(seen[key]) return; seen[key]=true;
          var sub=[p.type,p.county,p.country].filter(Boolean).join(" · ");
          items.push({label:label,sub:sub,lat:Number(c[1]),lng:Number(c[0]),props:p});
        });
        render(items);
        if(!items.length){ box.appendChild(make("div","rn-location-empty","No matching US locations. You can still search manually.")); box.hidden=false; }
      }catch(e){ if(e.name!=="AbortError"){ close(box); } }
    }
    input.addEventListener("input",function(){
      selected=null; input.dataset.rnSelected="";
      var q=input.value.trim(); if(q.length<3){ if(controller)controller.abort(); close(box); return; }
      if(timer)clearTimeout(timer); timer=setTimeout(function(){search(q);},350);
    });
    input.addEventListener("keydown",function(e){
      var items=box._items||[];
      if(e.key==="ArrowDown" && !box.hidden){e.preventDefault();active=Math.min(active+1,items.length-1);Array.from(box.children).forEach(function(n,i){n.classList.toggle("active",i===active);});}
      else if(e.key==="ArrowUp" && !box.hidden){e.preventDefault();active=Math.max(active-1,0);Array.from(box.children).forEach(function(n,i){n.classList.toggle("active",i===active);});}
      else if(e.key==="Enter" && !box.hidden && items.length){e.preventDefault();choose(items[Math.max(0,active)]);}
      else if(e.key==="Escape") close(box);
    });
    document.addEventListener("click",function(e){if(!wrap.contains(e.target))close(box);});
    if(form.id==="f"){
      form.addEventListener("submit",function(e){
        var item=selected;
        if(item){e.preventDefault();navigate(form,input,item);}
      },true);
    }
  }
  function setupListingAddress(){
    var street=document.getElementById("street");
    var city=document.getElementById("city");
    var state=document.getElementById("state");
    var zip=document.getElementById("zip");
    if(!street || !city || !state || !zip) return;

    street.setAttribute("autocomplete","off");
    street.setAttribute("aria-autocomplete","list");
    var wrap=make("div","rn-location-wrap");
    street.parentNode.insertBefore(wrap,street);
    wrap.appendChild(street);
    var box=make("div","rn-location-suggestions");
    box.hidden=true;
    box.setAttribute("role","listbox");
    wrap.appendChild(box);

    var addressTimer=null, addressController=null, lastAddressRequest=0, activeAddress=-1;
    var addressCache=Object.create(null);
    function closeAddress(){
      box.hidden=true;
      box.replaceChildren();
      box._items=[];
      activeAddress=-1;
    }
    function stateAbbreviation(p){
      var code=String(p.statecode || "").trim().toUpperCase();
      if(/^[A-Z]{2}$/.test(code)) return code;
      var name=String(p.state || "").trim().toLowerCase();
      if(window.PLACES && Array.isArray(PLACES.states)){
        for(var i=0;i<PLACES.states.length;i++){
          if(String(PLACES.states[i].n).toLowerCase()===name) return PLACES.states[i].a;
        }
      }
      return "";
    }
    function chooseAddress(item){
      var p=item.props || {};
      var streetText=[p.housenumber,p.street].filter(Boolean).join(" ").trim();
      if(streetText) street.value=streetText;
      var cityText=p.city || p.locality || p.municipality || "";
      if(cityText) city.value=cityText;
      var stateCode=stateAbbreviation(p);
      if(stateCode) state.value=stateCode;
      var postal=String(p.postcode || "").trim();
      if(/^\\d{5}(?:-\\d{4})?$/.test(postal)) zip.value=postal;

      /* Keep the existing city/state/neighborhood datalists in sync with the selection. */
      city.dispatchEvent(new Event("input",{bubbles:true}));
      state.dispatchEvent(new Event("change",{bubbles:true}));
      street.dispatchEvent(new Event("change",{bubbles:true}));
      closeAddress();
    }
    function renderAddresses(items){
      closeAddress();
      box._items=items;
      items.forEach(function(item,i){
        var b=make("button","rn-location-option");
        b.type="button";
        b.setAttribute("role","option");
        b.setAttribute("aria-selected","false");
        b.appendChild(make("span","rn-location-main",item.label));
        b.appendChild(make("small","rn-location-sub",item.sub));
        b.addEventListener("mousedown",function(e){e.preventDefault();chooseAddress(item);});
        box.appendChild(b);
      });
      if(items.length) box.hidden=false;
    }
    async function searchAddress(q){
      if(addressController) addressController.abort();
      addressController=new AbortController();
      var wait=Math.max(0,1000-(Date.now()-lastAddressRequest));
      if(wait) await new Promise(function(resolve){setTimeout(resolve,wait);});
      if(street.value.trim()!==q || q.length<3) return;
      lastAddressRequest=Date.now();
      if(addressCache[q]){
        renderAddresses(addressCache[q]);
        return;
      }
      try{
        var url="https://photon.komoot.io/api/?q="+encodeURIComponent(q)+"&lat=37.0902&lon=-95.7129&limit=7&lang=en";
        var res=await fetch(url,{signal:addressController.signal,headers:{"Accept":"application/json"}});
        if(!res.ok) throw new Error("Address suggestions unavailable");
        var data=await res.json(), seen=Object.create(null), items=[];
        (data.features||[]).forEach(function(f){
          var p=f.properties||{}, c=f.geometry&&f.geometry.coordinates;
          if(!c || !isFinite(c[0]) || !isFinite(c[1]) || c[1]<17 || c[1]>72 || c[0]<-180 || c[0]>-60) return;
          if((p.countrycode||"").toLowerCase()!=="us" || !p.street) return;
          var label=buildLabel(p);
          if(!label) return;
          var key=label.toLowerCase();
          if(seen[key]) return;
          seen[key]=true;
          var sub=[p.type,p.county,p.country].filter(Boolean).join(" · ");
          items.push({label:label,sub:sub,props:p});
        });
        addressCache[q]=items;
        renderAddresses(items);
        if(!items.length){
          box.appendChild(make("div","rn-location-empty","No matching US addresses. You can still enter the address manually."));
          box.hidden=false;
        }
      }catch(e){
        if(e.name!=="AbortError") closeAddress();
      }
    }
    street.addEventListener("input",function(){
      var q=street.value.trim();
      if(addressController) addressController.abort();
      if(q.length<3){
        if(addressTimer) clearTimeout(addressTimer);
        closeAddress();
        return;
      }
      if(addressTimer) clearTimeout(addressTimer);
      addressTimer=setTimeout(function(){searchAddress(q);},350);
    });
    street.addEventListener("keydown",function(e){
      var items=box._items||[];
      if(e.key==="ArrowDown" && !box.hidden && items.length){
        e.preventDefault();
        activeAddress=Math.min(activeAddress+1,items.length-1);
        Array.from(box.children).forEach(function(n,i){n.classList.toggle("active",i===activeAddress);});
      }else if(e.key==="ArrowUp" && !box.hidden && items.length){
        e.preventDefault();
        activeAddress=Math.max(activeAddress-1,0);
        Array.from(box.children).forEach(function(n,i){n.classList.toggle("active",i===activeAddress);});
      }else if(e.key==="Enter" && !box.hidden && items.length){
        e.preventDefault();
        chooseAddress(items[Math.max(0,activeAddress)]);
      }else if(e.key==="Escape"){
        closeAddress();
      }
    });
    document.addEventListener("click",function(e){if(!wrap.contains(e.target)) closeAddress();});
  }

  Array.prototype.forEach.call(forms,setup);
  if(hasListingAddress) setupListingAddress();
})();