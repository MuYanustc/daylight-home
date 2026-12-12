import { readFile } from "node:fs/promises";
import { resolve, dirname, extname, posix } from "node:path";

// Keep source identifiers relative so releases do not embed the developer's home directory.
export function localSources(preview = false) {
  return {
    name: "local-sources",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.path === "obsidian")
          return preview
            ? { path: "tests/host.ts", namespace: "src" }
            : { path: "obsidian", external: true };
        if (args.kind !== "entry-point" && !args.path.startsWith("."))
          throw Error("Unexpected dependency: " + args.path);
        const path = posix.join(dirname(args.importer || "."), args.path);
        return { path, namespace: "src" };
      });
      b.onLoad({ filter: /.*/, namespace: "src" }, async ({ path }) => ({
        contents: await readFile(path, "utf8"),
        loader: extname(path) === ".ts" ? "ts" : "js",
        watchFiles: [resolve(path), resolve("styles.css"), resolve("manifest.json")],
      }));
    },
  };
}
