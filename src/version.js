// Release versions: "1.2.3" or a tag like "v1.2.3". Used by the update check and the bump script.

/** [major, minor, patch] or null when the text is not a plain x.y.z version. */
export function parseVersion(text) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? "").trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative when a < b, 0 when equal, positive when a > b. Unparsable versions sort first. */
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return (pa ? 1 : 0) - (pb ? 1 : 0);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/** Next version for "patch" | "minor" | "major", or the given x.y.z when it is newer than current. */
export function nextVersion(current, how) {
  const p = parseVersion(current);
  if (!p) throw new Error(`bad current version: ${current}`);
  const [maj, min, pat] = p;
  if (how === "patch") return `${maj}.${min}.${pat + 1}`;
  if (how === "minor") return `${maj}.${min + 1}.0`;
  if (how === "major") return `${maj + 1}.0.0`;
  if (!parseVersion(how)) throw new Error(`use patch, minor, major or x.y.z (got ${how})`);
  const target = String(how).replace(/^v/, "");
  if (compareVersions(target, current) <= 0) throw new Error(`${target} is not newer than ${current}`);
  return target;
}
