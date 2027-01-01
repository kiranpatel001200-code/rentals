/**
 * RenterHere dynamic social preview Worker.
 *
 * Cloudflare route:
 *   renterhere.com/*
 *
 * Required Worker variables:
 *   SUPABASE_URL
 *   SUPABASE_PUBLISHABLE_KEY
 */
const SOURCE_HTML =
  "https://raw.githubusercontent.com/kiranpatel001200-code/rentals/main/listing.html";
const FALLBACK_IMAGE =
  "https://renterhere.com/renterhere-social-preview.png";
const SITE_URL = "https://renterhere.com";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function cleanText(value, maxLength) {
  return String(value == null ? "" : value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength || 180);
}

function setMeta(html, attribute, key, value) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  const marker = attribute.toLowerCase() + '="' + key.toLowerCase() + '"';
  const existing = tags.find(tag => tag.toLowerCase().includes(marker));
  const newTag = '<meta ' + attribute + '="' + escapeHtml(key) +
    '" content="' + escapeHtml(value) + '">';
  if (existing) return html.replace(existing, newTag);
  return html.replace("</head>", newTag + "\n</head>");
}

function removeMeta(html, attribute, key) {
  const marker = attribute.toLowerCase() + '="' + key.toLowerCase() + '"';
  return html.replace(/<meta\b[^>]*>/gi, tag =>
    tag.toLowerCase().includes(marker) ? "" : tag
  );
}

