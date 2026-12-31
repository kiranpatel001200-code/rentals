/* City landing-page listings: reads only public, approved, non-deleted listings.
   Re-fetches periodically so newly approved listings appear without publishing page edits. */
(function(){
  "use strict";
  var cfg=window.RH_CITY_RENTAL_PAGE;
  if(!cfg) return;
  var SUPABASE_URL="https://abppfpgazlngdhrejrog.supabase.co";
  var SUPABASE_KEY="sb_publishable_aDiJt8SXRag8hD73rhiFuQ_ezmlGWo5";
  var status=document.getElementById("rhStatus");
  var summary=document.getElementById("rhSummary");
  var host=document.getElementById("rhListings");
  var loading=false;

  function el(tag,cls,text){
    var node=document.createElement(tag);
    if(cls) node.className=cls;
    if(text!==undefined) node.textContent=text;
    return node;
  }
  function hideLoader(){
    var loader=document.getElementById("rhPageLoader");
    if(loader) loader.hidden=true;
  }
  function formatRent(value){
    var amount=Number(value);
    return Number.isFinite(amount) ? "$"+amount.toLocaleString("en-US")+"/mo" : "Contact for rent";
  }
  function primaryImage(listing){
    var images=Array.isArray(listing.listing_images) ? listing.listing_images.slice() : [];
    images.sort(function(a,b){
      return Number(!!b.is_primary)-Number(!!a.is_primary) ||
        Number(a.display_order||0)-Number(b.display_order||0);
    });
    return images.find(function(image){
      return image && typeof image.url==="string" && /^https:\/\//i.test(image.url);
    });
  }
  function makeCard(listing){
    var link=el("a","rh-listing-card");
    link.href="/listing?id="+encodeURIComponent(listing.id);
    link.setAttribute("aria-label","View "+cfg.singular+" listing in "+cfg.place);
    var image=el("img","rh-listing-photo");
    image.loading="lazy";
    image.decoding="async";
    image.width=520;
    image.height=360;
    var photo=primaryImage(listing);
    image.src=photo ? photo.url : "/renterhere-social-preview.png";
    image.alt=photo ? (listing.title||cfg.label)+" photo" : "RenterHere rental listing";
    link.appendChild(image);

    var body=el("div","rh-listing-body");
    body.appendChild(el("p","rh-rent",formatRent(listing.monthly_rent)));
    body.appendChild(el("h3","rh-listing-title",listing.title||cfg.label+" in "+cfg.place));

    var facts=[];
    if(Number(listing.bedrooms)===0) facts.push("Studio");
    else if(listing.bedrooms!==null && listing.bedrooms!==undefined) facts.push(Number(listing.bedrooms)+" bed");
    if(listing.bathrooms!==null && listing.bathrooms!==undefined) facts.push(Number(listing.bathrooms)+" bath");
    facts.push(cfg.singular==="room" ? "Private room" : "House");
    body.appendChild(el("p","rh-listing-meta",facts.join(" · ")));

    var place=[listing.neighborhood,listing.city,listing.state].filter(Boolean).join(", ");
    if(place) body.appendChild(el("p","rh-listing-meta",place));
    body.appendChild(el("p","rh-listing-foot","View photos and rental details →"));
    link.appendChild(body);
    return link;
  }

  async function loadListings(){
    if(loading) return;
    loading=true;
    try{
      if(!window.supabase || !window.supabase.createClient){
        status.textContent="Listings are temporarily unavailable. Please refresh the page.";
        summary.textContent="Could not connect to the listings service.";
        return;
      }
      var client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
      var result=await client.from("listings")
        .select("id,title,monthly_rent,bedrooms,bathrooms,city,state,neighborhood,created_at,listing_images(url,is_primary,display_order)")
        .ilike("city",cfg.city)
        .ilike("state",cfg.state)
        .eq("property_type",cfg.propertyType)
        .eq("status","approved")
        .is("deleted_at",null)
        .order("created_at",{ascending:false})
        .limit(36);
      if(result.error) throw result.error;

      var listings=result.data||[];
      host.replaceChildren();
      if(!listings.length){
        summary.textContent="No public "+cfg.plural+" are showing in "+cfg.place+" right now.";
        status.textContent="There are no active "+cfg.plural+" to display here at the moment. When a landlord publishes and the listing is approved in "+cfg.place+", it will appear here automatically.";
        var emptyLink=el("a","rh-outline","Browse all rentals in "+cfg.city);
        emptyLink.href="/listings?q="+encodeURIComponent(cfg.place);
        host.appendChild(emptyLink);
        if(cfg.singular==="room"){
          var ownerLink=el("a","rh-outline","Have a room in "+cfg.city+"? List it free");
          ownerLink.href="/create-listing";
          host.appendChild(ownerLink);
        }
        return;
      }

      summary.textContent=listings.length+" public "+(listings.length===1?cfg.singular:cfg.plural)+" listing"+(listings.length===1?"":"s")+" currently available in "+cfg.place+".";
      status.textContent="Compare photos, advertised rent and details. Open any listing to view the full information.";
      listings.forEach(function(listing){host.appendChild(makeCard(listing));});
      if(listings.length===36){
        var allLink=el("a","rh-outline","Browse all "+cfg.city+" rentals");
        allLink.href="/listings?q="+encodeURIComponent(cfg.place);
        host.appendChild(allLink);
      }
    }catch(error){
      console.error("RenterHere city listings:",error);
      summary.textContent="Current listing information is temporarily unavailable.";
      status.textContent="Please refresh or browse all rentals in "+cfg.city+".";
      var fallback=el("a","rh-outline","Browse all rentals in "+cfg.city);
      fallback.href="/listings?q="+encodeURIComponent(cfg.place);
      host.replaceChildren(fallback);
    }finally{
      loading=false;
      hideLoader();
    }
  }

  loadListings();
  window.setInterval(loadListings,60000);
})();