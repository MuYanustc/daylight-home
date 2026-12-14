import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { localSources } from "./local.mjs";
const read = (path) => readFile(path, "utf8");
const bundle = await build({
  entryPoints: ["tests/preview.ts"],
  tsconfigRaw: {},
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2020",
  plugins: [localSources(true)],
  minify: true,
  charset: "utf8",
});
const symbols = {};
for (const name of "book-open dumbbell pen-line droplets moon footprints music leaf cloud-sun cloud-moon cloud-rain cloud-snow cloud-lightning cloud-fog cloud sun settings pause play square skip-forward rotate-ccw chevron-left chevron-right timer calendar-days circle-check plus check flame map-pin archive-restore trash-2 feather chevron-down bell x clock-3 coffee list-checks alarm-clock image hash ellipsis arrow-up-right audio-lines file-text corner-down-left check-check arrow-right download link-2 notebook-pen history".split(
  " ",
)) {
  symbols[name] = (await import("../node_modules/lucide/dist/esm/icons/" + name + ".js")).default;
}
await mkdir("dist", { recursive: true });
const readStyles = await read("styles.css"),
  license = await read("node_modules/lucide/LICENSE");
const html = (await read("tests/shell.html"))
  .replace("/*styles*/", () => readStyles)
  .replace("/*symbols*/", () => JSON.stringify(symbols))
  .replace("/*bundle*/", () => bundle.outputFiles[0].text)
  .replace("<!--license-->", () => "<!--" + license + "-->");
await writeFile("dist/Daylight.html", html);