function setCanonical(html, url) {
  const links = html.match(/<link\b[^>]*>/gi) || [];
  const existing = links.find(tag => /\brel=["']canonical["']/i.test(tag));
  const newTag = '<link rel="canonical" href="' + escapeHtml(url) + '">';
  if (existing) return html.replace(existing, newTag);
  return html.replace("</head>", newTag + "\n</head>");
}

function describeListing(listing) {
  const homeType = cleanText(listing.property_type, 35).toLowerCase() || "rental";
  const beds = Number(listing.bedrooms);
  const bedroomText = Number.isFinite(beds)
    ? (beds === 0 ? "Studio" : beds + (beds === 1 ? " bedroom" : " bedrooms"))
    : "";
  const place = [cleanText(listing.city, 60), cleanText(listing.state, 30)]
    .filter(Boolean).join(", ");
  const rent = Number(listing.monthly_rent);
  const rentText = Number.isFinite(rent)
    ? "$" + rent.toLocaleString("en-US") + "/month"
    : "monthly rent";
  const title = cleanText(listing.title, 100) ||
    [bedroomText, homeType, "for rent", place].filter(Boolean).join(" ");
  const details = [bedroomText, homeType, "for rent", place, rentText]
    .filter(Boolean).join(" · ");
  const extra = cleanText(listing.description, 115);
  const description = (details + (extra ? " — " + extra : "") +
    " | View photos and contact the landlord on RenterHere.")
    .slice(0, 280);
  return { title: title + " | RenterHere", description };
}

async function getApprovedListing(id, env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;

  const endpoint = new URL(
    env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/listings"
  );
  endpoint.searchParams.set(
    "select",
    "id,title,description,property_type,monthly_rent,bedrooms,city,state,status,landlord_id,deleted_at,listing_images(url,is_primary,display_order)"
  );
  endpoint.searchParams.set("id", "eq." + id);
  endpoint.searchParams.set("status", "eq.approved");
  endpoint.searchParams.set("deleted_at", "is.null");

  const response = await fetch(endpoint.toString(), {
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Accept: "application/json"
    },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!response.ok) return null;

  const rows = await response.json();
  if (!Array.isArray(rows) || !rows.length) return null;

  // Match the public detail page: a suspended landlord's listing must not
  // receive a public social preview.
  const listing = rows[0];
  if (listing.landlord_id) {
    const ownerEndpoint = new URL(
      env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/profiles"
    );
    ownerEndpoint.searchParams.set("select", "is_banned");
    ownerEndpoint.searchParams.set("id", "eq." + listing.landlord_id);
    const ownerResponse = await fetch(ownerEndpoint.toString(), {
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        Accept: "application/json"
      },
      cf: { cacheTtl: 60, cacheEverything: true }
    });
    if (ownerResponse.ok) {
      const owners = await ownerResponse.json();
      if (Array.isArray(owners) && owners[0] && owners[0].is_banned === true) {
        return null;
      }
    }
  }
  return listing;
}

function imageForListing(listing) {
  const images = Array.isArray(listing && listing.listing_images)
    ? listing.listing_images.slice()
    : [];
  images.sort((a, b) =>
    Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
    Number(a.display_order || 0) - Number(b.display_order || 0)
  );
  const first = images.find(item =>
    item && typeof item.url === "string" && item.url.startsWith("https://")
  );
  return first ? first.url : FALLBACK_IMAGE;
}


const CITY_PAGE_TEMPLATE_SOURCE =
  "https://raw.githubusercontent.com/kiranpatel001200-code/rentals/main/city-rental-page-template.html?v=20270101local-guides";

// City markets selected from U.S. Census Bureau Vintage 2025 incorporated-place population estimates (July 1, 2025).
// Three earlier city routes are retained as legacy pages; only the ranked top 50 appear in city navigation.
// Local notes are practical renter checklists, not claims about live inventory.
const CITY_RENTAL_MARKETS = [
  { city:"New York",state:"NY",slug:"new-york-ny",areas:["Astoria","Harlem","Washington Heights","Bushwick","Crown Heights","Jackson Heights"],roomNote:"Compare the exact subway or bus route to work and ask how many people share the kitchen and bathroom. Confirm room locks, guest rules, cleaning expectations and how shared bills are divided.",houseNote:"Check whether the home is within the five boroughs or a nearby community. Confirm the exact commute, parking, heating, and who handles snow or outdoor maintenance." },
  { city:"Los Angeles",state:"CA",slug:"los-angeles-ca",areas:["Koreatown","North Hollywood","Mid-City","Highland Park","West Adams","Palms"],roomNote:"Travel times vary by route and time of day. Check the commute at the hours you expect to travel, then ask about parking, cooling, laundry and utility sharing.",houseNote:"Compare parking, cooling, outdoor upkeep and the real drive to work or school. Ask whether landscaping, pest control or routine maintenance is the tenant's responsibility." },
  { city:"Chicago",state:"IL",slug:"chicago-il",areas:["Lakeview","Logan Square","Hyde Park","Pilsen","Rogers Park","Bridgeport"],roomNote:"Ask about heating costs, window condition, laundry and winter entryways. If you use transit, check the actual walk to your station or bus stop and your evening route.",houseNote:"Confirm snow removal, heating-system maintenance and any basement or garden upkeep. Review parking, entry access and winter utility costs before comparing rents." },
  { city:"Dallas",state:"TX",slug:"dallas-tx",areas:["Uptown","Oak Lawn","Lakewood","Oak Cliff","Far North Dallas","Bishop Arts District"],roomNote:"Map the route to your regular destinations and check if you need a car. Confirm parking, air-conditioning and how electricity is split among housemates.",houseNote:"Compare driveway or garage access, air-conditioning, yard responsibilities and utility arrangements. Ask which appliances stay and whether regular maintenance is included." },
  { city:"Houston",state:"TX",slug:"houston-tx",areas:["Montrose","Midtown","The Heights","Spring Branch","Westchase","Museum District"],roomNote:"Check the journey to work and ask how air-conditioning, electricity and shared utilities are handled. Ask about drainage and the household's severe-weather routine.",houseNote:"Ask about air-conditioning service, drainage, roof condition and outdoor maintenance. Read the lease for storm preparation, utilities and garage or driveway rules." },
  { city:"Atlanta",state:"GA",slug:"atlanta-ga",areas:["Midtown","Buckhead","East Atlanta","West End","Old Fourth Ward","Virginia-Highland"],roomNote:"Compare the route from each address to work or campus and check practical transit access. Ask about parking, guest rules and how shared cleaning and bills are divided.",houseNote:"Check daily travel, parking and yard care. Confirm which outdoor structures, appliances or access areas are included and who maintains them." },
  { city:"Washington",state:"DC",slug:"washington-dc",areas:["Capitol Hill","Columbia Heights","Petworth","Brookland","Navy Yard","Cleveland Park"],roomNote:"Compare the walk to Metro or bus service and the route to your workplace. Ask whether utilities, internet and furniture are included or billed separately.",houseNote:"Review parking, transit access, outdoor-space upkeep and the exact property boundaries. Confirm who is named on the lease and which maintenance items are the tenant's responsibility." },
  { city:"Miami",state:"FL",slug:"miami-fl",areas:["Little Havana","Downtown","Edgewater","Kendall","North Miami","Allapattah"],roomNote:"Ask how air-conditioning, electricity and internet are shared, and look for clear information about ventilation and moisture. Confirm the household's severe-weather plan.",houseNote:"Review air-conditioning, roof and window condition, drainage and storm-readiness details. Ask who handles yard care, pest control and repairs." },
  { city:"Philadelphia",state:"PA",slug:"philadelphia-pa",areas:["Center City","Fishtown","University City","South Philadelphia","Roxborough","Manayunk"],roomNote:"Check the SEPTA route and actual walk to the stop you would use. In a shared home, ask about stair access, heating, noise and the number of people using common spaces.",houseNote:"For rowhomes and other whole-home rentals, check stairs, heating, windows, basement condition and any shared-wall details. Confirm parking, trash and maintenance responsibilities." },
  { city:"Phoenix",state:"AZ",slug:"phoenix-az",areas:["Arcadia","Ahwatukee","Midtown","North Mountain","Maryvale","Desert Ridge"],roomNote:"Ask how air-conditioning is controlled, whether electricity is included and how it is divided in hot months. Confirm parking, laundry access and furnishings.",houseNote:"Check the cooling system, shade, insulation and recent servicing. Ask how electricity and water are billed and who maintains landscaping or pool equipment, if present." },
  { city:"Boston",state:"MA",slug:"boston-ma",areas:["Allston","Brighton","Jamaica Plain","Dorchester","Roxbury","East Boston"],roomNote:"Check the walk to transit and your actual travel time to work or school. Ask about lease dates, heating costs, furniture, guest rules and bathroom sharing.",houseNote:"Confirm lease dates, heating and utility costs, parking and who clears snow. Inspect windows, entryways and storage, and ask which appliances and outdoor areas are included." },
  { city:"Riverside",state:"CA",slug:"riverside-ca",areas:["Downtown Riverside","Canyon Crest","La Sierra","Arlington","Orangecrest","University"],roomNote:"Compare the route to work, classes and services, especially if you rely on a car. Ask about cooling, parking, laundry and how utilities are divided.",houseNote:"Review air-conditioning, parking, outdoor maintenance and water use. Ask who looks after landscaping and irrigation, and confirm the commute from the exact address." },
  { city:"San Francisco",state:"CA",slug:"san-francisco-ca",areas:["Mission District","Sunset District","Richmond District","Excelsior","Bayview","Inner Richmond"],roomNote:"Check the walk and elevation between the home and transit, plus your route at commuting hours. Ask about heating, laundry, bike storage and how many residents share common rooms.",houseNote:"Inspect heating, windows, moisture and any outdoor or shared access areas. Confirm parking terms, stairs, storage and who handles building or yard maintenance." },
  { city:"Detroit",state:"MI",slug:"detroit-mi",areas:["Midtown","Corktown","Southwest Detroit","University District","East English Village","New Center"],roomNote:"Check how you will reach work or school and whether the address fits your transport plan. Ask about heating bills, parking, laundry, locks and snow removal.",houseNote:"Review the heating system, windows, roof, basement and driveway. Ask who clears snow, handles seasonal maintenance and pays utilities." },
  { city:"Seattle",state:"WA",slug:"seattle-wa",areas:["Capitol Hill","Ballard","University District","Beacon Hill","West Seattle","Greenwood"],roomNote:"Check your route to work or campus and the walk to transit. Ask about heating, ventilation, laundry, bike storage and how electricity and internet are split.",houseNote:"Look at roof and window condition, heating, drainage and outdoor upkeep. Confirm parking, storage, utility responsibilities and maintenance for shared paths or gardens." },
  { city:"Minneapolis",state:"MN",slug:"minneapolis-mn",areas:["North Loop","Northeast","Uptown","Longfellow","Powderhorn","Linden Hills"],roomNote:"Ask how heating costs are split and how the home handles winter entry, snow and shared storage. Check your route and whether the room has enough year-round storage.",houseNote:"Confirm heating-system servicing, insulation, windows and snow removal. Ask about driveway access, storage, basement areas and seasonal maintenance." },
  { city:"Tampa",state:"FL",slug:"tampa-fl",areas:["Seminole Heights","Tampa Heights","Westshore","New Tampa","Carrollwood","Hyde Park"],roomNote:"Check your route to work and whether parking is available. Clarify air-conditioning, utilities, moisture control and the household's severe-weather plan.",houseNote:"Inspect air-conditioning, roof, drainage and windows. Ask about storm preparation, yard care, pest control and which repairs are landlord-managed." },
  { city:"San Diego",state:"CA",slug:"san-diego-ca",areas:["North Park","Clairemont","Mira Mesa","City Heights","Pacific Beach","Kearny Mesa"],roomNote:"Compare travel time to work, school and places you visit regularly. Ask about parking, laundry, ventilation, furnishings and how shared utility bills are calculated.",houseNote:"Check parking, outdoor-space use, irrigation and heating or cooling. Ask whether landscaping is included, what appliances stay and how maintenance requests work." },
  { city:"Denver",state:"CO",slug:"denver-co",areas:["Capitol Hill","Baker","Five Points","Washington Park","Highland","Park Hill"],roomNote:"Check the route to your destinations and ask about heating, ventilation and winter utility bills. Confirm parking, bike storage, laundry and shared outdoor-area rules.",houseNote:"Inspect heating, windows, roof and outdoor access. Clarify snow removal, yard care, parking and utilities, and ask how maintenance is handled in cold weather." },
  { city:"Orlando",state:"FL",slug:"orlando-fl",areas:["College Park","Lake Nona","Conway","MetroWest","Audubon Park","Winter Park"],roomNote:"Compare the route to work, school and daily services, and ask whether parking is included. Clarify air-conditioning, utility sharing, laundry and guest rules.",houseNote:"Review cooling, roof, drainage and outdoor-space maintenance. Ask who handles lawn care and pest control, confirm parking and appliances, and check the commute." },
  { city:"Charlotte",state:"NC",slug:"charlotte-nc",areas:["NoDa","South End","Plaza Midwood","University City","Ballantyne","Dilworth"],roomNote:"Check the route to work or campus and whether transit or driving fits your schedule. Ask about parking, air-conditioning, furnishings and how shared bills and cleaning are arranged.",houseNote:"Compare commute, parking, yard care and cooling costs. Confirm which appliances stay, whether outdoor areas are shared and who handles seasonal maintenance." },
  { city:"Baltimore",state:"MD",slug:"baltimore-md",areas:["Canton","Federal Hill","Hampden","Charles Village","Mount Vernon","Locust Point"],roomNote:"Check the address and your regular route carefully, then ask about heating, locks, stairs and shared entryways. Confirm how utilities are divided and whether laundry is available to everyone.",houseNote:"Inspect roof, windows, heating, basement and stairs. Confirm parking, shared entry details where relevant, and get a clear written understanding of maintenance and utility responsibilities." },
  { city:"St. Louis",state:"MO",slug:"st-louis-mo",areas:["Central West End","Soulard","Tower Grove South","The Hill","Dogtown","Shaw"],roomNote:"Map your daily route and ask whether parking is available if you drive. Clarify heating, laundry, storage and how electricity, internet and other shared bills are divided.",houseNote:"Check roof, basement, drainage, heating and driveway access. Ask who maintains yard areas, clears snow and arranges repairs, and confirm included appliances." },
  { city:"San Antonio",state:"TX",slug:"san-antonio-tx",areas:["Downtown","Southtown","Stone Oak","Medical Center","Alamo Heights","Leon Valley"],roomNote:"Check travel time to work, classes and services, and ask about parking. Clarify air-conditioning, electricity, laundry and the household's expectations for shared areas.",houseNote:"Review cooling, roof, shade and outdoor maintenance. Ask about irrigation or pool care if included, and confirm utilities, parking and repair responsibilities." },
  { city:"Austin",state:"TX",slug:"austin-tx",areas:["Hyde Park","North Loop","East Austin","South Austin","Mueller","West Campus"],roomNote:"Compare the route to work or campus and ask whether parking is included. Confirm air-conditioning, utility sharing, internet, laundry and any quiet-hour or guest rules.",houseNote:"Check cooling, roof, parking and outdoor upkeep. Ask about water use, landscaping, appliance condition and who handles regular repairs before comparing rent." },
  {"city":"Fort Worth","state":"TX","slug":"fort-worth-tx","areas":["Downtown","Near Southside","Cultural District","TCU-Westcliff","Alliance","Ridglea"],"roomNote":"Check the distance to your workplace or campus and whether the route needs a car. Ask about summer cooling costs, parking, laundry, shared utilities and how many residents use common spaces.","houseNote":"Compare garage or driveway access, air-conditioning, yard care and commute times from the actual address. Confirm which outdoor spaces and appliances are included and who handles routine maintenance."},
  {"city":"Jacksonville","state":"FL","slug":"jacksonville-fl","areas":["Riverside-Avondale","San Marco","Southside","Arlington","Mandarin","Jacksonville Beaches"],"roomNote":"Jacksonville is spread out, so compare the actual drive or transit route to work before choosing a room. Clarify parking, cooling, utility sharing, laundry and the household severe-weather plan.","houseNote":"Check the exact location relative to bridges and your regular commute. Ask about roof condition, drainage, air-conditioning, storm preparation, yard care and responsibility for pest control."},
  {"city":"San Jose","state":"CA","slug":"san-jose-ca","areas":["Downtown","Japantown","Willow Glen","North San Jose","Almaden Valley","Evergreen"],"roomNote":"Compare the commute to major work and campus locations at your usual travel time. Ask whether parking, internet, laundry and utilities are included, and confirm the room and bathroom sharing arrangements.","houseNote":"Review parking, heating and cooling, water use and any outdoor maintenance. Confirm which appliances and storage areas are included and compare the full monthly cost, not only the listed rent."},
  {"city":"Columbus","state":"OH","slug":"columbus-oh","areas":["Short North","German Village","Clintonville","University District","Grandview Heights","Franklinton"],"roomNote":"Check how close the room is to work, campus or transit, and ask about heating costs, laundry and parking. Confirm guest expectations, shared kitchen arrangements and the exact lease dates.","houseNote":"Inspect heating, windows, basement condition and appliances. Ask who handles snow removal, lawn care, parking and maintenance, and confirm whether any basement or outdoor spaces are included."},
  {"city":"Indianapolis","state":"IN","slug":"indianapolis-in","areas":["Downtown","Broad Ripple","Fountain Square","Irvington","Meridian-Kessler","Speedway"],"roomNote":"Compare the address with your work route and transit options. Ask about winter heating, parking, laundry, room locks and how utility bills are divided among residents.","houseNote":"Check heating and cooling, roof, basement and driveway condition. Confirm snow removal, lawn care, parking and repair responsibilities in the written lease."},
  {"city":"Nashville","state":"TN","slug":"nashville-tn","areas":["The Gulch","East Nashville","Germantown","Midtown","Sylvan Park","Donelson"],"roomNote":"Compare commute times to your workplace or campus, including event and peak-traffic periods. Ask about parking, cooling, guest rules, quiet hours and how shared utilities are calculated.","houseNote":"Check the route from the exact address and confirm parking. Review cooling, roof and drainage, outdoor maintenance and any shared driveways or access areas before signing."},
  {"city":"Oklahoma City","state":"OK","slug":"oklahoma-city-ok","areas":["Midtown","Paseo Arts District","Plaza District","Bricktown","Nichols Hills","The Village"],"roomNote":"Check driving distance and transit availability for your daily destinations. Ask about storm shelter access or severe-weather procedures, cooling, parking, laundry and shared-bill arrangements.","houseNote":"Inspect the roof, windows, drainage and cooling system. Ask about storm-safety arrangements, yard care, fencing, parking and who is responsible for seasonal maintenance."},
  {"city":"El Paso","state":"TX","slug":"el-paso-tx","areas":["Downtown","Kern Place","West Side","East Side","Mission Valley","Upper Valley"],"roomNote":"Compare the actual commute across the city and check whether a car is needed. Ask how air-conditioning and water are billed, and confirm parking, laundry and furnished items.","houseNote":"Review air-conditioning, shade, roof and water use. Confirm irrigation and landscaping responsibilities, parking and the full utility arrangement before agreeing to the rent."},
  {"city":"Las Vegas","state":"NV","slug":"las-vegas-nv","areas":["Summerlin","Henderson","Spring Valley","Centennial Hills","Downtown","Silverado Ranch"],"roomNote":"Ask how cooling costs are handled during hot months and whether electricity is included or divided. Confirm parking, laundry, furnishings and the commute to your work location.","houseNote":"Check the cooling system, roof, windows and recent service records. Confirm water charges, pool or yard maintenance if applicable, parking and the full monthly cost."},
  {"city":"Louisville","state":"KY","slug":"louisville-ky","areas":["The Highlands","NuLu","Old Louisville","Clifton","St. Matthews","Germantown"],"roomNote":"Compare the route to work, school and transit. Ask about heating, window condition, laundry, parking, guest rules and how shared utility costs are split.","houseNote":"Review heating and cooling, roof, basement and drainage. Ask who handles lawn care, snow removal, parking and maintenance, and make sure the included spaces are written into the lease."},
  {"city":"Portland","state":"OR","slug":"portland-or","areas":["Pearl District","Alberta Arts District","Sellwood-Moreland","Hawthorne","St. Johns","Nob Hill"],"roomNote":"Check the walk or ride to transit and the commute at your usual hours. Ask about heating, moisture control, bike storage, laundry and how shared utilities are divided.","houseNote":"Inspect the roof, windows, drainage and signs of moisture. Confirm heating, parking, yard care and who maintains shared paths or outdoor spaces."},
  {"city":"Memphis","state":"TN","slug":"memphis-tn","areas":["Midtown","Cooper-Young","Downtown","East Memphis","Cordova","Germantown"],"roomNote":"Compare the address and daily route to your workplace or school. Ask about cooling, utility sharing, parking, locks, laundry and the number of people using shared rooms.","houseNote":"Check roof, drainage, cooling and foundation or basement condition. Confirm yard care, pest-control responsibilities, parking and who responds to maintenance requests."},
  {"city":"Milwaukee","state":"WI","slug":"milwaukee-wi","areas":["East Side","Bay View","Walker's Point","Historic Third Ward","Riverwest","Wauwatosa"],"roomNote":"Ask about winter heating costs, windows, laundry and snow clearing around entrances. Check the walk to transit and how many people share the kitchen and bathroom.","houseNote":"Inspect insulation, heating, windows, basement and roof. Confirm snow removal, parking, outdoor maintenance and the utilities included in the lease."},
  {"city":"Albuquerque","state":"NM","slug":"albuquerque-nm","areas":["Nob Hill","Downtown","Uptown","North Valley","Westside","Northeast Heights"],"roomNote":"Check the route to work and whether transit or a car fits your schedule. Ask about heating and cooling, water use, parking, laundry and shared utility arrangements.","houseNote":"Review heating and cooling, roof, windows and water fixtures. Confirm irrigation or landscaping responsibilities, parking and who handles maintenance or repairs."},
  {"city":"Fresno","state":"CA","slug":"fresno-ca","areas":["Tower District","Downtown","Fig Garden","Woodward Park","Sunnyside","Bullard"],"roomNote":"Compare the commute and parking from the exact address. Ask how air-conditioning and electricity are shared, whether laundry and internet are included, and what household rules apply.","houseNote":"Check air-conditioning, roof, shade and water use. Confirm yard or irrigation maintenance, parking, appliance condition and the total cost of utilities."},
  {"city":"Tucson","state":"AZ","slug":"tucson-az","areas":["Downtown","Sam Hughes","Catalina Foothills","Oro Valley","Midtown","Rita Ranch"],"roomNote":"Ask how cooling costs are handled in the hottest months and whether water or internet is included. Confirm parking, furnishings, laundry and the exact commute to work or campus.","houseNote":"Inspect cooling equipment, roof, shade, windows and water fixtures. Ask who maintains landscaping or irrigation and confirm utility costs and parking in writing."},
  {"city":"Sacramento","state":"CA","slug":"sacramento-ca","areas":["Midtown","East Sacramento","Land Park","Natomas","Oak Park","Curtis Park"],"roomNote":"Check the route to work and transit options at your usual hours. Ask about summer cooling, parking, laundry, shared utilities and whether the room has secure storage.","houseNote":"Review cooling, roof, windows and drainage. Confirm parking, yard care, irrigation and who handles routine maintenance or repairs."},
  {"city":"Kansas City","state":"MO","slug":"kansas-city-mo","areas":["Crossroads Arts District","River Market","Westport","Brookside","Waldo","Northland"],"roomNote":"Check which side of the metro the home is on and estimate your actual commute. Ask about heating, cooling, parking, laundry and how shared bills and household rules work.","houseNote":"Inspect roof, basement, heating and cooling. Confirm snow removal, lawn care, driveway access and responsibility for repairs before signing."},
  {"city":"Mesa","state":"AZ","slug":"mesa-az","areas":["Downtown Mesa","Dobson Ranch","Eastmark","Red Mountain","Alta Mesa","Fiesta District"],"roomNote":"Ask about air-conditioning settings and electricity costs during hot weather. Confirm parking, laundry, furnishings and whether internet or other utilities are shared.","houseNote":"Check cooling equipment, roof, shade and water use. Ask who handles irrigation, landscaping or pool care if present, and confirm all recurring charges."},
  {"city":"Raleigh","state":"NC","slug":"raleigh-nc","areas":["Downtown","North Hills","Five Points","Brier Creek","Southeast Raleigh","Mordecai"],"roomNote":"Compare your route to work or campus and check access to the transit you will actually use. Ask about cooling, parking, guest rules, laundry and shared-bill arrangements.","houseNote":"Review roof, drainage, cooling and outdoor spaces. Confirm lawn care, parking, appliances and who handles repairs or seasonal maintenance."},
  {"city":"Colorado Springs","state":"CO","slug":"colorado-springs-co","areas":["Downtown","Old Colorado City","Broadmoor","Briargate","Rockrimmon","Powers"],"roomNote":"Check the commute and winter access to the home. Ask about heating, insulation, snow removal, parking, storage and whether utilities are included or split.","houseNote":"Inspect heating, insulation, roof and windows. Confirm snow removal, driveway access, yard care and maintenance responsibilities for winter conditions."},
  {"city":"Omaha","state":"NE","slug":"omaha-ne","areas":["Downtown","Old Market","Dundee","Benson","Aksarben","Millard"],"roomNote":"Compare your regular commute and transit access, then ask about heating, cooling, laundry and parking. Confirm household expectations and how utilities are shared.","houseNote":"Check heating, cooling, basement, roof and windows. Ask who clears snow, maintains the yard and handles repairs, and confirm parking and included appliances."},
  {"city":"Virginia Beach","state":"VA","slug":"virginia-beach-va","areas":["Town Center","Oceanfront","Great Neck","Kempsville","Sandbridge","Princess Anne"],"roomNote":"Compare the address with your commute and ask about parking, cooling, moisture control and laundry. Clarify utility sharing, household rules and severe-weather arrangements.","houseNote":"Inspect roof, drainage, windows and cooling. Ask about flood or storm preparation, yard care, parking and which maintenance items are the landlord's responsibility."},
  {"city":"Long Beach","state":"CA","slug":"long-beach-ca","areas":["Downtown","Belmont Shore","Bixby Knolls","Alamitos Beach","East Village","California Heights"],"roomNote":"Check the actual walk or ride to transit and the route to work. Ask about parking, ventilation, laundry, shared utilities and whether the bathroom and kitchen are shared.","houseNote":"Review roof, windows, parking and any shared access areas. Confirm what outdoor or storage spaces are included and who manages maintenance and utilities."},
  {"city":"Oakland","state":"CA","slug":"oakland-ca","areas":["Uptown","Temescal","Rockridge","Jack London Square","Grand Lake","Fruitvale"],"roomNote":"Check the route and walk to transit at your actual travel time. Ask about room security, shared entry, heating, laundry, parking and how utilities are divided.","houseNote":"Inspect windows, roof, heating, moisture and any shared building access. Confirm parking, storage, outdoor maintenance and the written repair process."},
  {"city":"Bakersfield","state":"CA","slug":"bakersfield-ca","areas":["Downtown","Westchester","Seven Oaks","Rosedale","Oleander-Sunset","Stockdale"],"roomNote":"Ask how air-conditioning and electricity are handled during hot weather. Confirm parking, laundry, furnishings and the full monthly share of utilities.","houseNote":"Check cooling, roof, shade and water use. Confirm yard and irrigation responsibilities, parking and whether appliances and outdoor areas are included."},
  {"city":"Tulsa","state":"OK","slug":"tulsa-ok","areas":["Downtown","Brookside","Cherry Street","Kendall-Whittier","Midtown","South Tulsa"],"roomNote":"Compare the route to work or campus and check parking or transit. Ask about cooling, heating, laundry, shared utility costs and severe-weather procedures.","houseNote":"Inspect roof, drainage, cooling and heating systems. Ask about storm safety, lawn care, parking and who is responsible for maintenance."},
  {"city":"Aurora","state":"CO","slug":"aurora-co","areas":["Aurora City Center","Southlands","Tallyn's Reach","Aurora Highlands","Del Mar Parkway","Hoffman Heights"],"roomNote":"Check the actual commute to work, transit and nearby services. Ask about heating, cooling, parking, laundry and how utility costs are split among residents.","houseNote":"Review heating, roof, windows and driveway access. Confirm snow removal, yard care, utilities and which repairs or maintenance tasks are handled by the landlord."}
];

// Census Vintage 2025 top 50 incorporated-place markets, ranked by July 1, 2025 population.
const CITY_TOP_50_SLUGS = [
  "new-york-ny",
  "los-angeles-ca",
  "chicago-il",
  "houston-tx",
  "phoenix-az",
  "philadelphia-pa",
  "san-antonio-tx",
  "san-diego-ca",
  "dallas-tx",
  "fort-worth-tx",
  "jacksonville-fl",
  "austin-tx",
  "san-jose-ca",
  "charlotte-nc",
  "columbus-oh",
  "indianapolis-in",
  "san-francisco-ca",
  "seattle-wa",
  "denver-co",
  "nashville-tn",
  "oklahoma-city-ok",
  "washington-dc",
  "el-paso-tx",
  "las-vegas-nv",
  "boston-ma",
  "detroit-mi",
  "louisville-ky",
  "portland-or",
  "memphis-tn",
  "baltimore-md",
  "milwaukee-wi",
  "albuquerque-nm",
  "fresno-ca",
  "tucson-az",
  "sacramento-ca",
  "atlanta-ga",
  "kansas-city-mo",
  "mesa-az",
  "raleigh-nc",
  "colorado-springs-co",
  "miami-fl",
  "omaha-ne",
  "virginia-beach-va",
  "long-beach-ca",
  "oakland-ca",
  "minneapolis-mn",
  "bakersfield-ca",
  "tulsa-ok",
  "tampa-fl",
  "aurora-co"
];

function cityFaqs(kind, city) {
  const place = city.city + ", " + city.state;
  if (kind === "rooms-for-rent") return [
    ["How do I compare rooms for rent in " + place + "?", "Compare monthly rent, exact location, photos, furniture, shared spaces, utility arrangements, lease dates and house rules. Ask the landlord to clarify anything the listing does not explain."],
    ["Are utilities or furniture included in rooms in " + place + "?", "Inclusions vary by property. Confirm whether electricity, water, internet, laundry access and furniture are included or billed separately."],
    ["Can I contact a landlord about a room on RenterHere?", "Open a room listing to review photos and details, then use the contact area to send an inquiry. Sign in if prompted and keep agreed terms in writing."],
    ["What should I check before paying for a room in " + place + "?", "View the room in person or arrange a verifiable live viewing, confirm who is renting the property, review the written lease and deposit terms, and never send money before checking the home and agreement."]
  ];
  return [
    ["How do I compare houses for rent in " + place + "?", "Compare monthly rent, bedrooms, bathrooms, location, photos, parking, appliances, outdoor space, lease dates, deposit and maintenance responsibilities."],
    ["Do houses for rent in " + place + " allow pets?", "Pet rules are property-specific. Confirm permitted animals, deposits, fees, restrictions and the written pet policy with the landlord."],
    ["Does a house listing include the entire property?", "Read the description and confirm which rooms, parking spaces, storage and outdoor areas are included. Ask whether any part of the property is shared."],
    ["What should I verify before paying a house-rental deposit in " + place + "?", "Visit the property or arrange a verifiable live tour, confirm the landlord or authorized manager, review the lease and deposit terms, and do not wire money or use gift cards or crypto."]
  ];
}

function renderCityRentalPage(template, city, kind, pathname) {
  const isRoom = kind === "rooms-for-rent";
  const category = isRoom ? "Rooms for rent" : "Houses for rent";
  const singular = isRoom ? "room" : "house";
  const plural = isRoom ? "rooms" : "houses";
  const propertyType = isRoom ? "room" : "house";
  const place = city.city + ", " + city.state;
  const canonical = SITE_URL + pathname;
  const title = category + " in " + place + " | RenterHere";
  const description = isRoom
    ? "Need a room for rent in " + place + "? Compare private rooms and shared homes by monthly rent, photos, furnishings, utilities and lease details on RenterHere."
    : "Browse houses for rent in " + place + ". Compare RenterHere home listings, photos, monthly rent, bedrooms, bathrooms and property details.";
  const allRentalsUrl = "/listings?q=" + encodeURIComponent(place);
  const crossKind = isRoom ? "houses-for-rent" : "rooms-for-rent";
  const crossLabel = isRoom ? "Houses for rent" : "Rooms for rent";
  const crossTitle = isRoom ? "Need an entire home instead?" : "Looking for a private room instead?";
  const crossCopy = isRoom
    ? "Compare full-home options in the same city, including advertised rent, bedrooms, photos and property details."
    : "Browse private rooms and shared-home options in the same city, and compare household details before arranging a viewing.";
  const guideTitle = isRoom ? "How to choose a room in " + city.city : "What to check when renting a house in " + city.city;
  const cityGuidance = isRoom ? city.roomNote : city.houseNote;
  const generalGuidance = isRoom
    ? "A room's monthly price is only one part of the decision. Make sure you understand privacy, bathroom access, kitchen use, cleaning expectations, guest policies and whether the people signing the lease are the people who will live in the home. Ask for the full move-in amount and a written breakdown of shared bills."
    : "Look at the whole property, not only the photos. During a viewing, check doors and windows, water pressure, heating or cooling, appliances and signs of maintenance issues. Ask for a written description of included spaces, the full move-in amount and a clear process for reporting repairs.";
  const checklistTitle = isRoom ? "Questions to ask before sharing a home" : "Questions to ask before signing for a house";
  const checklist = isRoom
    ? ["Confirm the room is private and identify every shared space.", "Ask whether furniture, internet, laundry and utilities are included.", "Understand the deposit, lease dates, guest rules and household expectations.", "View the room and confirm the exact address before sending money."]
    : ["Compare the full monthly cost, including utilities and recurring fees.", "Confirm the bedrooms, bathrooms and spaces included in the lease.", "Ask who handles repairs, landscaping, snow or other maintenance.", "Check parking, appliances, pet policy and move-in timing in writing."];
  const faqs = cityFaqs(kind, city);
  const faqHtml = faqs.map(item =>
    '<article class="rh-faq-item"><h3>' + escapeHtml(item[0]) + "</h3><p>" + escapeHtml(item[1]) + "</p></article>"
  ).join("");
  const areaHtml = city.areas.map(area => "<li>" + escapeHtml(area) + "</li>").join("");
  const cityLinksHtml = CITY_TOP_50_SLUGS.map(slug => CITY_RENTAL_MARKETS.find(item => item.slug === slug)).filter(Boolean).map(item => {
    const cityUrl = "/" + kind + "/" + item.slug;
    const cityName = escapeHtml(item.city + ", " + item.state);
    const icon = isRoom ? "▣" : "⌂";
    return '<a class="rh-city-card" href="' + cityUrl + '"' +
      (item.slug === city.slug ? ' aria-current="page"' : '') +
      '><span class="rh-city-icon">' + icon + '</span><span><b>' + cityName +
      '</b><small>' + escapeHtml(category) + '</small></span><span class="rh-arrow">→</span></a>';
  }).join("");
  const localGuidePaths = {
    "chicago-il": "/chicago-room-rental-guide",
    "los-angeles-ca": "/los-angeles-room-rental-guide",
    "san-francisco-ca": "/san-francisco-room-rental-guide",
    "dallas-tx": "/dallas-room-rental-guide"
  };
  const localGuidePath = localGuidePaths[city.slug];
  const localGuideLink = localGuidePath
    ? '<li><a href="' + localGuidePath + '">' +
      escapeHtml(city.city + " rental guide: neighborhoods, commute and renter checks") +
      '</a></li>'
    : "";
  const checklistHtml = checklist.map(item => "<li>" + escapeHtml(item) + "</li>").join("");
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "name": title,
        "url": canonical,
        "description": description,
        "inLanguage": "en-US",
        "isPartOf": { "@id": SITE_URL + "/#website" },
        "about": {
          "@type": "City",
          "name": city.city,
          "containedInPlace": { "@type": "AdministrativeArea", "name": city.state }
        }
      },
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": SITE_URL + "/" },
          { "@type": "ListItem", "position": 2, "name": category, "item": SITE_URL + "/" + kind },
          { "@type": "ListItem", "position": 3, "name": title, "item": canonical }
        ]
      },
      {
        "@type": "FAQPage",
        "mainEntity": faqs.map(item => ({
          "@type": "Question",
          "name": item[0],
          "acceptedAnswer": { "@type": "Answer", "text": item[1] }
        }))
      }
    ]
  };
  const pageConfig = JSON.stringify({
    city: city.city,
    state: city.state,
    place: place,
    kind: propertyType,
    propertyType: propertyType,
    singular: singular,
    plural: plural,
    label: category
  }).replace(/</g, "\u003c");
  const replacements = {
    PAGE_TITLE: escapeHtml(title),
    PAGE_DESCRIPTION: escapeHtml(description),
    CANONICAL_URL: escapeHtml(canonical),
    STRUCTURED_DATA: JSON.stringify(structuredData).replace(/</g, "\u003c"),
    HERO_KICKER: isRoom ? "Private rooms & shared homes" : "Entire homes for rent",
    H1: escapeHtml(category + " in " + place),
    INTRO: escapeHtml(isRoom
      ? "Looking for a room for rent in " + place + "? Explore private rooms and shared-home options on RenterHere. Compare current listings by monthly rent, photos, location, furnishings and household details. Confirm which spaces are shared, what utilities cost and how the lease works before arranging a viewing."
      : "Explore houses for rent in " + place + ". Compare current RenterHere listings by advertised monthly rent, photos, bedrooms, bathrooms and location. Before you decide, review the lease, check which parts of the property are included and confirm who handles utilities, repairs and outdoor maintenance."),
    CATEGORY_PLURAL: plural,
    CITY_ALL_RENTALS_URL: allRentalsUrl,
    CITY: escapeHtml(city.city),
    SECTION_TITLE: escapeHtml(isRoom ? "Room listings in " + city.city : "Houses currently listed in " + city.city),
    GUIDE_TITLE: escapeHtml(guideTitle),
    CITY_GUIDANCE: escapeHtml(cityGuidance),
    GENERAL_GUIDANCE: escapeHtml(generalGuidance),
    AREA_LIST: areaHtml,
    CHECKLIST_TITLE: escapeHtml(checklistTitle),
    CHECKLIST: checklistHtml,
    MORE_CITIES_TITLE: isRoom ? "More rooms for rent by city" : "More houses for rent by city",
    CITY_LINKS: cityLinksHtml,
    LOCAL_GUIDE_LINK: localGuideLink,
    FAQ_HTML: faqHtml,
    CROSS_TITLE: escapeHtml(crossTitle),
    CROSS_COPY: escapeHtml(crossCopy),
    CROSS_URL: "/" + crossKind + "/" + city.slug,
    CROSS_LABEL: crossLabel + " in " + escapeHtml(city.city),
    OWNER_CTA_TITLE: escapeHtml(isRoom ? "Have a room to rent in " + city.city + "?" : "Have a house to rent in " + city.city + "?"),
    OWNER_CTA_COPY: escapeHtml(isRoom
      ? "Create a free basic room listing with clear photos, monthly rent and availability. Give local renters a useful place to compare your room and contact you."
      : "Create a free basic house listing with clear photos, monthly rent and availability. Give local renters a useful place to compare your property and contact you."),
    OWNER_CTA_LABEL: escapeHtml(isRoom ? "List your room free" : "List your house free"),
    CITY_PAGE_CONFIG: pageConfig
  };
  Object.keys(replacements).forEach(key => {
    template = template.split("__" + key + "__").join(String(replacements[key]));
  });
  return template;
}


