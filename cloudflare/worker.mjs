import { accessConfig, verifyAccess } from "./auth.mjs";
import { parseManifest, releaseOK, typeOf } from "./manifest.mjs";

const HEADERS = {
  "cross-origin-opener-policy":"same-origin", "cross-origin-embedder-policy":"require-corp", "cross-origin-resource-policy":"same-origin",
  "cache-control":"private, no-store", "referrer-policy":"no-referrer", "x-content-type-options":"nosniff",
  "x-frame-options":"DENY", "x-wasmdroid":"1",
  "content-security-policy":"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; connect-src 'self'; worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:"
};
const html = '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FlamVoi · Android riêng</title><main style="max-width:36em;margin:12vh auto;padding:1em;font:18px system-ui"><h1>Android trên máy của bạn</h1><p>Bản thử riêng. Trình duyệt sẽ tải nhân hệ điều hành và đọc từng phần ổ đĩa khi cần. Không dùng tài khoản hoặc dữ liệu thật. Mạng trong Android bị tắt.</p><a href="/android.html?fresh=1&amp;cpus=4&amp;wisp=0">Bắt đầu tải và chạy Android</a></main></html>';
const reply = (status, body=null, more={}) => new Response(body,{status,headers:{...HEADERS,...more}});
const reconfig = () => reply(503,"Private preview is not configured.");
function byteWindow(header,size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || !(m[1] || m[2])) return false;
  const a = m[1] ? Number(m[1]) : null, b = m[2] ? Number(m[2]) : null;
  if ((a !== null && !Number.isSafeInteger(a)) || (b !== null && !Number.isSafeInteger(b))) return false;
  const start = a ?? Math.max(0,size-b), end = a===null || b===null ? size-1 : Math.min(b,size-1);
  return start<=end && start<size ? {offset:start,length:end-start+1} : false;
}
const loaded = new WeakMap();
async function getManifest(bucket,id) {
  const hit=loaded.get(bucket);
  if(hit?.id===id && Date.now()<hit.expires) return hit.entries;
  const object=await bucket.get("releases/"+id+"/manifest.json");
  if(!object || object.size > 512*1024) return null;
  const entries=parseManifest(await object.json(),id);
  loaded.set(bucket,{id, entries, expires:Date.now()+60000});
  return entries;
}
export function createHandler(authorize=verifyAccess) {
  return async (req,env) => {
    const u=new URL(req.url), cfg=accessConfig(env);
    if(!cfg || !env.RELEASES || !releaseOK(env.RELEASE_ID)) return reconfig();
    if(u.protocol!=="https:" || u.host!==env.PREVIEW_HOST || !await authorize(req.headers.get("Cf-Access-Jwt-Assertion"),cfg)) return reply(403);
    if(/^\/(?:wisp|share)(?:\/|$)/.test(u.pathname)) return reply(404);
    // Compatibility for the first-party preview UI only. Access (not this status reply) authorizes EVERY asset.
    if(u.pathname==="/session") {
      if(req.method!=="POST") return reply(405,null,{allow:"POST"});
      if(req.headers.get("Origin")!==u.origin) return reply(403);
      return reply(200,'{"ok":true}',{"content-type":"application/json"});
    }
    if(!["HEAD","GET"].includes(req.method)) return reply(405,null,{allow:"GET, HEAD"});
    if(u.pathname==="/") return reply(200,req.method==="HEAD"?null:html,{"content-type":"text/html; charset=utf-8"});
    try {
      const release=env.RELEASE_ID, bucket=env.RELEASES, entries=await getManifest(bucket,release);
      if(!entries) return reconfig();
      const f=entries.get(u.pathname);
      if(!f) return reply(404);
      const key="releases/"+release+"/blobs/"+f.sha256, etag='"'+f.sha256+'"';
      const headers={"accept-ranges":"bytes",etag,"content-type":typeOf(f.path),"content-length":String(f.bytes)};
      if(req.method==="HEAD") {
        const obj=await bucket.head(key);
        return obj?.size===f.bytes ? reply(200,null,headers) : reply(503);
      }
      const ifRange=req.headers.get("if-range");
      const range=byteWindow(ifRange && ifRange!==etag ? null : req.headers.get("range"),f.bytes);
      if(range===false) return reply(416,null,{"content-range":"bytes */"+f.bytes});
      if(req.headers.get("if-none-match")===etag) return reply(304,null,{etag});
      const obj=await bucket.get(key,range?{range}:undefined);
      if(!obj || obj.size!==f.bytes || !obj.body) return reply(503);
      if(range) {
        // Don't label a full-object stream as 206 if storage failed to honor Range.
        if(obj.range?.offset!==range.offset || obj.range?.length!==range.length){await obj.body.cancel();return reply(503);}
        headers["content-length"]=String(range.length);
        headers["content-range"]=`bytes ${range.offset}-${range.offset+range.length-1}/${f.bytes}`;
      }
      return reply(range?206:200,obj.body,headers);
    } catch { return reply(503); }
  };
}
export default {fetch:createHandler()};
