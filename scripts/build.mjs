import {build,context} from "esbuild";
import {mkdir,copyFile} from "node:fs/promises";
const out="dist/daylight-home";
await mkdir(out,{recursive:true});
const options={
  entryPoints:["src/main.ts"],outfile:out+"/main.js",bundle:true,external:["obsidian"],
  platform:"browser",format:"cjs",target:"es2020",legalComments:"eof",charset:"utf8",
  plugins:[{name:"assets",setup(b){
    b.onLoad({filter:/main\.ts$/},async args=>({contents:await (await import("node:fs/promises")).readFile(args.path,"utf8"),loader:"ts",watchFiles:["styles.css","manifest.json"]}));
    b.onEnd(async result=>{
      if(!result.errors.length) for (const name of ["manifest.json","styles.css"]) await copyFile(name,out+"/"+name);
    });
  }}]
};
if(process.argv.includes("--watch")) await (await context(options)).watch();
else await build(options);
