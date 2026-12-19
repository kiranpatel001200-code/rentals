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
    if((beds && beds.value) || (type && type.value) || (sort && sort.value!=="near")) params.set("filters","1");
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
    street.setAttribute("aria-expanded","false");
    var wrap=make("div","rn-location-wrap");
    street.parentNode.insertBefore(wrap,street);
    wrap.appendChild(street);
    var box=make("div","rn-location-suggestions");
    box.hidden=true;
    box.setAttribute("role","listbox");
    wrap.appendChild(box);

    var addressTimer=null, addressController=null, lastAddressRequest=0, activeAddress=-1;
    var addressCache=Object.create(null);
    var knownCities=[];
    if(window.PLACES && Array.isArray(PLACES.states)){
      PLACES.states.forEach(function(s){
        (s.c || []).forEach(function(name){
          knownCities.push({name:name,state:s.a,stateName:s.n});
        });
      });
      knownCities.sort(function(a,b){return b.name.length-a.name.length;});
    }

    function closeAddress(){
      box.hidden=true;
      street.setAttribute("aria-expanded","false");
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
    function parseFullAddress(raw){
      var text=String(raw || "").replace(/\bUSA\b/ig,"").replace(/\bUnited States(?: of America)?\b/ig,"").replace(/\s+/g," ").trim().replace(/[,\s]+$/,"");
      if(!text || !knownCities.length) return null;
      var zipMatch=text.match(/\b(\d{5}(?:-\d{4})?)\b/), postal=zipMatch ? zipMatch[1] : "";
      if(zipMatch) text=text.replace(zipMatch[0]," ").replace(/\s+/g," ").trim().replace(/[,\s]+$/,"");

      var stateMatch=null;
      for(var i=0;i<PLACES.states.length;i++){
        var s=PLACES.states[i];
        var choices=[s.a,s.n].sort(function(a,b){return b.length-a.length;});
        for(var j=0;j<choices.length;j++){
          var candidate=choices[j], lower=text.toLowerCase(), tail=candidate.toLowerCase();
          if(lower===tail || lower.endsWith(", "+tail) || lower.endsWith(" "+tail)){
            stateMatch=s;
            text=text.slice(0,text.length-candidate.length).trim().replace(/[,\s]+$/,"");
            break;
          }
        }
        if(stateMatch) break;
      }

      var lowerText=text.toLowerCase(), cityMatch=null, streetPart="";
      for(var k=0;k<knownCities.length;k++){
        var entry=knownCities[k], cityLower=entry.name.toLowerCase();
        if(stateMatch && entry.state!==stateMatch.a) continue;
        if(!lowerText.endsWith(cityLower)) continue;
        var prefix=text.slice(0,text.length-entry.name.length);
        var cleaned=prefix.trim().replace(/[,\s]+$/,"");
        if(!/^\d+\s+\S/.test(cleaned)) continue;
        var joined=cleaned.toLowerCase();
        var roadEnd=/(?:\bln|\blane|\bst|\bstreet|\bave|\bavenue|\brd|\broad|\bdr|\bdrive|\bblvd|\bboulevard|\bway|\bct|\bcourt|\bpl|\bplace|\bpkwy|\bparkway|\bhwy|\bhighway|\bter|\bterrace|\bcir|\bcircle|\btrl|\btrail)\.?$/i.test(joined);
        var separated=prefix.length===cleaned.length || /[,\s]$/.test(prefix);
        if(!separated && !roadEnd) continue;
        cityMatch=entry;
        streetPart=cleaned;
        break;
      }
      if(!cityMatch) return null;
      var hn=streetPart.match(/^(\d+[A-Za-z]?)\s+(.+)$/);
      if(!hn) return null;
      return {
        housenumber:hn[1],
        street:hn[2].trim(),
        city:cityMatch.name,
        state:stateMatch || PLACES.states.filter(function(x){return x.a===cityMatch.state;})[0] || null,
        postcode:postal
      };
    }
    function addressLabel(p, parsed){
      var hn=String(p.housenumber || (parsed && parsed.housenumber) || "").trim();
      var road=String(p.street || (parsed && parsed.street) || "").trim();
      var bits=[];
      if(hn && road) bits.push(hn+" "+road);
      else if(road) bits.push(road);
      var cityName=p.city || p.locality || p.municipality || (parsed && parsed.city) || "";
      if(cityName) bits.push(cityName);
      var st=String(p.statecode || p.state || (parsed && parsed.state && parsed.state.a) || "").trim();
      if(st) bits.push(st);
      var postal=String(p.postcode || (parsed && parsed.postcode) || "").trim();
      if(postal && bits.indexOf(postal)<0) bits.push(postal);
      bits.push("USA");
      return bits.join(", ");
    }
    function chooseAddress(item){
      var p=item.props || {}, parsed=item.parsed || null;
      var streetNumber=String(p.housenumber || (parsed && parsed.housenumber) || "").trim();
      var streetName=String(p.street || (parsed && parsed.street) || "").trim();
      if(streetName) street.value=[streetNumber,streetName].filter(Boolean).join(" ");
      var cityText=p.city || p.locality || p.municipality || (parsed && parsed.city) || "";
      if(cityText) city.value=cityText;
      var stateCode=stateAbbreviation(p) || (parsed && parsed.state ? parsed.state.a : "");
      if(stateCode) state.value=stateCode;
      var postal=String(p.postcode || (parsed && parsed.postcode) || "").trim();
      if(/^\d{5}(?:-\d{4})?$/.test(postal)) zip.value=postal;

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
      if(items.length){
        box.hidden=false;
        street.setAttribute("aria-expanded","true");
      }
    }
    function makePhotonItems(data, parsed){
      var seen=Object.create(null), items=[];
      (data.features || []).forEach(function(f){
        var p=f.properties || {}, c=f.geometry && f.geometry.coordinates;
        if(!c || !isFinite(c[0]) || !isFinite(c[1]) || c[1]<17 || c[1]>72 || c[0]<-180 || c[0]>-60) return;
        if((p.countrycode || "").toLowerCase()!=="us" || !p.street) return;
        var resultParsed=parsed;
        var label=addressLabel(p,resultParsed);
        var key=label.toLowerCase();
        if(seen[key]) return;
        seen[key]=true;
        var sub=[p.type,p.county,p.country || "United States"].filter(Boolean).join(" · ");
        items.push({label:label,sub:sub,props:p,parsed:resultParsed});
      });
      return items;
    }
    async function photonFetch(url, signal){
      var res=await fetch(url,{signal:signal,headers:{"Accept":"application/json"}});
      if(!res.ok) throw new Error("Address suggestions unavailable");
      return res.json();
    }
    async function searchAddress(q){
      if(addressController) addressController.abort();
      addressController=new AbortController();
      var signal=addressController.signal;
      var wait=Math.max(0,1000-(Date.now()-lastAddressRequest));
      if(wait) await new Promise(function(resolve){setTimeout(resolve,wait);});
      if(street.value.trim()!==q || q.length<3 || signal.aborted) return;
      lastAddressRequest=Date.now();
      if(addressCache[q]){
        renderAddresses(addressCache[q]);
        return;
      }
      try{
        var parsed=parseFullAddress(q), items=[];
        /* A full address gets a structured Photon request first, not just a loose text search. */
        if(parsed){
          var sp=new URLSearchParams();
          sp.set("countrycode","us");
          sp.set("housenumber",parsed.housenumber);
          sp.set("street",parsed.street);
          sp.set("city",parsed.city);
          if(parsed.state) sp.set("state",parsed.state.n);
          if(parsed.postcode) sp.set("postcode",parsed.postcode);
          sp.set("limit","7");
          sp.set("lang","en");
          try{
            var structured=await photonFetch("https://photon.komoot.io/structured?"+sp.toString(),signal);
            items=makePhotonItems(structured,parsed);
          }catch(e){
            if(e.name==="AbortError") throw e;
          }
        }

        /* Free-text fallback also gets a normalized, comma-separated full address. */
        if(!items.length){
          var query=parsed
            ? [parsed.housenumber+" "+parsed.street,parsed.city,parsed.state ? parsed.state.a : "",parsed.postcode,"USA"].filter(Boolean).join(", ")
            : q;
          var params=new URLSearchParams({q:query,lat:"37.0902",lon:"-95.7129",limit:"7",lang:"en"});
          var fallback=await photonFetch("https://photon.komoot.io/api/?"+params.toString(),signal);
          items=makePhotonItems(fallback,parsed);
        }
        if(street.value.trim()!==q || signal.aborted) return;

        /* If the map database has no house-number record, still offer the parsed
           full address as a clearly labelled user-entered choice. */
        if(!items.length && parsed && parsed.housenumber && parsed.street && parsed.city && parsed.state){
          var manualProps={
            housenumber:parsed.housenumber,
            street:parsed.street,
            city:parsed.city,
            state:parsed.state.n,
            statecode:parsed.state.a,
            postcode:parsed.postcode,
            country:"United States",
            countrycode:"us"
          };
          items.push({
            label:addressLabel(manualProps,parsed),
            sub:"Use this address · please check the street number and ZIP code",
            props:manualProps,
            parsed:parsed,
            manual:true
          });
        }
        addressCache[q]=items;
        renderAddresses(items);
        if(!items.length){
          box.appendChild(make("div","rn-location-empty","No matching US address found. You can still enter the address manually."));
          box.hidden=false;
          street.setAttribute("aria-expanded","true");
        }
      }catch(e){
        if(e.name!=="AbortError"){
          if(street.value.trim()===q){
            closeAddress();
            box.appendChild(make("div","rn-location-empty","Address suggestions are temporarily unavailable. You can still enter the address manually."));
            box.hidden=false;
            street.setAttribute("aria-expanded","true");
          }
        }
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
      addressTimer=setTimeout(function(){searchAddress(q);},450);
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