/* Add connection feedback to every HTML page served by this Worker. */
function injectNetworkStatus(html) {
  if (typeof html !== "string" || html.indexOf("/network-status.js") !== -1) return html;
  const tag = '<script src="/network-status.js?v=20270101" defer></script>';
  const closingBody = html.toLowerCase().lastIndexOf("</body>");
  return closingBody >= 0
    ? html.slice(0, closingBody) + tag + "\n" + html.slice(closingBody)
    : html + "\n" + tag;
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);

    // IndexNow ownership verification key. This is intentionally public.
    if (requestUrl.pathname === "/2974a71d2299060bcf53ff47f1f8d7c1ed4d339acd26adfc.txt") {
      return new Response("2974a71d2299060bcf53ff47f1f8d7c1ed4d339acd26adfc", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" }
      });
    }

    // Redirect legacy .html URLs to the clean public URL, preserving query strings.
    // The root remains / rather than /index.
    if (/\.html$/i.test(requestUrl.pathname)) {
      const cleanUrl = new URL(request.url);
      cleanUrl.pathname = cleanUrl.pathname.replace(/\.html$/i, "");
      if (cleanUrl.pathname === "/index") cleanUrl.pathname = "/";
      return Response.redirect(cleanUrl.toString(), 301);
    }

    // Normalize trailing slashes on public page URLs (except the homepage).
    if (requestUrl.pathname.length > 1 && requestUrl.pathname.endsWith("/")) {
      const cleanUrl = new URL(request.url);
      cleanUrl.pathname = cleanUrl.pathname.replace(/\/+$/, "");
      return Response.redirect(cleanUrl.toString(), 301);
    }


    // Render city-specific room and house landing pages server-side.
    // This gives search crawlers the unique copy, metadata, canonical URL and structured data.
    const cityRoute = requestUrl.pathname.match(/^\/(rooms-for-rent|houses-for-rent)\/([a-z0-9-]+)$/i);
    if (cityRoute) {
      const cityKind = cityRoute[1].toLowerCase();
      const citySlug = cityRoute[2].toLowerCase();
      const city = CITY_RENTAL_MARKETS.find(item => item.slug === citySlug);
      if (city) {
        let templateResponse;
        try {
          templateResponse = await fetch(CITY_PAGE_TEMPLATE_SOURCE, {
            headers: { "User-Agent": "RenterHere-City-Pages/1.0" },
            cf: { cacheTtl: 300, cacheEverything: true }
          });
        } catch (_) {
          return new Response("RenterHere city page temporarily unavailable.", {
            status: 502,
            headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
          });
        }
        if (!templateResponse.ok) {
          return new Response("RenterHere city page temporarily unavailable.", {
            status: 502,
            headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
          });
        }
        const cityTemplate = await templateResponse.text();
        const cityHtml = renderCityRentalPage(cityTemplate, city, cityKind, requestUrl.pathname);
        return new Response(injectNetworkStatus(cityHtml), {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=60, s-maxage=300",
            "x-content-type-options": "nosniff"
          }
        });
      }
    }

    // Render listing share pages server-side so search and social crawlers receive
    // the listing-specific title, description, canonical URL and photo.
    const isListingPage = requestUrl.pathname === "/listing";

    if (!isListingPage) {
      // Clean page URLs map to existing static .html files at the origin.
      // Assets and files with extensions pass through unchanged.
      const lastSegment = requestUrl.pathname.split("/").pop() || "";
      let pageResponse;
      if (requestUrl.pathname !== "/" && !lastSegment.includes(".")) {
        const originUrl = new URL(request.url);
        originUrl.pathname = requestUrl.pathname + ".html";
        pageResponse = await fetch(new Request(originUrl.toString(), request));
      } else {
        pageResponse = await fetch(request);
      }

      // Keep every public HTML page canonical and internally linked without .html.
      const contentType = pageResponse.headers.get("content-type") || "";
      if (!pageResponse.ok || !contentType.includes("text/html")) return pageResponse;

      let pageHtml = await pageResponse.text();
      const canonicalUrl = SITE_URL + (requestUrl.pathname || "/");
      pageHtml = setCanonical(pageHtml, canonicalUrl);
      pageHtml = setMeta(pageHtml, "property", "og:url", canonicalUrl);
      pageHtml = pageHtml.replace(
        /(\b(?:href|action)\s*=\s*)(["'])([^"']+)\2/gi,
        (match, attr, quote, value) => {
          if (!/\.html(?:[?#]|$)/i.test(value)) return match;
          let cleanValue = value.replace(/\.html(?=([?#]|$))/i, "");
          if (cleanValue === "index" || cleanValue === "/index") cleanValue = "/";
          return attr + quote + cleanValue + quote;
        }
      );
      // Also clean absolute RenterHere URLs embedded in structured data.
      pageHtml = pageHtml.replace(
        /(https:\/\/renterhere\.com\/[^"'\s<>]*)\.html(?=([?&#"'\s]|$))/gi,
        "$1"
      );

      pageHtml = injectNetworkStatus(pageHtml);
      const headers = new Headers(pageResponse.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      return new Response(pageHtml, {
        status: pageResponse.status,
        statusText: pageResponse.statusText,
        headers
      });
    }

    const id = requestUrl.searchParams.get("id") || "";
    const pageUrl = SITE_URL + "/listing" +
      (id ? "?id=" + encodeURIComponent(id) : "");

    let htmlResponse;
    try {
      htmlResponse = await fetch(SOURCE_HTML, {
        headers: { "User-Agent": "RenterHere-Social-Preview/1.0" },
        cf: { cacheTtl: 300, cacheEverything: true }
      });
    } catch (_) {
      return new Response("RenterHere listing page temporarily unavailable.", {
        status: 502,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        }
      });
    }

    if (!htmlResponse.ok) {
      return new Response("RenterHere listing page temporarily unavailable.", {
        status: 502,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        }
      });
    }

    let html = await htmlResponse.text();
    let title = "Rental homes and rooms for rent | RenterHere";
    let description =
      "Explore rental photos, monthly rent, amenities and location. Message the landlord directly on RenterHere.";
    let image = FALLBACK_IMAGE;

    if (UUID_RE.test(id)) {
      try {
        const listing = await getApprovedListing(id, env);
        if (listing) {
          const meta = describeListing(listing);
          title = meta.title;
          description = meta.description;
          image = imageForListing(listing);
        }
      } catch (_) {
        // Keep a safe generic preview; the browser listing still loads normally.
      }
    }

    html = html.replace(/<title>[\s\S]*?<\/title>/i,
      "<title>" + escapeHtml(title) + "</title>");
    html = setCanonical(html, pageUrl);
    html = setMeta(html, "name", "description", description);
    html = setMeta(html, "property", "og:type", "article");
    html = setMeta(html, "property", "og:site_name", "RenterHere");
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "property", "og:description", description);
    html = setMeta(html, "property", "og:url", pageUrl);
    html = setMeta(html, "property", "og:image", image);
    html = setMeta(html, "property", "og:image:secure_url", image);
    html = setMeta(html, "property", "og:image:type",
      /\.png(?:[?#]|$)/i.test(image) ? "image/png" :
      /\.webp(?:[?#]|$)/i.test(image) ? "image/webp" : "image/jpeg");
    if (image === FALLBACK_IMAGE) {
      html = setMeta(html, "property", "og:image:width", "1200");
      html = setMeta(html, "property", "og:image:height", "630");
    } else {
      // Do not publish false dimensions for a landlord's original photo.
      html = removeMeta(html, "property", "og:image:width");
      html = removeMeta(html, "property", "og:image:height");
    }
    html = setMeta(html, "property", "og:image:alt", title);
    html = setMeta(html, "name", "twitter:card", "summary_large_image");
    html = setMeta(html, "name", "twitter:title", title);
    html = setMeta(html, "name", "twitter:description", description);
    html = setMeta(html, "name", "twitter:image", image);
    html = setMeta(html, "name", "twitter:image:alt", title);

    html = injectNetworkStatus(html);
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60, s-maxage=60",
        "x-content-type-options": "nosniff"
      }
    });
  }
};
