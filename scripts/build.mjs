import { build, context } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
import { localSources } from "./local.mjs";
const out = "dist/daylight-home";
await mkdir(out, { recursive: true });
const options = {
  entryPoints: ["src/main.ts"],
  outfile: out + "/main.js",
  bundle: true,
  tsconfigRaw: {},
  platform: "browser",
  format: "cjs",
  target: "es2020",
  legalComments: "eof",
  charset: "utf8",
  plugins: [
    localSources(),
    {
      name: "assets",
      setup(b) {
        b.onEnd(async (result) => {
          if (!result.errors.length)
            for (const name of ["manifest.json", "styles.css"]) await copyFile(name, out + "/" + name);
        });
      },
    },
  ],
};
if (process.argv.includes("--watch")) await (await context(options)).watch();
else await build(options);
await copyFile("scripts/Install-Windows.cmd", "dist/Install-Windows.cmd");
await copyFile("scripts/Update-Windows.cmd", "dist/Update-Windows.cmd");
