import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import test from 'node:test';
import vm from 'node:vm';
import { diagnosticServer } from './browser-preflight-server.mjs';

const html = await readFile(new URL('./browser-preflight.html', import.meta.url), 'utf8');
const script = id => html.split('<script id="' + id + '">')[1].split('</script>')[0];
const ctx = vm.createContext({ setTimeout, clearTimeout });
vm.runInContext(script('probe'), ctx);
const preflight = vm.runInContext('preflight', ctx);
const goodWasm = {
  Suspending: function (fn) { return fn; },
  promising: fn => fn,
  instantiate: async (_, imports) => ({instance:{exports:{r:imports.e.a}}})
};
function fixture(extra = {}) {
  return {
    WebAssembly:goodWasm, BigInt, crossOriginIsolated:true, SharedArrayBuffer, Worker:class {}, Atomics:{waitAsync(){}},
    OffscreenCanvas:class { getContext(type) { assert.equal(type, 'webgl2'); return {getExtension:()=>null}; } },
    isSecureContext:true, navigator:{storage:{getDirectory(){throw Error('must not open OPFS');},estimate:async()=>({quota:4*2**30,usage:2**30})}},
    ...extra
  };
}
test('round-trip and UI gates pass on a supported fixture; optional quota is approximate', async () => {
  const r = await preflight(fixture());
  assert.equal(r.ok,true); assert.equal(r.gates.length,5);
  assert.equal(r.extras.at(-1)[1], 'Khoảng 3 GiB');
});
test('offscreen WebGL2 failures block; no DOM canvas fallback, context always released', async () => {
  let released = 0;
  class Canvas { getContext() { return {getExtension:n => { assert.equal(n,'WEBGL_lose_context'); return {loseContext(){released++;}}; }}; } }
  assert.equal((await preflight(fixture({OffscreenCanvas:Canvas}))).ok,true);
  assert.equal(released,1);
  for (const OffscreenCanvas of [undefined, class { getContext(){return null;} }, class { constructor(){throw Error('denied');} }])
    assert.equal((await preflight(fixture({OffscreenCanvas}))).ok,false);
});
test('missing and non-working JSPI, BigInt, isolation, and CPU APIs fail independently', async () => {
  for (const fields of [{WebAssembly:undefined}, {WebAssembly:{}}, {BigInt:undefined},
    {WebAssembly:{...goodWasm,promising:undefined}},
    {WebAssembly:{...goodWasm,promising:()=>async()=>0}},
    {WebAssembly:{...goodWasm,instantiate:async()=>{throw Error('compile blocked');}}},
    {WebAssembly:{...goodWasm,instantiate:()=>new Promise(()=>{})}},
    {crossOriginIsolated:false},{SharedArrayBuffer:undefined},{Worker:undefined},{Atomics:{} }])
    assert.equal((await preflight(fixture(fields),15)).ok,false);
});
test('the production probe executes a real Wasm suspend/resume when available in Node',
  {skip:typeof WebAssembly.Suspending!=='function'||typeof WebAssembly.promising!=='function'},
  async () => { const r=await preflight(fixture({WebAssembly})); assert.equal(r.gates[1][1],true); });
test('unavailable, denied, hanging and malformed estimates stay unknown, never qualify as zero or fail runtime',async () => {
  for(const storage of [undefined, {}, {estimate:async()=>{throw Error('denied');}},
    {estimate:()=>new Promise(()=>{})}, {estimate:async()=>({})},
    {estimate:async()=>({quota:1,usage:2})}]) {
    const r = await preflight(fixture({navigator:{storage}}),15);
    assert.equal(r.ok,true); assert.equal(r.extras.at(-1)[1],'Chưa xác định');
  }
  const r=await preflight(fixture({navigator:{storage:{estimate:async()=>({quota:42,usage:42})}}}));
  assert.equal(r.extras.at(-1)[1],'0 GiB');
});
test('click is opt-in; actual inline UI renders checks and clears stale results', async () => {
  const element = () => ({children:[],textContent:'',append(...xs){this.children.push(...xs);},
    replaceChildren(){this.children=[];},addEventListener(_,fn){this.click=fn;}});
  const nodes = Object.fromEntries(['run','summary','gates','extras'].map(id=>[id,element()]));
  const context = vm.createContext({...fixture(),setTimeout,clearTimeout,
    document:{getElementById:id=>nodes[id], createElement:element}});
  vm.runInContext(script('probe'),context); vm.runInContext(script('ui'),context);
  assert.equal(nodes.summary.textContent,''); assert.equal(nodes.gates.children.length,0);
  await nodes.run.click(); assert.match(nodes.summary.textContent,/Đạt các điều kiện đã kiểm/);
  assert.equal(nodes.run.disabled,false); assert.equal(nodes.gates.children.length,5);
  context.crossOriginIsolated=false;
  await nodes.run.click(); assert.match(nodes.summary.textContent,/Chưa đạt: Bộ nhớ chia sẻ/);
  assert.equal(nodes.gates.children.length,5);
});
test('standalone HTML has no remote assets, disk mutations, telemetry or network calls', () => {
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html, /\b(?:fetch|WebSocket|XMLHttpRequest|sendBeacon|RTCPeerConnection|Worker)\s*\(|\b(?:localStorage|indexedDB|serviceWorker|WEBGL_debug_renderer_info)\b/);
  assert.doesNotMatch(html, /<(?:img|iframe|video|audio|source|embed)\b|(?:src|href)=["']https?:/i);
});
test('local server isolates one page, serves nothing else and rejects foreign Hosts', async () => {
  const server = await diagnosticServer();
  try {
    const {address,port} = server.address(); assert.equal(address,'127.0.0.1');
    const get = (path,method='GET',headers={}) => new Promise((resolve,reject) => {
      const req=request({host:address,port,path,method,headers},res=>{
        let body='';res.setEncoding('utf8');res.on('data',part=>body+=part);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
      }); req.on('error',reject);req.end();
    });
    const r=await get('/browser-preflight.html'); assert.equal(r.status,200); assert.equal(r.body,html);
    assert.equal(r.headers['cross-origin-opener-policy'],'same-origin');
    assert.equal(r.headers['cross-origin-embedder-policy'],'require-corp');
    assert.equal(r.headers['content-type'],'text/html; charset=utf-8');
    assert.equal((await get('/','HEAD')).body,'');
    assert.equal((await get('/','POST')).status,405);
    assert.equal((await get('/','GET',{Host:'other.invalid'})).status,403);
    for(const path of ['/.git/config','/android.html','/image.ext4','/../package.json','/?file=../../.git/config'])
      assert.equal((await get(path)).status,404);
  } finally {await new Promise(resolve=>server.close(resolve));}
});
