const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const cloud=new Map();
function database(){
 const stores=new Map();
 const req=fn=>{const r={};queueMicrotask(()=>{try{r.result=fn();r.onsuccess?.()}catch(e){r.error=e;r.onerror?.()}});return r};
 const db={createObjectStore(s){stores.set(s,new Map())},transaction(names){let timer;const t={objectStore(s){let m=stores.get(s);return {get:id=>req(()=>m.get(id)),getAllKeys:()=>req(()=>[...m.keys()]),put:(v,id)=>{m.set(id,v);finish()},delete:id=>{m.delete(id);finish()},clear:()=>{m.clear();finish()}}}};function finish(){clearTimeout(timer);timer=setTimeout(()=>t.oncomplete?.(),0)}finish();return t}};
 return {open(){const r={result:db};queueMicrotask(()=>{if(!stores.size)r.onupgradeneeded?.();r.onsuccess?.()});return r}};
}
function context(){
 const els=new Map();const element=id=>{if(!els.has(id))els.set(id,{id,hidden:false,value:'',textContent:'',dataset:{},classList:{toggle(){}},addEventListener(){},replaceChildren(){},setAttribute(){},append(){},close(){},showModal(){}});return els.get(id)};
 const ctx=vm.createContext({console,crypto,TextEncoder,TextDecoder,Blob,File,URL,URLSearchParams,AbortSignal,Response,Buffer,Uint8Array,DataView,ArrayBuffer,Date,btoa,atob,indexedDB:database(),navigator:{onLine:true,storage:{estimate:async()=>({usage:1,quota:1024**3})}},location:{hash:'',pathname:'/',search:'',origin:'http://localhost'},history:{replaceState(){}},window:{addEventListener(){}},document:{hidden:false,getElementById:element,querySelectorAll:()=>[],addEventListener(){},createElement:element},setTimeout,clearTimeout,setInterval:()=>0,confirm:()=>true,alert(){},fetch:async (url,opts)=>{let u=new URL(url),a=u.searchParams.get('action'),id=u.searchParams.get('id'),v=u.searchParams.get('version');if(a==='list')return Response.json({items:[...cloud].map(([id,r])=>({id,version:r.version}))});if(a==='put'){if(!cloud.has(id)||cloud.get(id).version<v)cloud.set(id,{version:v,body:opts.body});return Response.json({status:'ok'})}if(a==='get')return new Response(cloud.get(id).body);throw Error(a)}});
 for(const f of ['vault.js','sync.js','app.js'])vm.runInContext(read(f).replace(/\ninit\(\);\s*$/,''),ctx,{filename:f});
 vm.runInContext("fitMap=()=>{};refresh=()=>{};syncUI=()=>{};storageInfo=()=>{};scheduleSync=()=>{};notify=()=>{};showView=()=>{};unlocked=true;",ctx);return ctx;
}
const run=(ctx,code)=>vm.runInContext(code,ctx);
(async()=>{
 const a=context(),b=context(),secret='1'.repeat(64);
 for(const ctx of [a,b])await run(ctx,`(async()=>{await Vault.init();await Vault.create('test-password');await Vault.remember();syncSecret='${secret}';await Vault.saveSyncSecret(syncSecret)})()`);
 const id=await run(a,`(async()=>{const p={id:crypto.randomUUID(),trip:'A',name:'test.png',lat:31,lon:34,hash:'hash',mediaType:'image/png',thumbType:'image/png',storedSize:7,syncVersion:TravelSync.version()};await Vault.savePhoto(p,new Blob(['media']),new Blob(['th']));all.push(p);return p.id})()`);
 const old=await run(a,'JSON.stringify(all[0])');
 await run(a,'runSync()');assert.equal(cloud.size,1);
 assert.notEqual(Buffer.from(await [...cloud.values()][0].body.arrayBuffer()).includes(Buffer.from('media')),true);
 await run(b,'runSync()');assert.equal(run(b,'all.length'),1);
 await run(a,`commitMetas(all.map(p=>{const v=TravelSync.version(p.syncVersion);return {...p,trip:'B',albumVersion:v,syncVersion:v}}))`);
 await run(a,'runSync()');await run(b,'runSync()');assert.equal(run(b,'all[0].trip'),'B');assert.equal(run(b,'all[0].lat'),31);
 await run(a,'deletePhotos(all)');assert.equal(run(a,'all.length'),0);assert.equal(run(a,'deleted.length'),1);
 await run(a,'runSync()');await run(b,'runSync()');assert.equal(run(b,'deleted.length'),1);
 await run(b,`(async()=>{const old=${old},p=deleted[0],c=await TravelSync.client(syncSecret);await c.put(p.id,TravelSync.version(p.syncVersion),old,await Vault.photoBlob(p,'media'),await Vault.photoBlob(p,'thumb'))})()`);
 await run(a,'runSync()');await run(b,'runSync()');assert.equal(run(b,'deleted[0].trip'),'B');
 assert.equal(await run(a,"(async()=>await (await Vault.photoBlob(deleted[0],'media')).text())()"),'media');
 await run(b,`commitMetas(deleted.map(p=>{const v=TravelSync.version(p.syncVersion);return {...p,deletedAt:null,lifeVersion:v,syncVersion:v}}))`);
 await run(b,'runSync()');await run(a,'runSync()');assert.equal(run(a,'all.length'),1);assert.equal(run(a,'all[0].id'),id);
 await run(a,'Vault.forget()');run(a,'Vault.lock()');assert.equal(await run(a,'Vault.autoUnlock()'),false);await run(a,"Vault.unlock('test-password')");assert.equal(await run(a,'(async()=> (await Vault.loadMeta()).length)()'),1);
 await run(a,'Vault.remember()');run(a,'Vault.lock()');assert.equal(await run(a,'Vault.autoUnlock()'),true);
 const zip=await run(a,"zipFiles([new File(['a'],'a.txt'),new File(['b'],'b.txt')])");fs.writeFileSync('/tmp/travel-test.zip',Buffer.from(await zip.arrayBuffer()));
 const html=read('index.html'),ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));for(const m of read('app.js').matchAll(/\$\('([^']+)'\)/g))assert(ids.has(m[1]),'missing HTML id '+m[1]);
 console.log('PASS: encrypted mock transport, two independent vaults, ID+GPS preserved, move/delete/restore sync, stale-write repair, local lock/remember, ZIP and control IDs');
})().catch(e=>{console.error(e);process.exit(1)});
