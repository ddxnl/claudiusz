// Automatic source trust: no manual allowlists.
// - BLOCKED_DOMAINS go to the API as blocked_domains (junk never reaches the model).
// - classifyUrl() ranks what the model cites: "A" (authoritative), "B" (other), "blocked".
// - evaluateSources() enforces the corroboration rule on URLs that really came back from search/fetch.

// User-generated Q&A, homework/cheat sites, social media, content farms. Max 64 for the API.
export const BLOCKED_DOMAINS = [
  "brainly.pl",
  "brainly.com",
  "brainly.in",
  "brainly.lat",
  "brainly.com.br",
  "zadane.pl",
  "sciaga.pl",
  "bryk.pl",
  "quizlet.com",
  "quizizz.com",
  "kahoot.it",
  "chegg.com",
  "coursehero.com",
  "studocu.com",
  "scribd.com",
  "answers.com",
  "quora.com",
  "reddit.com",
  "stackexchange.com",
  "pinterest.com",
  "pinterest.pl",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "youtube.com",
  "wikihow.com",
  "medium.com",
  "fandom.com",
  "goldenline.pl",
  "wykop.pl",
  "forum.gazeta.pl",
];

// Authoritative registrable domains / hosts (suffix match on hostname).
const TIER_A_HOSTS = [
  // encyclopedias and dictionaries
  "wikipedia.org",
  "britannica.com",
  "pwn.pl",
  "sjp.pl",
  "merriam-webster.com",
  "oxfordreference.com",
  "larousse.fr",
  // science and education
  "nature.com",
  "science.org",
  "arxiv.org",
  "sciencedirect.com",
  "springer.com",
  "khanacademy.org",
  "wolframalpha.com",
  "mathworld.wolfram.com",
  "who.int",
  "europa.eu",
  "un.org",
  "unesco.org",
  // art and museums
  "metmuseum.org",
  "nga.gov",
  "wga.hu",
  "artsandculture.google.com",
  "mnw.art.pl",
  "mnk.pl",
  "louvre.fr",
  "rijksmuseum.nl",
  "nationalgallery.org.uk",
  "museodelprado.es",
  "culture.pl",
  // Polish history and statistics
  "dzieje.pl",
  "muzhp.pl",
  "polona.pl",
];

// Public-suffix-like labels that sit below a ccTLD (e.g. edu.pl, co.uk).
const SECOND_LEVEL_LABELS = new Set([
  "com", "org", "net", "edu", "gov", "ac", "co", "mil", "int", "info", "biz", "nom", "sch",
  "gob", "gouv", "go", "or", "ne", "waw", "krakow", "wroclaw", "gda", "gdansk", "poznan",
  "lodz", "szczecin", "lublin", "katowice", "bialystok", "torun", "olsztyn", "opole", "rzeszow",
]);

// Hostname suffixes that are authoritative wherever they appear (gov.pl, edu, ac.uk, ...).
const AUTHORITATIVE_LABELS = new Set(["gov", "edu", "mil", "ac", "gob", "gouv"]);
const AUTHORITATIVE_TLDS = new Set(["gov", "edu", "mil", "int"]);

function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return null;
  }
}

function hostMatches(host, domain) {
  return host === domain || host.endsWith("." + domain);
}

export function registrableDomain(host) {
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  const sld = labels[labels.length - 2];
  const take = SECOND_LEVEL_LABELS.has(sld) && labels[labels.length - 1].length === 2 ? 3 : 2;
  return labels.slice(-take).join(".");
}

/** @returns {"A" | "B" | "blocked" | null} null for unparseable URLs */
export function classifyUrl(url) {
  const host = hostOf(url);
  if (!host) return null;
  if (BLOCKED_DOMAINS.some((d) => hostMatches(host, d))) return "blocked";
  const labels = host.split(".");
  const tld = labels[labels.length - 1];
  if (AUTHORITATIVE_TLDS.has(tld)) return "A";
  if (labels.length >= 2 && tld.length === 2 && AUTHORITATIVE_LABELS.has(labels[labels.length - 2])) return "A";
  if (TIER_A_HOSTS.some((d) => hostMatches(host, d))) return "A";
  return "B";
}

// Key used to match a cited URL against URLs that came back from web_search / web_fetch.
export function urlKey(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = decodeURI(u.pathname).replace(/\/+$/, "");
    return host + path;
  } catch {
    return null;
  }
}

/**
 * Corroboration rule: >=1 tier-A source, or >=2 tier-B sources from different registrable domains.
 * Only URLs that actually appeared in this conversation's search/fetch results count.
 * @param {string[]} cited URLs the model listed in submit_answer.sources
 * @param {Set<string>} seenKeys urlKey() of every URL returned by web_search / web_fetch
 */
export function evaluateSources(cited, seenKeys) {
  const accepted = [];
  const rejected = [];
  const seenCited = new Set();
  for (const url of cited) {
    const key = urlKey(url);
    if (!key || seenCited.has(key)) continue;
    seenCited.add(key);
    const tier = classifyUrl(url);
    if (!tier) rejected.push({ url, reason: "invalid-url" });
    else if (tier === "blocked") rejected.push({ url, reason: "blocked" });
    else if (!seenKeys.has(key)) rejected.push({ url, reason: "not-in-search-results" });
    else accepted.push({ url, tier, domain: registrableDomain(hostOf(url)) });
  }
  const hasA = accepted.some((s) => s.tier === "A");
  const bDomains = new Set(accepted.filter((s) => s.tier === "B").map((s) => s.domain));
  return { verified: hasA || bDomains.size >= 2, accepted, rejected };
}
