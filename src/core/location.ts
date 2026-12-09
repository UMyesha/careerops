import type { RemoteType } from "./types.js";

const STATES: Record<string, string> = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado", CT: "connecticut", DE: "delaware",
  FL: "florida", GA: "georgia", HI: "hawaii", ID: "idaho", IL: "illinois", IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky",
  LA: "louisiana", ME: "maine", MD: "maryland", MA: "massachusetts", MI: "michigan", MN: "minnesota", MS: "mississippi", MO: "missouri",
  MT: "montana", NE: "nebraska", NV: "nevada", NH: "new hampshire", NJ: "new jersey", NM: "new mexico", NY: "new york",
  NC: "north carolina", ND: "north dakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania", RI: "rhode island",
  SC: "south carolina", SD: "south dakota", TN: "tennessee", TX: "texas", UT: "utah", VT: "vermont", VA: "virginia", WA: "washington",
  WV: "west virginia", WI: "wisconsin", WY: "wyoming", DC: "district of columbia",
};
const STATE_NAMES = new Set(Object.values(STATES));
const US_CITIES = [
  "new york", "nyc", "manhattan", "brooklyn", "queens", "bronx", "staten island", "jersey city", "hoboken", "newark", "princeton",
  "san francisco", "seattle", "austin", "boston", "chicago", "los angeles", "denver", "atlanta", "washington", "dallas", "houston",
  "san jose", "mountain view", "palo alto", "menlo park", "sunnyvale", "redmond", "bellevue", "pittsburgh", "philadelphia", "miami",
  "raleigh", "durham", "salt lake city", "phoenix", "portland", "minneapolis", "detroit", "columbus", "charlotte", "nashville",
  "san diego", "irvine", "arlington", "mclean", "reston", "baltimore", "st. louis", "kansas city", "madison", "ann arbor", "cambridge",
  "stamford", "greenwich", "white plains", "tampa", "orlando", "plano", "richmond", "wilmington", "cupertino", "santa clara", "oakland",
];
const NON_US = [
  "bangkok", "thailand", "kuala lumpur", "jakarta", "cairo", "istanbul", "turkey", "pakistan", "karachi", "lahore", "bangladesh", "dhaka",
  "sri lanka", "colombo", "greece", "athens", "hungary", "budapest", "estonia", "tallinn", "lithuania", "vilnius", "latvia", "riga", "bulgaria",
  "sofia", "croatia", "zagreb", "slovakia", "bratislava", "guadalajara", "monterrey", "montevideo", "santiago", "lima", "medellin", "quito",
  "guatemala", "edinburgh", "manchester", "cambridge, uk", "belfast", "cork", "galway", "luxembourg", "cyprus", "malta", "morocco", "ghana",
  "canada", "toronto", "vancouver", "montreal", "ottawa", "waterloo", "calgary", "united kingdom", "uk", "london", "england", "ireland",
  "dublin", "germany", "berlin", "munich", "france", "paris", "netherlands", "amsterdam", "spain", "madrid", "barcelona", "italy",
  "india", "bangalore", "bengaluru", "hyderabad", "pune", "mumbai", "delhi", "gurgaon", "gurugram", "noida", "chennai", "singapore",
  "japan", "tokyo", "china", "shanghai", "beijing", "shenzhen", "hong kong", "taiwan", "taipei", "korea", "seoul", "australia", "sydney",
  "melbourne", "brazil", "são paulo", "sao paulo", "mexico", "mexico city", "argentina", "buenos aires", "colombia", "bogota", "poland",
  "warsaw", "krakow", "romania", "bucharest", "israel", "tel aviv", "switzerland", "zurich", "sweden", "stockholm", "denmark",
  "copenhagen", "norway", "oslo", "finland", "helsinki", "portugal", "lisbon", "belgium", "brussels", "austria", "vienna", "czech",
  "prague", "philippines", "manila", "vietnam", "indonesia", "malaysia", "uae", "dubai", "saudi", "egypt", "nigeria", "kenya",
  "south africa", "new zealand", "costa rica", "chile", "peru", "uruguay", "emea", "apac", "latam", "europe", "ukraine", "serbia",
  "estonia", "lithuania", "latvia", "hungary", "budapest", "greece", "athens", "turkey", "istanbul", "pakistan", "bangladesh",
  // overseas US-military/contractor sites frequently listed as "City, DE" (Germany) or similar
  "stuttgart", "baumholder", "kaiserslautern", "wiesbaden", "ramstein", "grafenwoehr", "vilseck", "landstuhl", "hohenfels", "frankfurt",
  "hamburg", "cologne", "naples", "vicenza", "aviano", "sigonella", "rota", "okinawa", "yokosuka", "yokota", "misawa", "camp humphreys",
  "bahrain", "qatar", "kuwait", "djibouti",
];
const NJ_NEARBY = ["new jersey", "jersey city", "hoboken", "newark", "princeton", "edison", "parsippany", "morristown", "secaucus", "iselin", "piscataway", "basking ridge", "weehawken", "red bank", "holmdel"];
const NYC_WORDS = ["new york, ny", "new york city", "nyc", "manhattan", "brooklyn", "queens", "bronx", "staten island", "new york, new york", "new york, us", "new york"];
const NEARBY = ["stamford", "greenwich", "white plains", "long island", "westchester", "norwalk", "yonkers", "tarrytown", "purchase, ny", "rye brook", "philadelphia"];

