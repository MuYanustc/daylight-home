import {readFile} from "node:fs/promises";
import {resolve,dirname,extname} from "node:path";

// Only resolve the sources in this project. No host filesystem traversal or Node built-ins.
export function localSources(preview=false){
  return {name:"local-sources",setup(b){
    b.onResolve({filter:/.*/},args=>{
      if(args.path==="obsidian")return preview?{path:resolve("tests/host.ts"),namespace:"src"}:{path:"obsidian",external:true};
      if(args.kind!=="entry-point"&&!args.path.startsWith("."))throw Error("Unexpected dependency: "+args.path);
      const path=resolve(args.importer?dirname(args.importer):process.cwd(),args.path);
      return {path,namespace:"src"};
    });
    b.onLoad({filter:/.*/,namespace:"src"},async({path})=>({
      contents:await readFile(path,"utf8"),loader:extname(path)===".ts"?"ts":"js",
      watchFiles:[path,resolve("styles.css"),resolve("manifest.json")]
    }));
  }};
}
