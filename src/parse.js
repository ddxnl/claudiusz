// Parses Google Forms question items from the live DOM.
// Each question is [role=listitem] > [data-params="%.@.[<question JSON>],...ids]"]; that holder element
// wraps the whole question. (Checkbox options are [role=listitem] too, so never key on listitem.)

export const KIND_BY_TYPE = {
  0: "text",
  1: "paragraph",
  2: "choice",
  3: "dropdown",
  4: "checkbox",
  5: "scale",
  7: "grid",
  9: "date",
  10: "time",
  18: "scale", // star rating
};

export const OTHER_VALUE = "__other_option__";
export const OTHER_CHOICE = "__other__";

const OPTION_SELECTOR = "[role=radio],[role=checkbox]";

/** Pure part: question JSON from data-params -> question model (no DOM). */
export function questionFromParams(params) {
  const [qid, title, description, type, entries = []] = params;
  const kind = KIND_BY_TYPE[type];
  if (!kind || !Array.isArray(entries) || entries.length === 0) return null;

  const first = entries[0] ?? [];
  const optionRows = Array.isArray(first[1]) ? first[1] : [];
  const options = [];
  let hasOther = false;
  for (const opt of optionRows) {
    if (opt?.[4]) hasOther = true;
    else if (typeof opt?.[0] === "string" && opt[0] !== "" && !options.includes(opt[0])) options.push(opt[0]);
  }

  const q = {
    qid,
    title: title ?? "",
    description: description ?? "",
    type,
    kind,
    entryIds: entries.map((e) => e?.[0]),
    options,
    hasOther,
    rows: [],
    columns: [],
    scale: null,
    images: [],
  };

  if (kind === "grid") {
    q.rows = entries.map((e) => e?.[3]?.[0]).filter((r) => typeof r === "string");
    q.columns = options;
    q.options = [];
  }
  if (kind === "scale" && Array.isArray(first[3])) {
    q.scale = { low: first[3][0] ?? "", high: first[3][1] ?? "" };
  }
  return q;
}

// "%.@." stands in for the opening "[" of the outer array: %.@.[question...],"i1","i2",...]
export function decodeDataParams(raw) {
  return JSON.parse("[" + raw.replace(/^%\.@\./, ""))[0];
}

/** Value Google Forms uses for an option element (radio: data-value, checkbox: data-answer-value). */
export function optionValue(el) {
  return el.getAttribute("data-value") ?? el.getAttribute("data-answer-value") ?? el.getAttribute("aria-label") ?? "";
}

// Walk up from an <img> until an ancestor holds option elements: exactly one -> option image.
function imageOwner(img, item) {
  for (let n = img.parentElement; n && n !== item; n = n.parentElement) {
    const opts = n.querySelectorAll(OPTION_SELECTOR);
    if (opts.length === 1) return optionValue(opts[0]);
    if (opts.length > 1) return null;
  }
  return null;
}

/** DOM part: [data-params] holder element -> question model with images, or null for non-questions. */
export function parseItem(holder) {
  let q;
  try {
    q = questionFromParams(decodeDataParams(holder.getAttribute("data-params")));
  } catch {
    return null;
  }
  if (!q) return null;

  if (q.kind === "grid" && holder.querySelector("[role=checkbox]")) q.kind = "checkgrid";

  for (const img of holder.querySelectorAll("img")) {
    const src = img.currentSrc || img.src;
    if (!src || src.startsWith("data:")) continue;
    const option = imageOwner(img, holder);
    q.images.push({ url: src, option });
  }
  return q;
}

export function parseForm(doc) {
  const questions = [];
  for (const holder of doc.querySelectorAll("[role=listitem] [data-params]")) {
    const q = parseItem(holder);
    if (q) questions.push({ holder, question: q });
  }
  const title = doc.querySelector("[role=heading][aria-level='1']")?.textContent?.trim() ?? doc.title;
  let description = "";
  for (const s of doc.querySelectorAll("script")) {
    const m = s.textContent.match(/FB_PUBLIC_LOAD_DATA_ = (.*?);\s*$/s);
    if (!m) continue;
    try {
      description = JSON.parse(m[1])?.[1]?.[0] ?? "";
    } catch {}
    break;
  }
  return { title, description, questions };
}

export function normalize(s) {
  return String(s ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}
