import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Script } from "node:vm";

const tag = process.argv[2];
assert.match(tag ?? "", /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, "Expected a numeric X.Y.Z tag");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const folder = "dist/daylight-home/";
const manifest = json(folder + "manifest.json");
assert.deepEqual(manifest, json("manifest.json"));
assert.equal(manifest.id, "daylight-home");
assert.equal(manifest.isDesktopOnly, false);
assert.equal(manifest.version, tag, "The pushed tag must match manifest.json");
assert.equal(json("package.json").version, tag);
const lock = json("package-lock.json");
assert.equal(lock.version, tag);
assert.equal(lock.packages[""].version, tag);
for (const file of ["main.js", "styles.css"]) {
  const text = readFileSync(folder + file, "utf8");
  assert.ok(text.trim(), file + " is empty");
  if (file === "main.js") new Script(text, { filename: file });
  else assert.equal(text, readFileSync(file, "utf8"));
}
console.log("Verified Daylight " + tag + " for BRAT.");
