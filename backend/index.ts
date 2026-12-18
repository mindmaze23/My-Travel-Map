import { createClient } from "npm:@supabase/supabase-js@2.95.0";
const supa=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type,x-travel-token,apikey","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Cache-Control":"no-store"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
const hex=(a:ArrayBuffer)=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,"0")).join("");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const versionPattern=/^[0-9]{13}-[0-9a-f]{16}$/;
const bucket=supa.storage.from("travel-sync");
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 try{
  const token=req.headers.get("x-travel-token")||"";
  if(!/^[0-9a-f]{64}$/.test(token))return json({error:"unauthorized"},401);
  const hash=hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));
  const {data:album,error:authError}=await supa.from("travel_sync_albums").select("id").eq("token_hash",hash).maybeSingle();
  if(authError)throw authError;
  if(!album)return json({error:"unauthorized"},401);
  const q=new URL(req.url).searchParams,action=q.get("action");
  if(action==="list"&&req.method==="GET"){
   const cursor=q.get("after");let query=supa.from("travel_sync_photos").select("id,version,bytes").eq("album_id",album.id).order("id").limit(500);
   if(cursor){if(!uuid.test(cursor))return json({error:"bad id"},400);query=query.gt("id",cursor)}
   const {data,error}=await query;if(error)throw error;
   return json({items:data});
  }
  const id=q.get("id")||"",version=q.get("version")||"";
  if(!uuid.test(id)||!versionPattern.test(version))return json({error:"bad id/version"},400);
  const path=album.id+"/"+id+"/"+version;
  const {data:current,error:lookup}=await supa.from("travel_sync_photos").select("version,bytes").eq("album_id",album.id).eq("id",id).maybeSingle();
  if(lookup)throw lookup;
  if(action==="get"&&req.method==="GET"){
   if(current?.version!==version)return json({error:"changed"},409);
   const {data,error}=await bucket.download(path);if(error)throw error;
   return new Response(data,{headers:{...cors,"Content-Type":"application/octet-stream"}});
  }
  if(action==="put"&&req.method==="POST"){
   if(current&&current.version>=version)return json({status:"exists"});
   if(Number(req.headers.get("content-length"))>12582912)return json({error:"too_large"},413);
   const packet=await req.arrayBuffer();if(packet.byteLength<28||packet.byteLength>12582912)return json({error:"too_large"},413);
   const {error:write}=await bucket.upload(path,packet,{contentType:"application/octet-stream",upsert:false});
   if(write){const {data:exists}=await supa.from("travel_sync_photos").select("version").eq("album_id",album.id).eq("id",id).maybeSingle();if(exists?.version===version)return json({status:"exists"});throw write}
   const {data:result,error:commit}=await supa.rpc("travel_sync_commit",{p_album:album.id,p_id:id,p_version:version,p_bytes:packet.byteLength});
   if(commit){await bucket.remove([path]);throw commit}
   if(result.status!=="ok"){if(result.version!==version)await bucket.remove([path]);return json({status:result.status},result.status==="quota"?507:200)}
   if(result.previous)await bucket.remove([album.id+"/"+id+"/"+result.previous]);
   return json({status:"ok"});
  }
  return json({error:"not found"},404);
 }catch(e){console.error("travel sync error",e instanceof Error?e.message:"backend error");return json({error:"server error"},500)}
});
