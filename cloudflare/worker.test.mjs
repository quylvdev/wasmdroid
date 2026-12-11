import test from "node:test";
import assert from "node:assert/strict";
import { exportJWK, generateKeyPair, createLocalJWKSet, SignJWT } from "jose";
import { createHandler } from "./worker.mjs";
import { verifyAccess, accessConfig } from "./auth.mjs";
import { prepare } from "./release.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";import path from "node:path";import os from "node:os";
const host="lab.flamvoi.com", config={ACCESS_TEAM_HOST:"fixture.cloudflareaccess.com",ACCESS_AUD:"a".repeat(64),OWNER_EMAIL:"test@example.invalid",PREVIEW_HOST:host,RELEASE_ID:"test-a"};
const {privateKey,publicKey}=await generateKeyPair("RS256"), keySet=createLocalJWKSet({keys:[{...await exportJWK(publicKey),kid:"fixture"}]});
const makeToken=(email=config.OWNER_EMAIL)=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:"fixture"}).setIssuer("https://"+config.ACCESS_TEAM_HOST).setSubject("owner-test").setAudience(config.ACCESS_AUD).setIssuedAt().setExpirationTime("10m").sign(privateKey);
const token=await makeToken(), handle=createHandler((jwt,cfg)=>verifyAccess(jwt,cfg,keySet));
function setup(){
 const files=["/android.html","/_android/unkernel.wasm","/files/distros/android.erofs"].map((name,i)=>({path:name,bytes:16,sha256:String(i+1).repeat(64)}));
 const m={format:1,release:"test-a",image:files[2].path,kernel:files[1].path,files}, calls=[];
 const b={async head(k){calls.push(k);return {size:16};},async get(k,{range}={}){
   calls.push(k);if(k.endsWith("/manifest.json"))return{size:300,json:async()=>m};
   const bytes=Uint8Array.from({length:16},(_,i)=>i);return {size:16,range,body:new Response(range?bytes.slice(range.offset,range.offset+range.length):bytes).body};
 }};
 const req=(url,method="GET",headers={},env={})=>handle(new Request("https://"+host+url,{method,headers:{"Cf-Access-Jwt-Assertion":token,...headers}}),{...config,RELEASES:b,...env});
 return{req,calls,m};
}
test("private landing requires configured Access and signed owner; no OS objects loaded",async()=>{
 const {req,calls}=setup();assert.equal(accessConfig({}),null);
 assert.equal((await req("/", "GET", {}, {ACCESS_AUD:""})).status,503);
 assert.equal((await req("/", "GET", {"Cf-Access-Jwt-Assertion":""})).status,403);
 assert.equal((await req("/", "GET", {"Cf-Access-Jwt-Assertion":await makeToken("other@example.invalid")})).status,403);
 const r=await req("/");assert.equal(r.status,200);assert.match(await r.text(),/fresh=1/);assert.equal(calls.length,0);
});
test("authenticated HTML and WASM have the right MIME; unknown URLs cannot read arbitrary objects",async()=>{
 const {req}=setup();assert.match((await req("/android.html")).headers.get("content-type"),/html/);
 assert.equal((await req("/_android/unkernel.wasm","HEAD")).headers.get("content-type"),"application/wasm");assert.equal((await req("/not-in-release.js")).status,404);
});
test("R2 near and distant byte windows, suffix and HEAD are exact and isolated",async()=>{
 const {req,m}=setup();for(const [range,start,end] of [["bytes=1-3",1,3],["bytes=10-12",10,12],["bytes=-2",14,15]]){
   const r=await req(m.image,"GET",{Range:range});assert.equal(r.status,206);assert.equal(r.headers.get("content-range"),`bytes ${start}-${end}/16`);
   assert.equal(r.headers.get("cross-origin-embedder-policy"),"require-corp");assert.equal(r.headers.get("cross-origin-opener-policy"),"same-origin");
   assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],Array.from({length:end-start+1},(_,i)=>start+i));}
 const head=await req(m.image,"HEAD");assert.equal(head.headers.get("content-length"),"16");assert.equal(head.body,null);
 assert.equal((await req(m.image,"GET",{Range:"bytes=48-50"})).status,416);
});
test("relay, sharing and writes disabled; same-origin session acknowledgement does not mint credentials",async()=>{
 const {req,calls}=setup();for(const p of ["/wisp/","/share/demo"])assert.equal((await req(p)).status,404);
 assert.equal((await req("/android.html","POST")).status,405);
 const a=await req("/session","POST",{Origin:"https://"+host});assert.equal(a.status,200);assert.equal(a.headers.get("set-cookie"),null);assert.deepEqual(calls,[]);
});
test("release plan from a toy build matches verified image and blocks unintended files",async t=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),"fv-build-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const f=n=>path.join(dir,n);for(const n of ["index.html","kernel.wasm","image.erofs"])writeFileSync(f(n),"test");
 const args={site:dir,image:f("image.erofs"),kernel:f("kernel.wasm"),release:"test-a","image-url":"/distros/android.erofs","kernel-url":"/_android/unkernel.wasm"};
 const p=await prepare(args);assert.equal(p.manifest.files.length,3);assert.ok(p.manifest.files.some(f=>f.path==="/android.html"));
 await assert.rejects(()=>prepare({...args,"image-sha256":"BAD"}),/SHA-256/);
 writeFileSync(f(".env"),"fixture");await assert.rejects(()=>prepare(args),/Not a clean/);
});

test("official stable workers.dev hostname can be used without custom DNS; exact host and signed owner still required",async()=>{
 const h="flamvoi-wasmdroid-preview.team-1.workers.dev", env={...config,PREVIEW_HOST:h,RELEASES:{}};
 const request=(host,jwt)=>handle(new Request("https://"+host+"/",{headers:{"Cf-Access-Jwt-Assertion":jwt}}),env);
 assert.ok(accessConfig(env));assert.equal((await request(h,token)).status,200);assert.equal((await request(h,"")).status,403);
 assert.equal((await request("another.team-1.workers.dev",token)).status,403);
 assert.equal(accessConfig({...env,PREVIEW_HOST:"another.team-1.workers.dev"}),null);
});