function wordIn(hay: string, needle: string): boolean {
  const re = new RegExp(`(^|[^a-z])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`);
  return re.test(hay);
}

export type LocationClass = "nyc" | "nj" | "nearby" | "remote_us" | "us" | "unknown" | "non_us";

const COUNTRY_CODES_NON_US = new Set(["IN", "GB", "UK", "DE", "FR", "CN", "JP", "SG", "AU", "BR", "MX", "IE", "NL", "ES", "IT", "PL", "IL", "CH", "SE", "PH", "KR", "TW", "HK", "AE", "CA"]);

const OVERSEAS_BASES = ["stuttgart", "baumholder", "kaiserslautern", "wiesbaden", "ramstein", "grafenwoehr", "vilseck", "landstuhl", "hohenfels", "vicenza", "aviano", "yokosuka", "okinawa", "camp humphreys", "pyeongtaek", "camp arifjan", "al udeid"];

export function classifyOne(raw: string): LocationClass {
  const s = raw.toLowerCase().trim();
  if (!s) return "unknown";
  // "<region>, <country-code>" where region is not a US state, e.g. "HR, IN" (Haryana, India), "ON, CA" (Ontario, Canada)
  const rc = raw.trim().match(/(?:^|,\s*)([A-Z]{2}),\s*([A-Z]{2})$/);
  if (rc && !STATES[rc[1]] && COUNTRY_CODES_NON_US.has(rc[2])) return "non_us";
  if (/,\s*(US|USA)$/.test(raw.trim())) {
    // explicit US country code; fall through to finer classification
  }
  const remote = /\b(remote|anywhere|distributed|work from home|wfh)\b/.test(s);
  const usMention = /\b(united states|usa|u\.s\.a?\.?|us)\b/.test(s) || /\bus[- ]remote\b|\bremote[- ]us\b/.test(s);
  const stateAbbr = raw.match(/,\s*([A-Z]{2})\b/);
  const hasState = (stateAbbr && STATES[stateAbbr[1]]) || [...STATE_NAMES].some((n) => wordIn(s, n));
  // Overseas US-military/contractor sites (e.g. "Baumholder, DE") — distinctive names that would otherwise read as a US state code.
  if (OVERSEAS_BASES.some((n) => wordIn(s, n)) && !usMention) return "non_us";
  const nonUs = NON_US.some((n) => wordIn(s, n)) && !usMention;
  if (NYC_WORDS.some((n) => wordIn(s, n)) && !nonUs) return "nyc";
  if (NJ_NEARBY.some((n) => wordIn(s, n)) || (stateAbbr && stateAbbr[1] === "NJ")) return "nj";
  if (NEARBY.some((n) => wordIn(s, n))) return "nearby";
  if (nonUs && !hasState) return "non_us";
  if (remote) return usMention || hasState ? "remote_us" : "remote_us_unverified" as LocationClass;
  if (hasState || usMention || US_CITIES.some((c) => wordIn(s, c))) return "us";
  return "unknown";
}

const RANK: Record<string, number> = { nyc: 7, nj: 6, nearby: 5, remote_us: 4, remote_us_unverified: 3, us: 2, unknown: 1, non_us: 0 };

/** Non-US city/country named in the title (e.g. "Full Stack Developer | Hyderabad") with no US place named. */
export function titleSuggestsNonUs(title: string): boolean {
  const s = title.toLowerCase();
  const nonUs = NON_US.filter((n) => n.length > 3).some((n) => wordIn(s, n));
  if (!nonUs) return false;
  return !(/\b(united states|usa|u\.s\.|remote us|us remote)\b/.test(s) || US_CITIES.some((c) => wordIn(s, c)) || [...STATE_NAMES].some((n) => wordIn(s, n)));
}

/** Best location class across all locations (a job open in NYC or London is an NYC job for us). */
export function classifyLocations(locs: string[], remoteType: RemoteType = "unknown", title = ""): LocationClass {
  if (title && titleSuggestsNonUs(title)) {
    const anyUs = locs.some((l) => !["non_us", "unknown"].includes(classifyOne(l)) && !/remote/i.test(l));
    if (!anyUs) return "non_us";
  }
  let best = "unknown";
  let anyNonUs = false;
  let anyKnown = false;
  for (const l of locs.length ? locs : [""]) {
    const c = classifyOne(l);
    if (c === "non_us") anyNonUs = true;
    else if (c !== "unknown") anyKnown = true;
    if (c !== "non_us" && RANK[c] > RANK[best]) best = c;
  }
  if (!anyKnown && anyNonUs) return "non_us";
  if (best === "remote_us_unverified") return "remote_us"; // "Remote" with no country: treated as remote-US candidate, flagged uncertain elsewhere
  if (best === "unknown" && remoteType === "remote") return "remote_us";
  return best as LocationClass;
}

export function isRemoteUnverified(locs: string[]): boolean {
  return locs.some((l) => (classifyOne(l) as string) === "remote_us_unverified");
}

export function detectRemoteType(text: string): RemoteType {
  const s = text.toLowerCase();
  if (/\bhybrid\b/.test(s)) return "hybrid";
  if (/\b(remote|anywhere|work from home)\b/.test(s)) return "remote";
  if (/\b(on-?site|in[- ]office)\b/.test(s)) return "onsite";
  return "unknown";
}
