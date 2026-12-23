'use strict';
const TravelSync=(()=>{
 const endpoint='https://boumijhnjstwjkooowvu.supabase.co/functions/v1/travel-sync';
 const apiKey='sb_publishable_irUAYZbpXQstRRQYNnISsA_enxH7U67';
 const enc=new TextEncoder(),dec=new TextDecoder();
 const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
 const digest=s=>crypto.subtle.digest('SHA-256',enc.encode(s));
 let lastTime=0;
 const version=(after='')=>{lastTime=Math.max(Date.now(),lastTime+1,(Number(String(after).slice(0,13))||0)+1);return String(lastTime).padStart(13,'0')+'-'+hex(crypto.getRandomValues(new Uint8Array(8)))};
 const prefsId='00000000-0000-4000-8000-000000000001';
 const validSecret=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 async function client(secret){
  if(!validSecret(secret))throw Error('קישור החיבור אינו תקין');
  const token=hex(await digest('travel-auth-v1:'+secret));
  const key=await crypto.subtle.importKey('raw',await digest('travel-encryption-v1:'+secret),{name:'AES-GCM'},false,['encrypt','decrypt']);
  async function req(action,params={},body){
   const url=new URL(endpoint);url.search=new URLSearchParams({action,...params}).toString();
   const response=await fetch(url,{method:body?'POST':'GET',headers:{'x-travel-token':token,apikey:apiKey,...(body?{'Content-Type':'application/octet-stream'}:{})},body,cache:'no-store',signal:AbortSignal.timeout?AbortSignal.timeout(60000):undefined});
   if(!response.ok){if(response.status===401)throw Error('קישור החיבור אינו מורשה');if(response.status===507)throw Error('האחסון החינמי מלא. התמונות נשארו במכשיר.');if(response.status===413)throw Error('הקובץ גדול מדי לסנכרון');throw Error('הסנכרון לא הושלם ('+response.status+')')}
   return response;
  }
  async function list(){let rows=[],after;for(;;){const r=await (await req('list',after?{after}:{})).json();rows.push(...r.items);if(r.items.length<500)return rows;after=r.items.at(-1).id}}
  const aad=(id,v)=>enc.encode('travel-sync-v1:'+id+':'+v);
  async function pack(id,v,metadata,media=new Blob(),thumb=new Blob()){
   let header=enc.encode(JSON.stringify(metadata)),raw=new Uint8Array(12+header.length+media.size+thumb.size),view=new DataView(raw.buffer);
   view.setUint32(0,header.length);view.setUint32(4,media.size);view.setUint32(8,thumb.size);
   raw.set(header,12);raw.set(new Uint8Array(await media.arrayBuffer()),12+header.length);raw.set(new Uint8Array(await thumb.arrayBuffer()),12+header.length+media.size);
   let iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id,v)},key,raw);
   return new Blob([iv,cipher],{type:'application/octet-stream'});
  }
  async function unpack(id,v,packet){const a=new Uint8Array(packet),raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:a.slice(0,12),additionalData:aad(id,v)},key,a.slice(12)),view=new DataView(raw),h=view.getUint32(0),m=view.getUint32(4),t=view.getUint32(8);
   if(12+h+m+t!==raw.byteLength)throw Error('Invalid encrypted packet');const meta=JSON.parse(dec.decode(raw.slice(12,12+h)));return{meta,media:new Blob([raw.slice(12+h,12+h+m)],{type:meta.mediaType}),thumb:new Blob([raw.slice(12+h+m)],{type:meta.thumbType})}}
  return {list,async put(id,v,metadata,media,thumb){const body=await pack(id,v,metadata,media,thumb);return (await (await req('put',{id,version:v},body)).json()).status},async get(row){return unpack(row.id,row.version,await (await req('get',{id:row.id,version:row.version})).arrayBuffer())}};
 }
 return {client,validSecret,version,prefsId};
})();

