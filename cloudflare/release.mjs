// Never called by Workers Builds. From the already-built, clean FIRST-PARTY preview directory only.
// Refuses source maps, dotfiles, symlinks, snapshot/user disks and unknown extensions.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { pathOK, parseManifest, releaseOK } from "./manifest.mjs";
const sha = async file => {const h=createHash("sha256");for await(const b of fs.createReadStream(file))h.update(b);return h.digest("hex");};
export async function prepare(v) {
  const id=v.release, site=path.resolve(v.site), image=path.resolve(v.image), kernel=path.resolve(v.kernel);
  if(!releaseOK(id) || !pathOK(v["image-url"]) || !pathOK(v["kernel-url"])) throw Error("Invalid release ID or runtime paths");
  const map=new Map(); const put=(url,file) => {if(map.has(url) && map.get(url)!==file)throw Error("Conflicting runtime path: "+url);map.set(url,file);};
  function walk(rel="") {
    for(const entry of fs.readdirSync(path.join(site,rel),{withFileTypes:true})) {
      const r=rel?rel+"/"+entry.name:entry.name, f=path.join(site,r), url="/"+r;
      if(entry.isSymbolicLink() || entry.name.startsWith(".") || entry.name==="node_modules") throw Error("Not a clean compiled site: "+r);
      if(entry.isDirectory()){walk(r);continue;}
      if(!entry.isFile())throw Error("Unsupported entry: "+r);
      if(r==="_headers")continue; // response headers come from Worker
      if(f===image || f===kernel)continue; // explicitly mapped below
      if(!pathOK(url) || url.endsWith(".erofs") || /(?:^|\/)(?:package(?:-lock)?\.json|wrangler\.json|tsconfig\.json)$/.test(url))throw Error("Not a preview asset: "+r);
      if(url==="/index.html" && fs.existsSync(path.join(site,"android.html"))) continue;
      put(url==="/index.html"?"/android.html":url,f);
    }
  }
  walk();put(v["image-url"],image);put(v["kernel-url"],kernel);
  const files=[], local=new Map();
  for(const [url,f] of [...map].sort(([a],[b])=>a.localeCompare(b))) {
    const st=fs.lstatSync(f); if(!st.isFile())throw Error("Expected regular file: "+url);
    const file={path:url,sha256:await sha(f),bytes:st.size};
    files.push(file);local.set(file.sha256,f);
  }
  const manifest={format:1,release:id,kernel:v["kernel-url"],image:v["image-url"],files};
  const list=parseManifest(manifest,id);
  for(const n of ["image","kernel"]) if(v[n+"-sha256"] && list.get(v[n+"-url"]).sha256!==v[n+"-sha256"]) throw Error(n+" SHA-256 mismatch");
  return {manifest,local};
}
async function main() {
  const names=["site","image","kernel","release","image-sha256","kernel-sha256"];
  const options=Object.fromEntries(names.map(n=>[n,{type:"string"}]));
  const {values:v}=parseArgs({options:{...options,"image-url":{type:"string",default:"/files/distros/android.erofs"},
    "kernel-url":{type:"string",default:"/_android/unkernel.wasm"},upload:{type:"boolean",default:false}}});
  const {manifest,local}=await prepare(v);
  if(!v.upload){console.log(JSON.stringify(manifest,null,2));return;}
  if(!/^[a-f\d]{32}$/i.test(process.env.R2_ACCOUNT_ID || "") || !v["image-sha256"] || !v["kernel-sha256"])throw Error("Upload requires R2_ACCOUNT_ID and both trusted artifact hashes");
  const bucket="flamvoi-wasmdroid-private", pre="releases/"+v.release+"/", tmp=fs.mkdtempSync(path.join(os.tmpdir(),"wasmdroid-manifest-"));
  const aws=(...args)=>{const p=spawnSync("aws",["--region","auto","--endpoint-url",`https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,...args],{stdio:"inherit"});if(p.status!==0)throw Error("AWS CLI failed; release was not confirmed");};
  try{
    for(const [h,file] of local) aws("s3","cp",file,"s3://"+bucket+"/"+pre+"blobs/"+h,"--only-show-errors","--no-progress");
    const output=path.join(tmp,"manifest.json"); fs.writeFileSync(output,JSON.stringify(manifest));
    // Publish the marker LAST. Immutable release IDs refuse replacement (including races).
    aws("s3api","put-object","--bucket",bucket,"--key",pre+"manifest.json","--body",output,"--if-none-match","*","--content-type","application/json");
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(e=>{console.error(e.message);process.exitCode=1;});
