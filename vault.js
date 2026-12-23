'use strict';
// The public application never receives an account password. It unlocks only a local encrypted archive.
const Vault=(()=>{
 const enc=new TextEncoder(),dec=new TextDecoder();
 let db,key;
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const finish=t=>new Promise((resolve,reject)=>{t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||new Error('Transaction aborted'))});
 async function init(){if(db)return db; db=await new Promise((resolve,reject)=>{const r=indexedDB.open('TravelVault-v1',1);r.onupgradeneeded=()=>{for(const store of ['settings','meta','media','thumb'])r.result.createObjectStore(store)};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});return db}
 async function get(store,id){return request(db.transaction(store,'readonly').objectStore(store).get(id))}
 async function ids(store){return request(db.transaction(store,'readonly').objectStore(store).getAllKeys())}
 async function put(store,id,value){let t=db.transaction(store,'readwrite'),done=finish(t);t.objectStore(store).put(value,id);await done}
 async function derive(pass,salt){const material=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
 async function seal(bytes,aad){if(!key)throw new Error('Vault locked');const iv=crypto.getRandomValues(new Uint8Array(12));return {iv,data:await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad)},key,bytes)}}
 async function unseal(value,aad){if(!key)throw new Error('Vault locked');return crypto.subtle.decrypt({name:'AES-GCM',iv:value.iv,additionalData:enc.encode(aad)},key,value.data)}
 const sealJSON=(value,aad)=>seal(enc.encode(JSON.stringify(value)),aad);
 const unsealJSON=async(value,aad)=>JSON.parse(dec.decode(await unseal(value,aad)));
 async function config(){return get('settings','config')}
 async function create(pass,mode='password'){if(await config())throw Error('Vault exists');const salt=crypto.getRandomValues(new Uint8Array(16));key=await derive(pass,salt);const check=await sealJSON({check:'travel-vault-v1'},'check');await put('settings','config',{salt,check,mode});}
 async function unlock(pass,cfg){cfg=cfg||await config();if(!cfg)throw Error('No vault');key=await derive(pass,cfg.salt);try{const check=await unsealJSON(cfg.check,'check');if(check.check!=='travel-vault-v1')throw Error('Invalid vault')}catch(e){key=null;throw Error('Wrong password')}}
 async function remember(){if(!key)throw Error('Vault locked');await put('settings','remembered',key)}
 async function autoUnlock(){const cfg=await config(),saved=await get('settings','remembered');if(!cfg||!saved)return false;key=saved;try{return (await unsealJSON(cfg.check,'check')).check==='travel-vault-v1'}catch{key=null;return false}}
 async function forget(){const t=db.transaction('settings','readwrite'),done=finish(t);t.objectStore('settings').delete('remembered');await done}
 async function getSyncSecret(){const v=await get('settings','syncSecret');return v?unsealJSON(v,'syncSecret'):null}
 async function saveSyncSecret(secret){await put('settings','syncSecret',await sealJSON(secret,'syncSecret'))}
 async function getRecovery(){const v=await get('settings','recovery');return v?unsealJSON(v,'recovery'):null}
 async function saveRecovery(pass){await put('settings','recovery',await sealJSON(pass,'recovery'))}
 function lock(){key=null}
 async function savePhoto(meta,media,thumb){const id=meta.id;const values=await Promise.all([sealJSON(meta,'meta:'+id),seal(await media.arrayBuffer(),'media:'+id),seal(await thumb.arrayBuffer(),'thumb:'+id)]);let t=db.transaction(['meta','media','thumb'],'readwrite'),done=finish(t);for(const [i,s] of ['meta','media','thumb'].entries())t.objectStore(s).put(values[i],id);await done}
 async function saveMeta(meta){await put('meta',meta.id,await sealJSON(meta,'meta:'+meta.id))}
 async function saveMetas(items){const values=await Promise.all(items.map(async m=>[m.id,await sealJSON(m,'meta:'+m.id)]));const t=db.transaction('meta','readwrite'),done=finish(t);for(const [id,value] of values)t.objectStore('meta').put(value,id);await done}
 async function loadMeta(){const keys=await ids('meta');const items=[];for(let i=0;i<keys.length;i+=100){const chunk=keys.slice(i,i+100);items.push(...await Promise.all(chunk.map(async id=>unsealJSON(await get('meta',id),'meta:'+id))))}return items}
 async function photoBlob(meta,kind){const value=await get(kind,meta.id);return new Blob([await unseal(value,kind+':'+meta.id)],{type:kind==='thumb'?meta.thumbType:meta.mediaType})}
 async function getPrefs(){const value=await get('settings','prefs');return value?unsealJSON(value,'prefs'):{}}
 async function savePrefs(prefs){await put('settings','prefs',await sealJSON(prefs,'prefs'))}
 const b64=bytes=>{const a=new Uint8Array(bytes);let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)};
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const pack=v=>({iv:b64(v.iv),data:b64(v.data)});
 const unpack=v=>({iv:bytes(v.iv),data:bytes(v.data).buffer});
 async function* backupLines(){let cfg=await config();yield JSON.stringify({format:'travel-vault-v1',salt:b64(cfg.salt),check:pack(cfg.check),mode:cfg.mode||'password'})+'\n';const prefs=await get('settings','prefs');if(prefs)yield JSON.stringify({store:'settings',id:'prefs',value:pack(prefs)})+'\n';for(const id of await ids('meta'))for(const store of ['meta','media','thumb']){const value=await get(store,id);yield JSON.stringify({store,id,value:pack(value)})+'\n'}}
 async function* readLines(file){const reader=file.stream().getReader();let tail='';const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;tail+=decoder.decode(value,{stream:true});let cut;while((cut=tail.indexOf('\n'))>=0){const line=tail.slice(0,cut);tail=tail.slice(cut+1);if(line)yield line}}tail+=decoder.decode();if(tail.trim())yield tail}finally{reader.releaseLock()}}
 async function restore(file,pass,onProgress,allowEmpty=false){const existing=await config();if(existing&&(!allowEmpty||(await ids('meta')).length||await get('settings','syncSecret')||await get('settings','prefs')))throw Error('Existing vault');const lines=readLines(file);const first=await lines.next();if(first.done)throw Error('Empty backup');const h=JSON.parse(first.value);if(h.format!=='travel-vault-v1')throw Error('Invalid backup');const cfg={salt:bytes(h.salt),check:unpack(h.check),mode:h.mode==='pin'?'pin':'password'};await unlock(pass,cfg);if(existing){const t=db.transaction('settings','readwrite'),done=finish(t);t.objectStore('settings').clear();await done}let count=0;try{for await(const line of lines){const {store,id,value}=JSON.parse(line);if(!['settings','meta','media','thumb'].includes(store)||(store==='settings'&&id!=='prefs')||typeof id!=='string')throw Error('Invalid backup entry');const unpacked=unpack(value);await unseal(unpacked,store==='settings'?'prefs':store+':'+id);await put(store,id,unpacked);if(store==='meta')onProgress(++count)}for(const id of await ids('meta'))if(!(await get('media',id))||!(await get('thumb',id)))throw Error('Incomplete backup');await put('settings','config',cfg)}catch(error){let t=db.transaction(['settings','meta','media','thumb'],'readwrite'),done=finish(t);for(const store of ['settings','meta','media','thumb'])t.objectStore(store).clear();await done;lock();throw error}}
 return {init,config,create,unlock,lock,remember,autoUnlock,forget,getSyncSecret,saveSyncSecret,getRecovery,saveRecovery,savePhoto,saveMeta,saveMetas,loadMeta,photoBlob,getPrefs,savePrefs,backupLines,restore}
})();

