import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyUrl, evaluateSources, registrableDomain, urlKey, BLOCKED_DOMAINS } from "../src/trust.js";

test("classifies domains into tiers", () => {
  assert.equal(classifyUrl("https://pl.wikipedia.org/wiki/Narodowe_%C5%9Awi%C4%99to_Niepodleg%C5%82o%C5%9Bci"), "A");
  assert.equal(classifyUrl("https://www.gov.pl/web/edukacja"), "A");
  assert.equal(classifyUrl("https://men.gov.pl/x"), "A");
  assert.equal(classifyUrl("https://zsl.edu.pl/kola"), "A");
  assert.equal(classifyUrl("https://www.ox.ac.uk/"), "A");
  assert.equal(classifyUrl("https://www.nasa.gov/"), "A");
  assert.equal(classifyUrl("https://artsandculture.google.com/asset/x"), "A");
  assert.equal(classifyUrl("https://www.onet.pl/"), "B");
  assert.equal(classifyUrl("https://infotech.edu.example.com/"), "B");
  assert.equal(classifyUrl("https://brainly.pl/zadanie/123"), "blocked");
  assert.equal(classifyUrl("https://www.reddit.com/r/poland"), "blocked");
  assert.equal(classifyUrl("ftp://example.com"), null);
  assert.equal(classifyUrl("not a url"), null);
});

test("registrable domain handles second-level suffixes", () => {
  assert.equal(registrableDomain("a.b.onet.pl"), "onet.pl");
  assert.equal(registrableDomain("zsl.edu.pl"), "zsl.edu.pl");
  assert.equal(registrableDomain("news.bbc.co.uk"), "bbc.co.uk");
  assert.equal(registrableDomain("example.com.pl"), "example.com.pl");
});

test("blocklist fits the API limit and is ASCII hostnames", () => {
  assert.ok(BLOCKED_DOMAINS.length <= 64);
  for (const d of BLOCKED_DOMAINS) assert.match(d, /^[a-z0-9.-]+\.[a-z]{2,}$/);
});

const seen = (...urls) => new Set(urls.map(urlKey));

test("one tier-A source from search results verifies", () => {
  const url = "https://pl.wikipedia.org/wiki/Niepodleg%C5%82o%C5%9B%C4%87";
  const r = evaluateSources([url], seen(url));
  assert.equal(r.verified, true);
  assert.equal(r.accepted[0].tier, "A");
});

test("two tier-B sources need different registrable domains", () => {
  const a = "https://wiadomosci.onet.pl/a";
  const b = "https://sport.onet.pl/b";
  assert.equal(evaluateSources([a, b], seen(a, b)).verified, false);
  const c = "https://www.rmf24.pl/c";
  assert.equal(evaluateSources([a, c], seen(a, c)).verified, true);
});

test("URLs not returned by search are ignored (no invented sources)", () => {
  const real = "https://www.onet.pl/x";
  const invented = "https://pl.wikipedia.org/wiki/Made_up";
  const r = evaluateSources([real, invented], seen(real));
  assert.equal(r.verified, false);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["not-in-search-results"]);
});

test("blocked sources never count, even if search returned them", () => {
  const a = "https://brainly.pl/zadanie/1";
  const b = "https://www.onet.pl/x";
  const r = evaluateSources([a, b], seen(a, b));
  assert.equal(r.verified, false);
  assert.equal(r.rejected[0].reason, "blocked");
});

test("matching tolerates trailing slash, www and fragments", () => {
  const r = evaluateSources(["https://pl.wikipedia.org/wiki/X/#sekcja"], seen("https://www.pl.wikipedia.org/wiki/X"));
  assert.equal(r.verified, true);
});
