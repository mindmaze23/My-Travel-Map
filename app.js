'use strict';
const $=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('he-IL');
const status=(id,s)=>$(id).textContent=s;
const el=(tag,text,cls)=>{let x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const btn=(text,action,cls='outline')=>{let b=el('button',text,cls);b.type='button';b.onclick=action;return b};
const valid=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180&&!(a===0&&b===0);
const located=p=>valid(p.lat,p.lon);
const dateLabel=p=>p.date&&Number.isFinite(Date.parse(p.date))?new Date(p.date).toLocaleString('he-IL',{dateStyle:'medium',timeStyle:'short'}):'תאריך לא ידוע';
const sources={exif:'GPS מקורי',takeout:'Google Takeout',live:'GPS בזמן הצילום',manual:'שיוך ידני',library:'מיקום מאלבום Google'};
let all=[],deleted=[],voices=[],prefs={playlists:[]},selected=new Set(),area=null,page=0,importing=false,stop=false,busy=false,unlocked=false,restoring=null,viewToken=0,pin=null,assignMode=false,albumURLs=[],viewerURL=null,viewItems=[],viewIndex=0,viewerTimer=null,playing=false,viewerSeconds=5,playlist=[],map,markerLayer,liveMarker,tileLayer,worldLayer;
const pageSize=40;
let activeTrip='',uploadMode='new',noticeTimer=null;
let pairPending=new URLSearchParams(location.hash.slice(1)).get('pair'),syncSecret=null,syncing=false,syncTimer=null,tripURLs=[],tripToken=0;
// Keep pairing fragment until it is successfully stored; never send it to the server.
function notify(text){clearTimeout(noticeTimer);status('notice',text);$('notice').hidden=!text;if(text)noticeTimer=setTimeout(()=>{$('notice').hidden=true},18000)}
function showView(id,scroll=true){
 for(const view of document.querySelectorAll('.view'))view.hidden=view.id!==id;
 for(const b of document.querySelectorAll('[data-nav]')){const active=b.dataset.nav===id;b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false')}
 $('settingsOpen').classList.toggle('settings-active',id==='syncView');
 if(id==='mapView'&&map)requestAnimationFrame(()=>{map.invalidateSize();drawMap();fitMap()});
 if(id==='photosView')renderAlbum();
 if(id==='tripsView')renderTripCards();
 if(id==='syncView'){renderTrash();renderOrphanVoices()}
 if(scroll)window.scrollTo({top:0,behavior:'auto'});
}
function cancelAssignment(){assignMode=false;pin=null;$('mapCancelAssign').hidden=true;status('mapStatus','לחץ על סימון במפה כדי לפתוח תמונות מהמקום.')}
for(const b of document.querySelectorAll('[data-nav]'))b.onclick=()=>{cancelAssignment();if(b.dataset.nav==='photosView')chooseTrip('');else{if(b.dataset.nav==='mapView')$('filterTrip').value='';showView(b.dataset.nav)}};
function chooseTrip(name,scroll=true){activeTrip=name||'';$('albumTrip').value=activeTrip;area=null;page=0;selected.clear();cancelAssignment();$('locationFilter').value='all';$('search').value='';showView('photosView',scroll)}
$('albumTrip').onchange=()=>chooseTrip($('albumTrip').value,false);
$('backTrips').onclick=()=>showView('tripsView');
$('settingsOpen').onclick=()=>showView('syncView');
$('settingsBack').onclick=()=>showView('tripsView');
$('emptyConnect').onclick=()=>showView('syncView');
$('albumMap').onclick=()=>{$('filterTrip').value=activeTrip;cancelAssignment();showView('mapView')};
function renderTripCards(){
 if($('tripsView').hidden)return;
 let token=++tripToken;for(const url of tripURLs)URL.revokeObjectURL(url);tripURLs=[];
 const groups=new Map();for(const p of all){let a=groups.get(p.trip);if(!a)groups.set(p.trip,a=[]);a.push(p)}
 const cards=[];
 for(const [name,photos] of [...groups].sort((a,b)=>a[0].localeCompare(b[0],'he'))){
 const card=el('article',undefined,'trip-card'),b=btn('',()=>chooseTrip(name),'trip-cover'),placeholder=el('span','▧','trip-placeholder'),copy=el('span',undefined,'trip-copy');
 const year=photos.map(p=>p.date?.slice(0,4)).filter(Boolean).sort().at(-1);
 copy.append(el('strong',name),el('span',fmt(photos.length)+' תמונות'+(year?' · '+year:''),'trip-meta'));
 b.setAttribute('aria-label','פתח אלבום '+name);b.append(placeholder,copy);
 const actions=el('div',undefined,'trip-actions');actions.append(btn('＋ הוסף תמונות',()=>openUpload(name),'outline'),btn('▶ מצגת',()=>openViewer(sorted(photos),0,true,Number($('seconds').value)),'outline'));
 actions.append(btn(voiceLabel('album',name),()=>openVoice('album',name,name),'voice-button'));actions.append(btn('שתף טיול',()=>prepareShare(photos,name)),btn('מחק טיול',()=>deletePhotos(photos,name),'danger'));card.append(b,actions);cards.push(card);
 const cover=photos.find(p=>!p.unsupported);if(cover)(async()=>{try{const blob=await Vault.photoBlob(cover,'thumb');if(token!==tripToken||!blob.size)return;const img=el('img');img.alt='';const url=URL.createObjectURL(blob);tripURLs.push(url);img.src=url;placeholder.replaceWith(img)}catch{}})()
 }
 $('tripCards').replaceChildren(...cards);$('emptyTrips').hidden=cards.length>0;$('tripHint').hidden=!cards.length;$('emptyConnect').hidden=!!syncSecret;
}

const sorted=items=>[...items].sort((a,b)=>String(a.date||'9999').localeCompare(String(b.date||'9999'))||String(a.name||'').localeCompare(String(b.name||'')));
function geo(){return new Promise((resolve,reject)=>{if(!navigator.geolocation)return reject(Error('GPS אינו זמין'));navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy}),reject,{enableHighAccuracy:true,maximumAge:0,timeout:20000})})}
async function init(){
 try{if(!window.isSecureContext||!crypto.subtle)throw Error('יש לפתוח דרך HTTPS');await Vault.init();
 if(await Vault.autoUnlock()){await enterApp();return}
 if(!await Vault.config()){
  const pass=Array.from(crypto.getRandomValues(new Uint8Array(18)),x=>x.toString(16).padStart(2,'0')).join('');
  await Vault.create(pass,'password');await Vault.saveRecovery(pass);await Vault.remember();await enterApp();return
 }
 await lockUI();
 }catch(e){console.error(e);$('login').hidden=false;status('loginStatus','לא ניתן לפתוח אלבום במכשיר: '+e.message);$('openVault').disabled=true}
}
async function lockUI(){
 unlocked=false;shareToken++;shareFiles=[];for(const id of ['shareDialog','moveDialog','locationDialog'])if($(id).open)$(id).close();viewToken++;stopViewer();if($('viewer').open)$('viewer').close();if($('pinDialog').open)$('pinDialog').close();
 for(const url of albumURLs)URL.revokeObjectURL(url);albumURLs=[];if(viewerURL)URL.revokeObjectURL(viewerURL);viewerURL=null;
 all=[];deleted=[];voices=[];syncSecret=null;clearTimeout(syncTimer);tripToken++;for(const url of tripURLs)URL.revokeObjectURL(url);tripURLs=[];$('tripCards').replaceChildren();$('trashList').replaceChildren();$('settingsOpen').hidden=true;selected.clear();area=null;playlist=[];prefs={playlists:[]};if(markerLayer)markerLayer.clearLayers();if(liveMarker){liveMarker.remove();liveMarker=null}if(tileLayer&&map)map.removeLayer(tileLayer);if(map)map.setView([15,10],2);
 $('detailMap').checked=false;$('mapStatus').textContent='לחץ על נקודה במפה להצגת התמונות באזור.';$('locateStatus').textContent='';$('gallery').replaceChildren();$('playlistTrips').replaceChildren();$('savedPlaylists').replaceChildren();$('filterTrip').replaceChildren(new Option('כל הטיולים',''));$('tripNames').replaceChildren();$('trip').value='';$('search').value='';$('playlistName').value='';$('viewerInfo').textContent='';$('viewerImg').removeAttribute('src');$('importStatus').textContent='';$('storageStatus').textContent='';$('total').textContent='0';$('pinnedCount').textContent='0';$('tripsCount').textContent='0';
 Vault.lock();$('app').hidden=true;$('lock').hidden=true;$('login').hidden=false;$('password').value='';$('confirmPassword').value='';if($('uploadPanel').open)$('uploadPanel').close();restoring=null;
 const cfg=await Vault.config();const exists=!!cfg;
 $('loginTitle').textContent=exists?'כניסה אחרונה לאלבום':'פתיחת האלבום';
 $('authModeWrap').hidden=true;$('authMode').value=exists?(cfg.mode==='pin'?'pin':'password'):'pin';setAuthMode($('authMode').value,exists);
 if(exists)status('loginHint','הזן את הקוד או הסיסמה הקיימים פעם אחת. המכשיר יזכור את הכניסה.');
 $('confirmWrap').hidden=exists;$('confirmPassword').required=!exists;$('restoreWrap').hidden=exists;$('openVault').textContent=exists?'Log in · כניסה לאלבום':'יצירת אלבום';status('loginStatus','');
}
function setAuthMode(mode,exists=false){const pin=mode==='pin';for(const id of ['password','confirmPassword']){const input=$(id);input.inputMode=pin?'numeric':'text';input.maxLength=pin?6:128;input.placeholder=pin?'6 ספרות':'סיסמה';}status('passwordLabel',pin?'קוד לאלבום':'סיסמה לאלבום');status('confirmLabel',pin?'הקלד שוב את הקוד':'הקלד שוב את הסיסמה');status('loginHint',exists?(pin?'הזן את הקוד בן 6 הספרות.':'הזן את סיסמת האלבום במכשיר הזה.'):(pin?'בחר קוד בן 6 ספרות. שמור אותו כדי שתוכל לשחזר את האלבום. קוד קצר פחות בטוח מסיסמה ארוכה.':'בחר סיסמה של 8 תווים לפחות. בלי הסיסמה אי אפשר לשחזר את התמונות.'));}
$('authMode').onchange=()=>{$('password').value='';$('confirmPassword').value='';setAuthMode($('authMode').value);};
$('restore').onchange=()=>{restoring=$('restore').files[0]||null;$('restore').value='';if(restoring){$('authModeWrap').hidden=true;setAuthMode('password',true);$('confirmWrap').hidden=true;$('confirmPassword').required=false;$('loginHint').textContent='הזן את הסיסמה של קובץ הגיבוי.';$('openVault').textContent='שחזר אלבום';status('loginStatus','נבחר גיבוי מוצפן: '+restoring.name)}};
$('loginForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;$('openVault').disabled=true;status('loginStatus','פותח את האלבום…');let pass=$('password').value;
 try{if(restoring)await Vault.restore(restoring,pass,n=>status('loginStatus','שוחזרו '+fmt(n)+' תמונות…'));else if(await Vault.config())await Vault.unlock(pass);else{const mode=$('authMode').value; if(mode==='pin'&&!/^\d{6}$/.test(pass))throw Error('יש להקליד בדיוק 6 ספרות');if(mode==='password'&&pass.length<8)throw Error('בחר סיסמה של 8 תווים לפחות');if(pass!==$('confirmPassword').value)throw Error('הקוד או הסיסמה אינם זהים');await Vault.create(pass,mode)}await Vault.remember();await enterApp();
 }catch(e){Vault.lock();status('loginStatus',e.message==='Wrong password'?'סיסמה שגויה. נסה שוב.':('לא ניתן לפתוח: '+e.message))}finally{pass='';busy=false;$('openVault').disabled=false}};
async function enterApp(){
 const records=await Vault.loadMeta();all=[];deleted=[];voices=[];replaceRecords(records);prefs={playlists:[],...(await Vault.getPrefs())};playlist=[...(prefs.activePlaylist||[])];$('seconds').value=String(prefs.seconds||5);unlocked=true;$('password').value='';$('confirmPassword').value='';$('login').hidden=true;$('app').hidden=false;$('lock').hidden=true;$('settingsOpen').hidden=false;initMap();activeTrip='';area=null;selected.clear();page=0;syncSecret=await Vault.getSyncSecret();showView('tripsView',false);refresh();storageInfo();syncUI();renderTripCards();
 if(pairPending){const key=pairPending;pairPending=null;await connectSync(key)}else if(syncSecret)scheduleSync(100);
}
async function logout(){if(importing||busy||syncing){notify('המתן לסיום הפעולה או הסנכרון');return}busy=true;try{const recovery=await Vault.getRecovery();if(!confirm(recovery?'לפני יציאה, שמור את קוד הכניסה הבא במקום בטוח: '+recovery+'\nלצאת מהאלבום?':'לצאת מהאלבום? התמונות יישארו במכשיר.'))return;await Vault.forget();await lockUI()}catch{notify('היציאה לא הושלמה')}finally{busy=false}}
$('lock').onclick=$('logout').onclick=logout;
$('loginSettings').onclick=()=>{if(syncSecret){notify('כבר מחובר. ניתן לצאת באמצעות Log out.');return}$('pairInput').focus();$('pairInput').scrollIntoView({block:'center'})};

function resolveUploadTrip(){
 if(uploadMode==='existing')return $('existingTrip').value;
 const name=$('trip').value.trim().normalize('NFC');return tripNames().find(n=>n.normalize('NFC').toLocaleLowerCase('he')===name.toLocaleLowerCase('he'))||name
}
function setUploadMode(mode){
 uploadMode=mode==='existing'&&tripNames().length?'existing':'new';
 $('uploadExisting').classList.toggle('active',uploadMode==='existing');$('uploadNew').classList.toggle('active',uploadMode==='new');
 $('uploadExisting').setAttribute('aria-pressed',String(uploadMode==='existing'));$('uploadNew').setAttribute('aria-pressed',String(uploadMode==='new'));
 $('existingWrap').hidden=uploadMode!=='existing';$('newWrap').hidden=uploadMode!=='new';status('importStatus','');
}
function openUpload(name='',forceNew=false){
 if(!unlocked||importing)return;
 const names=tripNames();$('existingTrip').replaceChildren(new Option('בחר אלבום…',''),...names.map(n=>new Option(n,n)));
 $('uploadExisting').disabled=!names.length;$('trip').value='';
 $('existingTrip').value=names.includes(name)?name:(names.length===1?names[0]:'');
 setUploadMode(forceNew||!names.length?'new':'existing');$('uploadPanel').showModal();
}
function openPicker(id){if(importing)return;const trip=resolveUploadTrip();if(!trip){status('importStatus',uploadMode==='new'?'תחילה הזן שם לאלבום החדש.':'תחילה בחר אלבום קיים.');$(uploadMode==='new'?'trip':'existingTrip').focus();return}$(id).click()}
$('uploadOpen').onclick=()=>openUpload($('photosView').hidden?'':activeTrip);
$('newTrip').onclick=()=>openUpload('',true);$('emptyAdd').onclick=()=>openUpload('',true);
$('addToAlbum').onclick=$('emptyPhotosAdd').onclick=()=>openUpload(activeTrip);
$('uploadExisting').onclick=()=>setUploadMode('existing');$('uploadNew').onclick=()=>setUploadMode('new');
$('closeUpload').onclick=()=>{if(!importing)$('uploadPanel').close()};
$('uploadPanel').addEventListener('cancel',e=>{if(importing)e.preventDefault()});
for(const [button,input] of [['choosePhotos','photos'],['chooseCamera','camera'],['chooseFiles','files'],['chooseFolder','folder']])$(button).onclick=()=>openPicker(input);
function initMap(){
 if(map)return;
 map=L.map('map',{scrollWheelZoom:true,preferCanvas:true,maxZoom:14}).setView([15,10],2);
 map.attributionControl.setPrefix(false);map.attributionControl.addAttribution('Natural Earth');
 markerLayer=L.layerGroup().addTo(map);
 fetch('world.json').then(r=>r.json()).then(world=>{worldLayer=L.geoJSON(world,{interactive:false,style:{color:'#789487',weight:1.1,fillColor:'#d7e2ce',fillOpacity:1}});worldLayer.addTo(map).bringToBack()}).catch(()=>status('mapStatus','רקע מפת העולם לא נטען.'));
 map.on('zoomend moveend',()=>{if(unlocked)drawMap()});
 map.on('click',e=>{if(assignMode){pin={lat:e.latlng.lat,lon:e.latlng.lng};status('pinCoordinates','מיקום: '+pin.lat.toFixed(4)+', '+pin.lon.toFixed(4));$('placeName').value='';$('pinDialog').showModal()}});
 tileLayer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
 tileLayer.on('load',()=>{if($('detailMap').checked&&worldLayer&&map.hasLayer(worldLayer))map.removeLayer(worldLayer)});
 tileLayer.on('tileerror',()=>{if(worldLayer&&!map.hasLayer(worldLayer))worldLayer.addTo(map).bringToBack()});
 $('detailMap').onchange=()=>{if($('detailMap').checked){tileLayer.addTo(map);tileLayer.bringToBack()}else{map.removeLayer(tileLayer);if(worldLayer&&!map.hasLayer(worldLayer))worldLayer.addTo(map).bringToBack()}};
}
function tripNames(){return [...new Set(all.map(a=>a.trip))].sort((a,b)=>a.localeCompare(b,'he'))}
function mapPhotos(){const value=$('filterTrip').value;return value?all.filter(p=>p.trip===value):all}
function albumPhotos(){return activeTrip?all.filter(p=>p.trip===activeTrip):all}
function drawMap(){if(!map||!unlocked||$('mapView').hidden)return;markerLayer.clearLayers();const groups=new Map();const zoom=map.getZoom();for(const p of mapPhotos()){if(!located(p))continue;const point=map.project([p.lat,p.lon],zoom),k=Math.floor(point.x/58)+':'+Math.floor(point.y/58);let g=groups.get(k);if(!g)groups.set(k,g={lat:0,lon:0,items:[]});g.items.push(p);g.lat+=p.lat;g.lon+=p.lon}
 for(const g of groups.values()){const n=g.items.length;const icon=L.divIcon({className:n>1?'cluster':'map-pin',html:String(n),iconSize:[44,44],iconAnchor:[22,22]});L.marker([g.lat/n,g.lon/n],{icon,title:n+' תמונות',keyboard:true}).addTo(markerLayer).on('click',()=>{if(assignMode){pin={lat:g.lat/n,lon:g.lon/n};status('pinCoordinates',pin.lat.toFixed(4)+', '+pin.lon.toFixed(4));$('placeName').value='';$('pinDialog').showModal();return}activeTrip=$('filterTrip').value;area=new Set(g.items.map(p=>p.id));page=0;selected.clear();$('albumTrip').value=activeTrip;$('search').value='';$('locationFilter').value='all';status('mapStatus',fmt(n)+' תמונות באזור שנבחר');showView('photosView')})}
}
function fitMap(){const pts=mapPhotos().filter(located).map(p=>[p.lat,p.lon]);if(pts.length===1)map.setView(pts[0],$('detailMap').checked?9:4);else if(pts.length>1)map.fitBounds(pts,{maxZoom:$('detailMap').checked?9:5,padding:[35,35]});else if(liveMarker)map.setView(liveMarker.getLatLng(),$('detailMap').checked?9:4);else map.setView([15,10],2)}
$('fit').onclick=()=>{fitMap()};
$('locate').onclick=async()=>{if(!unlocked)return;$('locate').disabled=true;status('locateStatus','ממתינים למיקום…');try{let p=await geo();if(!unlocked)return;if(liveMarker)liveMarker.remove();liveMarker=L.circleMarker([p.lat,p.lon],{radius:10,color:'white',weight:3,fillColor:'#0875cf',fillOpacity:1}).addTo(map).bindTooltip('המיקום שלי');map.setView([p.lat,p.lon],10);status('locateStatus','המיקום התקבל, דיוק משוער '+Math.round(p.accuracy)+' מטר.')}catch{if(unlocked)status('locateStatus','לא התקבל מיקום. ודא שהרשאת מיקום ניתנה.')}finally{$('locate').disabled=false}};
function refresh(){
 $('restoreNewLabel').hidden=!!syncSecret||!!(all.length+deleted.length+voices.length)||!!prefs.syncVersion;
 const t=$('filterTrip').value,names=tripNames();if(activeTrip&&!names.includes(activeTrip))activeTrip='';
 $('filterTrip').replaceChildren(new Option('כל הטיולים',''),...names.map(n=>new Option(n,n)));$('filterTrip').value=names.includes(t)?t:'';
 $('albumTrip').replaceChildren(new Option('כל הטיולים',''),...names.map(n=>new Option(n,n)));$('albumTrip').value=activeTrip;
 status('total',fmt(all.length));status('tripsCount',fmt(names.length));status('pinnedCount',fmt(all.filter(located).length));
 drawMap();renderAlbum();renderPlaylists();renderTripCards();renderTrash();renderOrphanVoices();if($('viewer').open&&viewItems[viewIndex])$('viewerVoice').textContent=voiceLabel('photo',viewItems[viewIndex].id)
}
function filtered(){const q=$('search').value.trim().toLocaleLowerCase('he'),f=$('locationFilter').value;return sorted(albumPhotos().filter(p=>(!area||area.has(p.id))&&(f==='all'||(f==='located'?located(p):!located(p)))&&(!q||[p.trip,p.name,p.place,p.date,dateLabel(p)].some(s=>String(s||'').toLocaleLowerCase('he').includes(q)))))}
function selectUI(){for(const id of selected)if(!all.some(p=>p.id===id))selected.delete(id);status('selectedCount',fmt(selected.size)+' תמונות נבחרו');$('selectionBar').hidden=selected.size===0;if(!selected.size)assignMode=false}
function renderAlbum(){
 if($('photosView').hidden)return;
 const token=++viewToken;for(const url of albumURLs)URL.revokeObjectURL(url);albumURLs=[];
 const list=filtered(),pages=Math.max(1,Math.ceil(list.length/pageSize));page=Math.min(page,pages-1);const entries=list.slice(page*pageSize,(page+1)*pageSize);
 $('albumVoice').hidden=!activeTrip;$('albumVoice').textContent=voiceLabel('album',activeTrip);
 status('albumTitle',area?'תמונות מהמקום הנבחר':activeTrip||'כל התמונות');
 status('albumStatus',fmt(list.length)+' תמונות'+(list.length?' · '+fmt(list.filter(located).length)+' עם מיקום':''));
 $('addToAlbum').textContent=activeTrip?'＋ הוסף לאלבום':'＋ הוספת תמונות';
 $('clearArea').hidden=!area;status('pageInfo','עמוד '+(page+1)+' מתוך '+pages);$('pagePrev').disabled=page===0;$('pageNext').disabled=page+1>=pages;$('pager').hidden=pages<=1;
 $('playSingle').disabled=!list.length;$('albumMap').disabled=!albumPhotos().some(located);$('selectPage').disabled=!entries.length;
 $('emptyPhotos').hidden=!!list.length;const hasPhotos=albumPhotos().length>0;status('emptyPhotoTitle',hasPhotos?'לא נמצאו תמונות בסינון הזה':'אין כאן תמונות עדיין');status('emptyPhotoText',hasPhotos?'אפשר לשנות את הסינון או להציג את כל התמונות.':'לחץ על הוספת תמונות ובחר את התמונות שלך.');$('resetFilters').hidden=!hasPhotos;$('emptyPhotosAdd').hidden=hasPhotos;
 const cards=entries.map((p,i)=>{
 const card=el('article',undefined,'photo'+(selected.has(p.id)?' selected':''));
 const open=btn('',()=>openViewer(list,page*pageSize+i,false),'photoOpen');open.setAttribute('aria-label','פתח '+p.name);
 const img=el('img');img.alt=p.name;open.append(img);
 const select=el('input');select.type='checkbox';select.checked=selected.has(p.id);select.setAttribute('aria-label','בחר '+p.name);
 select.onchange=()=>{if(select.checked)selected.add(p.id);else selected.delete(p.id);card.classList.toggle('selected',select.checked);selectUI()};
 const detail=el('div',undefined,'details');detail.append(el('strong',activeTrip?(p.place||p.name):p.trip),el('small',dateLabel(p)),el('small',located(p)?(p.place||''):'ללא מיקום'));
 const edit=btn(located(p)?'📍 מיקום':'📍 הוסף מקום',()=>located(p)?showLocation(p):editLocation(p),'photo-place');
 card.append(open,select,detail,edit,btn('שתף',()=>prepareShare([p],p.name),'photo-place'));
 (async()=>{try{const blob=await Vault.photoBlob(p,'thumb');if(token!==viewToken||!unlocked)return;if(!blob.size){open.textContent='תצוגה לא זמינה';return}const url=URL.createObjectURL(blob);albumURLs.push(url);img.src=url;img.onerror=()=>{open.textContent='תצוגה לא זמינה'}}catch{if(token===viewToken)open.textContent='התמונה לא נטענה'}})();
 return card});
 $('gallery').replaceChildren(...cards);selectUI()
}
$('filterTrip').onchange=()=>{if(!$('mapView').hidden){drawMap();fitMap()}};
$('locationFilter').onchange=()=>{page=0;selected.clear();renderAlbum()};
$('search').oninput=()=>{page=0;selected.clear();renderAlbum()};
$('clearArea').onclick=$('resetFilters').onclick=()=>{area=null;page=0;$('locationFilter').value='all';$('search').value='';renderAlbum()};
$('pagePrev').onclick=()=>{page--;renderAlbum()};$('pageNext').onclick=()=>{page++;renderAlbum()};
$('selectPage').onclick=()=>{for(const p of filtered().slice(page*pageSize,(page+1)*pageSize))selected.add(p.id);renderAlbum()};
$('clearSelection').onclick=()=>{selected.clear();renderAlbum()};
function startAssignment(){if(!selected.size)return;assignMode=true;pin=null;$('filterTrip').value=activeTrip;$('mapCancelAssign').hidden=false;status('mapStatus','לחץ במפה על מקום הצילום של '+fmt(selected.size)+' התמונות שנבחרו.');showView('mapView')}
$('assign').onclick=startAssignment;
$('mapCancelAssign').onclick=()=>{cancelAssignment();showView('photosView')};
$('cancelPin').onclick=()=>{$('pinDialog').close();cancelAssignment();showView('photosView')};
$('pinDialog').addEventListener('cancel',()=>{cancelAssignment();showView('photosView')});
$('savePin').onclick=async()=>{if(!pin||!canEdit())return;busy=true;$('savePin').disabled=true;let count=0;try{for(const p of all.filter(p=>selected.has(p.id))){const revised={...p,lat:pin.lat,lon:pin.lon,source:'manual',place:$('placeName').value.trim(),syncVersion:TravelSync.version(p.syncVersion)};await Vault.saveMeta(revised);Object.assign(p,revised);count++}selected.clear();$('pinDialog').close();cancelAssignment();area=null;refresh();showView('photosView');notify('✓ נשמר מיקום ל־'+fmt(count)+' תמונות');scheduleSync()}catch{status('pinCoordinates','השמירה נעצרה לאחר '+count+' תמונות. בדוק מקום פנוי במכשיר.')}finally{busy=false;$('savePin').disabled=false}};
function normalizeTitle(n){return n.normalize('NFC').toLowerCase()}
const imgfile=f=>f.type.startsWith('image/')||/\.(avif|gif|heic|heif|jpe?g|png|tiff?|webp|bmp)$/i.test(f.name);
const pathOf=f=>f.webkitRelativePath||f.name;
const folderOf=s=>s.slice(0,Math.max(0,s.lastIndexOf('/')+1));
async function loadSidecars(files){const exact=new Map(),titles=new Map();for(const f of files.filter(f=>/\.json$/i.test(f.name))){try{let data=JSON.parse(await f.text());if(!data.title&&!data.geoData&&!data.geoDataExif&&!data.photoTakenTime)continue;const path=pathOf(f);for(const nm of [path.replace(/\.supplemental-metadata\.json$/i,''),path.replace(/\.json$/i,'')]){const key=normalizeTitle(nm);if(!exact.has(key))exact.set(key,data)}if(data.title){const title=normalizeTitle(data.title),key=normalizeTitle(folderOf(path)+data.title);if(!exact.has(key))exact.set(key,data);let a=titles.get(title)||[];a.push(data);titles.set(title,a)}}catch{}}
 return f=>{let data=exact.get(normalizeTitle(pathOf(f)));if(data)return data;const list=titles.get(normalizeTitle(f.name));return list?.length===1?list[0]:null}}
function timeISO(value){if(value instanceof Date&&Number.isFinite(value.valueOf()))return value.toISOString();if(typeof value==='string'&&value){let d=new Date(value);if(Number.isFinite(d.valueOf()))return d.toISOString()}return null}
function sideDate(data){const t=Number(data?.photoTakenTime?.timestamp);return Number.isFinite(t)&&t>0?timeISO(new Date(t*1000)):null}
async function readMetadata(file,side){let p={lat:null,lon:null,date:null,source:null};try{let m=await exifr.parse(file,{tiff:true,ifd0:true,exif:true,gps:true,xmp:true,iptc:false,icc:false,ifd1:false,interop:false,silentErrors:true});p.date=timeISO(m?.DateTimeOriginal)||timeISO(m?.CreateDate);if(valid(m?.latitude,m?.longitude)){p.lat=m.latitude;p.lon=m.longitude;p.source='exif'}else{let g=await exifr.gps(file);if(valid(g?.latitude,g?.longitude)){p.lat=g.latitude;p.lon=g.longitude;p.source='exif'}}}catch{}
 if(!p.date)p.date=sideDate(side);if(!located(p))for(const [g,src] of [[side?.geoDataExif,'takeout'],[side?.geoData,'library']]){if(valid(g?.latitude,g?.longitude)){p.lat=g.latitude;p.lon=g.longitude;p.source=src;break}}return p}
function canvasBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Image encoding failed')),'image/jpeg',.86))}
async function imageCopies(file,original){let url=URL.createObjectURL(file),im=new Image();try{await new Promise((resolve,reject)=>{im.onload=resolve;im.onerror=reject;im.src=url});async function resize(max){const ratio=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.naturalWidth*ratio));c.height=Math.max(1,Math.round(im.naturalHeight*ratio));const ctx=c.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);return canvasBlob(c)}const thumb=await resize(320),media=original?file:await resize(1920);return{media,thumb,unsupported:false}}catch{return{media:file,thumb:new Blob([],{type:'image/jpeg'}),unsupported:true}}finally{URL.revokeObjectURL(url)}}
async function fingerprint(file){const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')}
async function ingest(files,camera=false){if(!unlocked||!files.length)return;if(!canEdit()){status('importStatus','המתן לסיום הסנכרון ובחר שוב את התמונות.');return;}const trip=resolveUploadTrip();if(!trip){status('importStatus','יש לבחור אלבום או להזין שם לאלבום חדש.');return}const images=files.filter(imgfile);if(!images.length){status('importStatus','לא נמצאו תמונות. בחר תמונות וקובצי JSON ביחד.');return}importing=true;stop=false;$('lock').disabled=true;$('closeUpload').disabled=true;for(const id of ['uploadExisting','uploadNew','existingTrip','trip','choosePhotos','chooseCamera','chooseFiles','chooseFolder'])$(id).disabled=true;$('stopImport').hidden=false;$('progress').hidden=false;$('progress').max=images.length;$('progress').value=0;for(const id of ['camera','photos','files','folder'])$(id).disabled=true;let count=0,locatedCount=0,skipped=0,failed=0,unsupported=0,live=null;
 try{if(camera&&confirm('האם צילמת את התמונה ממש עכשיו, במקום שבו אתה נמצא?')){status('importStatus','מקבלים את ה־GPS של מקום הצילום…');try{live=await geo();if(!valid(live.lat,live.lon))live=null}catch{status('importStatus','לא התקבל GPS. אפשר לשייך מיקום ידנית.')}}const sidecar=await loadSidecars(files),existing=new Set(all.filter(p=>p.trip===trip).map(p=>p.hash));for(const [i,file] of images.entries()){if(stop)break;status('importStatus','מייבא '+fmt(i+1)+' מתוך '+fmt(images.length)+' תמונות…');try{let hash=await fingerprint(file);if(existing.has(hash)){skipped++;continue}const m=await readMetadata(file,sidecar(file));if(camera&&live&&!located(m)){m.lat=live.lat;m.lon=live.lon;m.source='live';m.accuracy=live.accuracy;m.date=m.date||new Date().toISOString()}const {media,thumb,unsupported:bad}=await imageCopies(file,$('original').checked);const meta={id:crypto.randomUUID(),name:file.name,trip,hash,...m,place:'',mediaType:media.type||'application/octet-stream',thumbType:thumb.type,unsupported:bad,originalSize:file.size,storedSize:media.size+thumb.size,syncVersion:TravelSync.version()};await Vault.savePhoto(meta,media,thumb);all.push(meta);existing.add(hash);count++;if(located(meta))locatedCount++;if(bad)unsupported++}catch(error){failed++;if(error?.name==='QuotaExceededError'){stop=true;status('storageStatus','אין מספיק מקום באחסון הדפדפן. התמונות שהושלמו נשמרו.')}}finally{$('progress').value=i+1}if(i%15===14)await new Promise(r=>setTimeout(r,0))}}
 finally{
 importing=false;$('lock').disabled=false;$('closeUpload').disabled=false;$('stopImport').hidden=true;$('progress').hidden=true;
 for(const id of ['camera','photos','files','folder','uploadNew','existingTrip','trip','choosePhotos','chooseCamera','chooseFiles','chooseFolder'])$(id).disabled=false;$('uploadExisting').disabled=!tripNames().length;
 const message='נוספו '+fmt(count)+' תמונות לאלבום '+trip+' · '+fmt(locatedCount)+' עם מיקום.'+(skipped?' '+fmt(skipped)+' כפולות דולגו.':'')+(failed?' '+fmt(failed)+' לא נשמרו.':'')+(unsupported?' '+fmt(unsupported)+' נשמרו אך אינן ניתנות לתצוגה.':'')+(stop?' הייבוא נעצר.':'');
 status('importStatus',message);refresh();storageInfo();scheduleSync();
 if(count||skipped){$('uploadPanel').close();chooseTrip(trip);notify('✓ '+message+(count>locatedCount?' לתמונות ללא מיקום: לחץ על "הוסף מקום".':''))}
 }}

for(const id of ['camera','photos','files','folder'])$(id).onchange=e=>{let files=[...e.target.files];e.target.value='';ingest(files,id==='camera')};$('stopImport').onclick=()=>{stop=true;status('importStatus','עוצר לאחר התמונה הנוכחית…')};
function storePrefs(){prefs.syncVersion=TravelSync.version(prefs.syncVersion);scheduleSync();prefs.activePlaylist=[...playlist];prefs.seconds=Number($('seconds').value);return Vault.savePrefs(prefs).catch(()=>status('playlistStatus','לא ניתן לשמור את רשימת ההקרנה.'))}
function renderPlaylists(){const names=tripNames();playlist=playlist.filter(n=>names.includes(n));$('playlistTrips').replaceChildren(...names.map(n=>{const index=playlist.indexOf(n),b=btn((index>=0?(index+1)+'. ':'')+n+' ('+fmt(all.filter(p=>p.trip===n).length)+')',()=>{if(!canEdit())return;let i=playlist.indexOf(n);if(i<0)playlist.push(n);else playlist.splice(i,1);renderPlaylists();storePrefs()});b.classList.toggle('active',index>=0);b.setAttribute('aria-pressed',String(index>=0));return b}));$('savedPlaylists').replaceChildren(...(prefs.playlists||[]).map(p=>{let d=el('div');d.append(btn('▶ '+p.name,()=>{playlist=[...p.trips];$('seconds').value=String(p.seconds);renderPlaylists();openPlaylist()}),btn('שתף מצגת',()=>prepareShare(p.trips.flatMap(t=>sorted(all.filter(x=>x.trip===t))),p.name,p.seconds)),btn('הסר',()=>{if(!canEdit())return;if(confirm('להסיר את המצגת '+p.name+'?')){prefs.playlists=prefs.playlists.filter(x=>x.name!==p.name);storePrefs();renderPlaylists()}}));return d}));$('playPlaylist').disabled=$('sharePlaylist').disabled=!playlist.length;$('savePlaylist').disabled=!playlist.length;status('playlistStatus',playlist.length?playlist.join(' · '):'בחר לפחות טיול אחד.')}
$('seconds').onchange=storePrefs;$('savePlaylist').onclick=()=>{if(!canEdit())return;const name=$('playlistName').value.trim();if(!name){status('playlistStatus','הזן שם למצגת.');return}prefs.playlists=(prefs.playlists||[]).filter(x=>x.name!==name);prefs.playlists.push({name,trips:[...playlist],seconds:Number($('seconds').value)});storePrefs();renderPlaylists();$('playlistName').value=''};function openPlaylist(){const list=playlist.flatMap(t=>sorted(all.filter(p=>p.trip===t)));openViewer(list,0,true,Number($('seconds').value))}$('playPlaylist').onclick=openPlaylist;$('playSingle').onclick=()=>openViewer(filtered(),0,true,Number($('seconds').value));
function openViewer(items,index,auto,seconds=5){if(!items.length)return;viewItems=items;viewIndex=index;viewerSeconds=auto?seconds:Number($('seconds').value)||5;playing=auto;$('viewer').showModal();renderViewer()}
async function renderViewer(){clearTimeout(viewerTimer);const p=viewItems[viewIndex];if(!p)return;$('viewerVoice').textContent=voiceLabel('photo',p.id);const token=Symbol();renderViewer.token=token;status('viewerInfo',p.trip+' · '+(p.place||'')+' '+dateLabel(p)+' · '+(viewIndex+1)+'/'+viewItems.length);$('viewerPrev').disabled=viewIndex===0;$('viewerNext').disabled=viewIndex===viewItems.length-1;$('viewerPlay').textContent=playing?'השהה':'▶ הפעל מצגת';$('viewerError').hidden=true;$('viewerImg').hidden=true;try{let blob=await Vault.photoBlob(p,'media');if(renderViewer.token!==token||!$('viewer').open)return;if(viewerURL)URL.revokeObjectURL(viewerURL);viewerURL=URL.createObjectURL(blob);$('viewerImg').src=viewerURL;$('viewerImg').hidden=false}catch{$('viewerError').hidden=false}if(renderViewer.token===token&&playing&&$('viewer').open)viewerTimer=setTimeout(()=>{if(viewIndex+1<viewItems.length){viewIndex++;renderViewer()}else{playing=false;$('viewerPlay').textContent='▶ מההתחלה'}},viewerSeconds*1000)}
function stopViewer(){clearTimeout(viewerTimer);playing=false;renderViewer.token=null;viewItems=[];if(viewerURL)URL.revokeObjectURL(viewerURL);viewerURL=null;$('viewerImg').removeAttribute('src')}
$('viewerImg').onerror=()=>{$('viewerImg').hidden=true;$('viewerError').hidden=false};$('viewerPrev').onclick=()=>{if(viewIndex>0){viewIndex--;renderViewer()}};$('viewerNext').onclick=()=>{if(viewIndex+1<viewItems.length){viewIndex++;renderViewer()}};$('viewerPlay').onclick=()=>{playing=!playing;if(playing&&viewIndex===viewItems.length-1)viewIndex=0;renderViewer()};$('closeViewer').onclick=()=>{$('viewer').close()};$('viewer').addEventListener('close',stopViewer);
async function storageInfo(){try{const e=await navigator.storage.estimate();status('storageStatus','נפח משוער באתר: '+(e.usage/1024**2).toFixed(0)+' MB מתוך '+(e.quota/1024**3).toFixed(1)+' GB זמינים לפי הדפדפן.')}catch{status('storageStatus','לא ניתן לחשב נפח אחסון. גבה את האלבום בקביעות.')}}
$('persist').onclick=async()=>{try{const ok=await navigator.storage.persist();status('storageStatus',ok?'הדפדפן העניק שמירה קבועה. מומלץ בכל זאת לגבות.':'הדפדפן לא העניק שמירה קבועה. חשוב לייצא גיבוי.')}catch{status('storageStatus','הדפדפן לא תומך בבקשת שמירה זו.')}};
$('backup').onclick=async()=>{if(busy||importing||syncing)return;busy=true;$('lock').disabled=true;$('backup').disabled=true;const recovery=await Vault.getRecovery();if(recovery&&!confirm('קוד השחזור של הגיבוי: '+recovery+'\nשמור אותו במקום בטוח. להמשיך לייצוא?')){busy=false;$('lock').disabled=false;$('backup').disabled=false;return}const name='my-travels-'+new Date().toISOString().slice(0,10)+'.travelbackup';let writer=null;try{if(window.showSaveFilePicker){const handle=await showSaveFilePicker({suggestedName:name,types:[{description:'גיבוי אלבום מוצפן',accept:{'application/octet-stream':['.travelbackup']}}]});writer=await handle.createWritable();let n=0;for await(const line of Vault.backupLines()){await writer.write(line);if(++n%30===0)status('storageStatus','כותב גיבוי מוצפן…')}await writer.close();writer=null;status('storageStatus','הגיבוי נשמר. שמור את הקובץ ואת הסיסמה.')}else{const size=[...all,...deleted,...voices].reduce((a,p)=>a+(p.storedSize||0),0);if(size>100*1024**2)throw Error('לגיבוי גדול השתמש ב־Chrome או Edge במחשב.');let parts=[];for await(const line of Vault.backupLines())parts.push(line);let url=URL.createObjectURL(new Blob(parts,{type:'application/octet-stream'}));let a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);status('storageStatus','הגיבוי הוכן להורדה. בדוק שהוא נשמר במכשיר.')}}catch(e){if(writer)await writer.abort().catch(()=>{});status('storageStatus',e.name==='AbortError'?'הגיבוי בוטל.':'לא ניתן לגבות: '+e.message)}finally{busy=false;$('lock').disabled=false;$('backup').disabled=false}};
$('restoreNew').onchange=async e=>{let file=e.target.files[0];e.target.value='';if(!file||all.length||deleted.length||voices.length||syncSecret||busy||syncing)return;const pass=prompt('הזן את סיסמת הגיבוי:');if(!pass)return;busy=true;try{await Vault.restore(file,pass,n=>status('storageStatus','שוחזרו '+fmt(n)+' תמונות…'),true);await Vault.remember();await enterApp();status('storageStatus','הגיבוי שוחזר.')}catch(e){alert('השחזור לא הושלם: '+e.message);location.reload()}finally{busy=false}};
function syncUI(state=syncSecret?'ready':'off',message){
 const labels={ready:'מחובר',working:'מסנכרן…',ok:'מעודכן',error:'נדרשת בדיקה',paused:'ממתין לחיבור',off:'לא מחובר'};
 $('restoreNewLabel').hidden=!!syncSecret||!!(all.length+deleted.length+voices.length)||!!prefs.syncVersion;status('syncBadge',labels[state]);status('syncOverview',syncSecret?'↻ '+labels[state]:'');$('syncOverview').hidden=!syncSecret;$('emptyConnect').hidden=!!syncSecret;$('syncOverview').dataset.state=state;$('syncBadge').dataset.state=state;$('copyPair').hidden=!syncSecret;$('pairForm').hidden=!!syncSecret;
 if(message)status('syncStatus',message);
 else if(syncSecret)status('syncStatus','האלבום מסתנכרן אוטומטית כשהאפליקציה פתוחה ויש חיבור אינטרנט. בחיבור סלולרי מזוהה הוא ממתין.');
}
async function connectSync(secret){
 if(!TravelSync.validSecret(secret)){syncUI('error','קישור החיבור אינו תקין.');return}
 if(syncSecret&&syncSecret!==secret){syncUI('error','המכשיר כבר מחובר לאלבום. לא בוצע שינוי.');return}
 $('pairButton').disabled=true;syncUI('working','בודק את החיבור לאלבום…');
 try{const c=await TravelSync.client(secret);await c.list();await Vault.saveSyncSecret(secret);syncSecret=secret;if(new URLSearchParams(location.hash.slice(1)).get('pair')===secret)history.replaceState(null,'',location.pathname+location.search);$('pairInput').value='';syncUI();scheduleSync(25)}
 catch(e){syncUI('error','לא ניתן לחבר: '+e.message+' — אפשר לנסות שוב.');if(!syncSecret){showView('syncView',false);$('pairForm').hidden=false}}
 finally{$('pairButton').disabled=false}
}
$('pairButton').onclick=()=>{const raw=$('pairInput').value.trim();let secret=raw;try{secret=new URLSearchParams(new URL(raw).hash.slice(1)).get('pair')}catch{}connectSync(secret)};
$('copyPair').onclick=async()=>{const url=location.origin+location.pathname+'?connect=1#pair='+syncSecret;try{await navigator.clipboard.writeText(url);status('syncStatus','הקישור הפרטי הועתק. פתח אותו במכשיר השני.')}catch{prompt('העתק את הקישור הפרטי למכשיר השני:',url)}};
function scheduleSync(delay=900){if(!syncSecret||!unlocked)return;clearTimeout(syncTimer);syncTimer=setTimeout(runSync,delay)}
const connection=navigator.connection||navigator.mozConnection||navigator.webkitConnection;
function networkPause(){
 if(!navigator.onLine||connection?.type==='none')return 'אין אינטרנט כרגע. התמונות שמורות כאן ויסונכרנו כשיחזור החיבור.';
 if(connection?.type==='cellular'||connection?.saveData)return 'ממתין לחיבור Wi-Fi. התמונות שמורות כאן.';
 return '';
}
function requireNetwork(){const reason=networkPause();if(reason)throw Error(reason)}
function networkChanged(){if(!unlocked||!syncSecret)return;const reason=networkPause();if(reason)syncUI('paused',reason);else scheduleSync(100)}
window.addEventListener('online',networkChanged);window.addEventListener('offline',networkChanged);
connection?.addEventListener?.('change',networkChanged);
window.addEventListener('hashchange',()=>{const secret=new URLSearchParams(location.hash.slice(1)).get('pair');if(!secret)return;if(unlocked)connectSync(secret);else pairPending=secret});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)networkChanged()});setInterval(()=>{if(!document.hidden)scheduleSync(0)},60000);
async function runSync(){
 if(!syncSecret||!unlocked||syncing)return;
 if(importing||busy){scheduleSync(3000);return}
 const pause=networkPause();if(pause){syncUI('paused',pause);return}
 syncing=true;syncUI('working','בודק תמונות והקלטות…');let sent=0,received=0,skipped=0,changed=false;
 try{
 const client=await TravelSync.client(syncSecret),remote=await client.list(),local=new Map([...all,...deleted,...voices].map(p=>[p.id,p])),remoteMap=new Map(remote.map(p=>[p.id,p]));
 const rp=remoteMap.get(TravelSync.prefsId),lv=prefs.syncVersion||'';
 if(rp&&rp.version>lv){try{requireNetwork();const packet=await client.get(rp);if((prefs.syncVersion||'')<rp.version){const localLists=prefs.playlists||[];prefs={...prefs,...packet.meta,syncVersion:rp.version};if(!lv&&localLists.length){for(const p of localLists)if(!prefs.playlists.some(x=>x.name===p.name))prefs.playlists.push(p);prefs.syncVersion=TravelSync.version()}await Vault.savePrefs(prefs);changed=true}}catch(e){console.warn('Preferences sync failed')}}
 if(prefs.syncVersion&&(!rp||prefs.syncVersion>rp.version)){requireNetwork();await client.put(TravelSync.prefsId,prefs.syncVersion,{playlists:prefs.playlists||[],activePlaylist:prefs.activePlaylist||[],seconds:prefs.seconds||5})}
 // Download first, but never overwrite a newer local edit.
 for(const r of remote){if(r.id===TravelSync.prefsId)continue;const p=local.get(r.id);if(p&&(p.syncVersion||'')===r.version)continue;
 status('syncStatus','מוריד תמונות מהאלבום… '+fmt(received));
 requireNetwork();const packet=await client.get(r);if(packet.meta.id!==r.id)throw Error('נתוני תמונה לא תקינים');
 const current=local.get(r.id);if(current&&(current.syncVersion||'')===r.version)continue;
 const m=mergeRemote(current,packet.meta,r.version);
 if(m.reassert){delete m.reassert;await Vault.saveMeta(m)}else{await Vault.savePhoto(m,packet.media,packet.thumb)}
 replaceRecords([m]);local.set(m.id,m);received++;changed=true;
 if(received%50===0)refresh();
 }
 // Existing local photos are given a version without changing their identifiers or contents.
 for(const p of [...all,...deleted,...voices]){if(importing||busy){scheduleSync(3000);break}let v=p.syncVersion;if(!v){v=TravelSync.version();p.syncVersion=v;await Vault.saveMeta(p)}
 if(remoteMap.get(p.id)?.version>=v)continue;
 if((p.storedSize||0)>12500000){skipped++;continue}
 status('syncStatus','מעלה תמונות לאלבום… '+fmt(sent));const [media,thumb]=await Promise.all([Vault.photoBlob(p,'media'),Vault.photoBlob(p,'thumb')]);
 if(p.syncVersion!==v)continue;requireNetwork();const result=await client.put(p.id,v,{...p,syncVersion:v},media,thumb);if(result==='ok')sent++;
 }
 syncUI(skipped?'error':'ok','הועלו '+fmt(sent)+' · התקבלו '+fmt(received)+' · '+fmt(all.length)+' תמונות במכשיר · '+fmt(activeVoices().length)+' הקלטות'+(skipped?' · '+fmt(skipped)+' קבצים גדולים נשארו מקומיים.':' · מעודכן.'));
 }catch(e){const reason=networkPause();if(reason)syncUI('paused',reason);else syncUI('error','הסנכרון ינסה שוב. '+e.message+' התמונות שכבר במכשיר לא נמחקו.')}
 finally{syncing=false;if(changed){playlist=[...(prefs.activePlaylist||[])];$('seconds').value=String(prefs.seconds||5);refresh();if(!$('mapView').hidden)fitMap()}storageInfo()}
}
function mergeRemote(current,incoming,version){
 const remote={...incoming,syncVersion:version};if(remote.kind==='voice')remote.deletedAt='1970-01-01T00:00:00.000Z';if(!current)return remote;
 if(current.kind==='voice'||remote.kind==='voice'){
  if(current.kind!==remote.kind)throw Error('Record type mismatch');
  if((current.voiceVersion||'')>(remote.voiceVersion||'')||((current.voiceVersion||'')===(remote.voiceVersion||'')&&(current.syncVersion||'')>version)){
   return {...current,syncVersion:current.syncVersion>version?current.syncVersion:TravelSync.version(version),reassert:true};
  }
  return remote;
 }
 const localNewer=(current.syncVersion||'')>version;
 const m=localNewer?{...current}:remote;const other=localNewer?remote:current;
 let repair=false;
 for(const [rev,field] of [['lifeVersion','deletedAt'],['albumVersion','trip']]){
  if((other[rev]||'')>(m[rev]||'')){m[rev]=other[rev];m[field]=other[field];repair=true}
 }
 if(repair||localNewer){m.syncVersion=repair?TravelSync.version(localNewer?current.syncVersion:version):current.syncVersion;m.reassert=true}
 return m;
}
function replaceRecords(items){
 const ids=new Set(items.map(p=>p.id));all=all.filter(p=>!ids.has(p.id));deleted=deleted.filter(p=>!ids.has(p.id));
 voices=voices.filter(p=>!ids.has(p.id));
 for(const p of items)(p.kind==='voice'?voices:p.deletedAt?deleted:all).push(p);
}
function canEdit(){if(!unlocked)return false;if(busy||importing||syncing){notify('יש להמתין לסיום הפעולה או הסנכרון.');return false}return true}
async function commitMetas(items){busy=true;try{await Vault.saveMetas(items);replaceRecords(items);selected.clear();area=null;refresh();scheduleSync();return true}catch(e){notify('לא נשמרו שינויים: '+e.message);return false}finally{busy=false}}
async function deletePhotos(items,trip=''){
 if(!canEdit())return;const wanted=new Set(items.map(p=>p.id));items=all.filter(p=>wanted.has(p.id));if(!items.length)return;
 if(!confirm('להעביר '+fmt(items.length)+' תמונות'+(trip?' מהאלבום '+trip:'')+' לסל המחזור? התמונות המקוריות בטלפון לא יימחקו.'))return;
 const changes=items.map(p=>{const v=TravelSync.version(p.syncVersion);return {...p,deletedAt:new Date().toISOString(),lifeVersion:v,syncVersion:v}});
 if(await commitMetas(changes)){if($('viewer').open)$('viewer').close();notify('הועברו לסל המחזור '+fmt(changes.length)+' תמונות. ניתן לשחזר בהגדרות.');if(trip)showView('tripsView')}
}
function renderTrash(){
 const host=$('trashList');if(!host||$('syncView').hidden)return;
 const groups=new Map();for(const p of deleted){if(!groups.has(p.trip))groups.set(p.trip,[]);groups.get(p.trip).push(p)}
 host.replaceChildren(...[...groups].map(([name,items])=>{const row=el('div');row.append(el('span',name+' · '+fmt(items.length)+' תמונות'),btn('שחזר לאלבום',async()=>{if(!canEdit()||!confirm('לשחזר '+fmt(items.length)+' תמונות?'))return;const changes=deleted.filter(p=>p.trip===name).map(p=>{const v=TravelSync.version(p.syncVersion);return {...p,deletedAt:null,lifeVersion:v,syncVersion:v}});if(await commitMetas(changes))notify('התמונות שוחזרו.')}));return row}));if(!groups.size)host.append(el('p','סל המחזור ריק','hint'))
}
$('deleteSelected').onclick=()=>deletePhotos(all.filter(p=>selected.has(p.id)));
$('viewerDelete').onclick=()=>{const p=viewItems[viewIndex];if(p)deletePhotos([p])};
let moveIds=[];
$('moveSelected').onclick=()=>{if(!canEdit())return;moveIds=[...selected];if(!moveIds.length)return;status('moveCount',fmt(moveIds.length)+' תמונות נבחרו');$('moveTarget').replaceChildren(...tripNames().map(n=>new Option(n,'existing:'+n)),new Option('＋ אלבום חדש','new'));$('moveNew').value='';$('moveTarget').value=tripNames().length?'existing:'+tripNames()[0]:'new';$('moveNewWrap').hidden=$('moveTarget').value!=='new';status('moveStatus','');$('moveDialog').showModal()};
$('moveTarget').onchange=()=>{$('moveNewWrap').hidden=$('moveTarget').value!=='new'};
$('cancelMove').onclick=()=>$('moveDialog').close();
$('confirmMove').onclick=async()=>{if(!canEdit())return;const target=$('moveTarget').value==='new'?$('moveNew').value.trim():$('moveTarget').value.slice(9);if(!target){status('moveStatus','בחר אלבום או הזן שם');return}const ids=new Set(moveIds);const items=all.filter(p=>ids.has(p.id)&&p.trip!==target);if(!items.length){status('moveStatus','התמונות כבר באלבום היעד');return}const hashes=new Set(all.filter(p=>p.trip===target&&p.hash).map(p=>p.hash));let skipped=0;const changes=[];for(const p of items){if(p.hash&&hashes.has(p.hash)){skipped++;continue}if(p.hash)hashes.add(p.hash);const v=TravelSync.version(p.syncVersion);changes.push({...p,trip:target,albumVersion:v,syncVersion:v})}if(!changes.length){status('moveStatus','התמונות כבר קיימות ביעד; הן נשארו באלבום המקורי.');return}if(await commitMetas(changes)){$('moveDialog').close();chooseTrip(target);notify('הועברו '+fmt(changes.length)+' תמונות'+(skipped?' · '+fmt(skipped)+' כפולות נשארו במקור':''))}};
function editLocation(p){selected.clear();selected.add(p.id);startAssignment()}
function showLocation(p){status('locationName',p.place||'שם המקום אינו שמור');$('lookupLocation').onclick=async()=>{if(!confirm('חיפוש שם המקום יישלח לשירות המפות OpenStreetMap את נקודת הצילום בלבד. להמשיך?'))return;const b=$('lookupLocation');b.disabled=true;try{const url=new URL('https://nominatim.openstreetmap.org/reverse');url.search=new URLSearchParams({format:'jsonv2',lat:p.lat,lon:p.lon,zoom:10,'accept-language':'he,en'});const response=await fetch(url);if(!response.ok)throw Error();const data=await response.json();if($('locationDialog').open)status('locationName',data.display_name||'לא נמצא שם מקום')}catch{if($('locationDialog').open)status('locationName','לא ניתן למצוא שם מקום כרגע. אפשר לשייך ידנית.')}finally{b.disabled=false}};status('locationCoords',p.lat.toFixed(5)+', '+p.lon.toFixed(5));$('locationEdit').onclick=()=>{$('locationDialog').close();editLocation(p)};$('locationDialog').showModal()}
$('locationClose').onclick=()=>$('locationDialog').close();
let shareFiles=[],shareToken=0;
const safeName=s=>String(s||'photo').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100);
const htmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function blobData(blob){return new Promise((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.onerror=reject;f.readAsDataURL(blob)})}
async function slideshowFile(files,title,seconds){
 const images=[];for(const f of files){if(!/^image\/(jpeg|png|gif|webp|avif|bmp)$/.test(f.type))throw Error('המצגת כוללת תמונה שאינה נתמכת. בחר תמונות שניתנות לתצוגה.');images.push('<img src="'+await blobData(f)+'" alt="">')}
 if(!images.length)throw Error('אין תמונות שניתן להציג במצגת');
 const delay=Math.max(1,Math.min(60,Number(seconds)||5))*1000;
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+htmlEscape(title)+'</title><style>body{margin:0;background:#111;color:white;text-align:center;font:20px Arial}img{display:none;width:100%;height:85vh;object-fit:contain}img:first-of-type{display:block}button{font:inherit;padding:12px;margin:5px}</style><h1>'+htmlEscape(title)+'</h1>'+images.join('')+'<button onclick="step(-1)">‹</button><button onclick="toggle()">▶ / II</button><button onclick="step(1)">›</button><script>const a=[...document.images];let i=0,t;function step(d){a[i].style.display="none";i=(i+d+a.length)%a.length;a[i].style.display="block"}function toggle(){if(t){clearInterval(t);t=null}else t=setInterval(()=>step(1),'+delay+')}toggle();<'+ '/script>';
 return new File([html],safeName(title)+'.html',{type:'text/html'});
}
async function prepareShare(items,title,seconds=null){
 if(!unlocked||!items.length)return;if(items.reduce((n,p)=>n+(p.storedSize||0),0)>80*1024**2){alert('הבחירה גדולה מדי לשיתוף בבת אחת. בחר פחות תמונות.');return}
 const token=++shareToken;shareFiles=[];$('nativeShare').disabled=$('downloadShare').disabled=true;status('shareStatus','מכין '+fmt(items.length)+' תמונות…');if($('viewer').open){playing=false;clearTimeout(viewerTimer)}$('shareDialog').showModal();
 try{const files=[];for(const p of items){if(token!==shareToken||!unlocked)return;const blob=await Vault.photoBlob(p,'media');const ext=({'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif','image/avif':'.avif'})[blob.type];const name=safeName(p.name);files.push(new File([blob],ext?name.replace(/\.[^.]+$/,'')+ext:name,{type:blob.type}))}if(seconds!==null)shareFiles=[await slideshowFile(files,title,seconds)];else shareFiles=files;if(token!==shareToken||!unlocked){shareFiles=[];return}
 $('nativeShare').disabled=!(navigator.share&&navigator.canShare?.({files:shareFiles}));$('downloadShare').disabled=false;status('shareStatus',fmt(shareFiles.length)+' קבצים מוכנים לשיתוף'+($('nativeShare').disabled?' · הורד ושלח כקובץ מצורף':''));
 }catch(e){if(token===shareToken)status('shareStatus','לא ניתן להכין את השיתוף: '+e.message)}
}
$('nativeShare').onclick=async()=>{try{await navigator.share({files:shareFiles})}catch(e){if(e.name!=='AbortError')status('shareStatus','לא ניתן לשתף כאן. השתמש בהורדה.') }};
async function zipFiles(files){
 const table=Array.from({length:256},(_,i)=>{let c=i;for(let n=0;n<8;n++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0});
 const enc=new TextEncoder(),parts=[],central=[];let offset=0,centralSize=0;
 const u16=(v,o,n)=>v.setUint16(o,n,true),u32=(v,o,n)=>v.setUint32(o,n,true);
 for(const [i,f] of files.entries()){const name=enc.encode(String(i+1).padStart(3,'0')+'-'+safeName(f.name)),data=new Uint8Array(await f.arrayBuffer());let crc=0xffffffff;for(const b of data)crc=(crc>>>8)^table[(crc^b)&255];crc=(crc^0xffffffff)>>>0;
 const local=new Uint8Array(30+name.length),l=new DataView(local.buffer);u32(l,0,0x04034b50);u16(l,4,20);u16(l,6,0x800);u32(l,14,crc);u32(l,18,data.length);u32(l,22,data.length);u16(l,26,name.length);local.set(name,30);
 const dir=new Uint8Array(46+name.length),d=new DataView(dir.buffer);u32(d,0,0x02014b50);u16(d,4,20);u16(d,6,20);u16(d,8,0x800);u32(d,16,crc);u32(d,20,data.length);u32(d,24,data.length);u16(d,28,name.length);u32(d,42,offset);dir.set(name,46);parts.push(local,data);central.push(dir);offset+=local.length+data.length;centralSize+=dir.length}
 const tail=new Uint8Array(22),t=new DataView(tail.buffer);u32(t,0,0x06054b50);u16(t,8,files.length);u16(t,10,files.length);u32(t,12,centralSize);u32(t,16,offset);
 return new File([...parts,...central,tail],'travel-album.zip',{type:'application/zip'});
}
$('downloadShare').onclick=async()=>{const token=shareToken;const files=shareFiles.length>1?[await zipFiles(shareFiles)]:shareFiles;if(token!==shareToken)return;for(const f of files){const url=URL.createObjectURL(f),a=el('a');a.href=url;a.download=f.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}};
$('closeShare').onclick=()=>$('shareDialog').close();$('shareDialog').addEventListener('close',()=>{shareToken++;shareFiles=[]});
$('shareAlbum').onclick=()=>prepareShare(albumPhotos(),activeTrip||'כל התמונות');
$('sharePlaylist').onclick=()=>prepareShare(playlist.flatMap(t=>sorted(all.filter(p=>p.trip===t))),'מצגת',Number($('seconds').value));
$('viewerShare').onclick=()=>{const p=viewItems[viewIndex];if(p)prepareShare([p],p.name)};
// Voice records are separate encrypted vault entries; never rewrite the associated photo.
const VOICE_LIMIT=8*1024*1024,VOICE_SECONDS=300;
function voiceRecord(scope,target){return voices.filter(v=>v.voiceScope===scope&&v.voiceTarget===target).sort((a,b)=>String(b.voiceVersion).localeCompare(String(a.voiceVersion))||b.id.localeCompare(a.id))[0]}
function activeVoices(){return voices.filter(v=>!v.voiceDeletedAt&&voiceRecord(v.voiceScope,v.voiceTarget)?.id===v.id)}
function voiceLabel(scope,target){const v=voiceRecord(scope,target);return v&&!v.voiceDeletedAt?'🎙 הקלטה שמורה':'🎙 הקלטה'}
async function saveVoiceRecord(scope,target,blob,title=''){
 if(!['photo','album'].includes(scope)||!target)throw Error('יעד לא תקין');
 if(blob&&(!blob.size||blob.size>VOICE_LIMIT||!blob.type.startsWith('audio/')))throw Error('ההקלטה ריקה, גדולה מדי או בפורמט לא נתמך');
 const old=voiceRecord(scope,target),version=TravelSync.version([old?.syncVersion||'',old?.voiceVersion||''].sort().at(-1));
 const meta={id:old?.id||crypto.randomUUID(),kind:'voice',voiceScope:scope,voiceTarget:target,voiceVersion:version,voiceDeletedAt:blob?null:new Date().toISOString(),syncVersion:version,mediaType:blob?.type||'audio/mp4',thumbType:'image/jpeg',storedSize:blob?.size||0,trip:scope==='album'?target:(all.find(p=>p.id===target)?.trip||title||'הקלטות'),name:'הקלטה קולית',unsupported:true,deletedAt:'1970-01-01T00:00:00.000Z'};
 await Vault.savePhoto(meta,blob||new Blob([],{type:meta.mediaType}),new Blob([],{type:'image/jpeg'}));replaceRecords([meta]);scheduleSync();return meta;
}
function renderOrphanVoices(){
 const items=activeVoices().filter(v=>v.voiceScope==='album'&&!all.some(p=>p.trip===v.voiceTarget));
 $('orphanVoices').replaceChildren(...items.map(v=>btn('🎙 '+v.voiceTarget,()=>openVoice('album',v.voiceTarget,v.voiceTarget),'outline')));
 $('orphanVoiceSection').hidden=!items.length;
}
let voiceSession=null;
function clearVoiceAudio(){const a=$('voiceAudio');a.pause();a.removeAttribute('src');a.load();a.hidden=true}
function releaseVoice(s){clearInterval(s.timer);for(const track of s.stream?.getTracks()||[])track.stop();s.stream=null}
function voicePreview(s,blob){if(s.url){clearVoiceAudio();URL.revokeObjectURL(s.url)}s.url=null;if(blob?.size){s.url=URL.createObjectURL(blob);$('voiceAudio').src=s.url;$('voiceAudio').hidden=false}else clearVoiceAudio()}
function voiceControls(s){
 const recording=s.phase==='recording',pending=s.phase==='requesting'||s.phase==='stopping'||s.phase==='saving';
 $('voiceStart').disabled=recording||pending;$('voiceStop').disabled=!recording;$('voiceSave').disabled=!s.draft||recording||pending;$('voiceDiscard').disabled=!s.draft||recording||pending;$('voiceDelete').disabled=!s.saved||recording||pending||!!s.draft;$('voiceClose').disabled=s.phase==='saving';
 $('voiceStart').textContent=s.saved?'🎙 הקלט מחדש':'🎙 התחל הקלטה';
}
async function openVoice(scope,target,title){
 if(!canEdit()||!target)return;
 if(playing){playing=false;clearTimeout(viewerTimer);$('viewerPlay').textContent='▶ הפעל מצגת'}
 busy=true;const s=voiceSession={scope,target,title,phase:'idle',draft:null,saved:null,url:null,stream:null};
 status('voiceTitle',scope==='album'?'הקלטה לאלבום: '+title:'הקלטה לתמונה: '+title);status('voiceStatus','הקלטה פרטית ומוצפנת. עד 5 דקות.');
 clearVoiceAudio();voiceControls(s);$('voiceDialog').showModal();
 const v=voiceRecord(scope,target);
 if(v&&!v.voiceDeletedAt){s.phase='saving';voiceControls(s);try{const b=await Vault.photoBlob(v,'media');if(voiceSession===s){s.saved=b;voicePreview(s,b);status('voiceStatus','הקלטה שמורה. אפשר להאזין או להחליף.')}}catch{status('voiceStatus','לא ניתן לטעון את ההקלטה. לא בוצע שינוי.')}finally{if(voiceSession===s){s.phase='idle';voiceControls(s)}}}
}
function closeVoice(force=false){
 const s=voiceSession;if(!s)return;if(s.phase==='saving'&&!force)return;
 if(!force&&(s.draft||['recording','stopping','requesting'].includes(s.phase))&&!confirm('לסגור בלי לשמור את ההקלטה החדשה?'))return;
 voiceSession=null;releaseVoice(s);if(s.recorder&&s.recorder.state!=='inactive')try{s.recorder.stop()}catch{}clearVoiceAudio();if(s.url)URL.revokeObjectURL(s.url);$('voiceDialog').close();busy=false;if(unlocked){refresh();if($('viewer').open&&viewItems[viewIndex])$('viewerVoice').textContent=voiceLabel('photo',viewItems[viewIndex].id);scheduleSync()}
}
$('voiceClose').onclick=()=>closeVoice();$('voiceDialog').addEventListener('cancel',e=>{e.preventDefault();closeVoice()});
$('voiceStart').onclick=async()=>{
 const s=voiceSession;if(!s||s.phase!=='idle')return;
 if(s.draft&&!confirm('להחליף את ההקלטה שעדיין לא נשמרה?'))return;
 if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){status('voiceStatus','הקלטה אינה זמינה בדפדפן זה. נסה Safari או Chrome עם הרשאת מיקרופון.');return}
 s.phase='requesting';voiceControls(s);status('voiceStatus','ממתין להרשאת מיקרופון…');
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(voiceSession!==s){for(const t of stream.getTracks())t.stop();return} s.stream=stream;
  const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported?.(t));
  const recorder=s.recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:64000});let chunks=[],bytes=0,tooLarge=false,failed=false;
  recorder.ondataavailable=e=>{if(!e.data.size||tooLarge)return;bytes+=e.data.size;if(bytes>VOICE_LIMIT){tooLarge=true;stopVoice(s);return}chunks.push(e.data)};
  recorder.onerror=()=>{failed=true;releaseVoice(s);if(voiceSession===s){s.phase='idle';voiceControls(s);status('voiceStatus','תקלה בהקלטה. ההקלטה הקודמת לא השתנתה.')}};
  recorder.onstop=()=>{releaseVoice(s);if(voiceSession!==s||failed)return;s.phase='idle';const blob=new Blob(chunks,{type:recorder.mimeType||chunks[0]?.type||'audio/mp4'});if(tooLarge||!blob.size){status('voiceStatus',tooLarge?'ההקלטה גדולה מדי. נסה הקלטה קצרה יותר.':'לא התקבל שמע. נסה שוב.');voicePreview(s,s.draft||s.saved)}else{s.draft=blob;voicePreview(s,blob);status('voiceStatus','האזן להקלטה. לחץ שמירה כדי לשמור באופן מוצפן.')}voiceControls(s)};
  recorder.start(1000);$('voiceAudio').pause();s.started=Date.now();s.phase='recording';voiceControls(s);status('voiceStatus','מקליט… 0:00');s.timer=setInterval(()=>{const n=Math.floor((Date.now()-s.started)/1000);status('voiceStatus','מקליט… '+Math.floor(n/60)+':'+String(n%60).padStart(2,'0'));if(n>=VOICE_SECONDS)stopVoice(s)},250);
 }catch(e){releaseVoice(s);if(voiceSession===s){s.phase='idle';voiceControls(s);status('voiceStatus','לא ניתן להפעיל מיקרופון. בדוק הרשאות או נסה שוב.')}} 
};
function stopVoice(s=voiceSession){if(!s||s.phase!=='recording')return;s.phase='stopping';clearInterval(s.timer);voiceControls(s);status('voiceStatus','מסיים הקלטה…');try{s.recorder.stop()}catch{releaseVoice(s);s.phase='idle';voiceControls(s);status('voiceStatus','לא ניתן לסיים את ההקלטה. נסה שוב.')} }
$('voiceStop').onclick=()=>stopVoice();
$('voiceDiscard').onclick=()=>{const s=voiceSession;if(!s||!confirm('לבטל את ההקלטה החדשה?'))return;s.draft=null;voicePreview(s,s.saved);voiceControls(s);status('voiceStatus','ההקלטה החדשה בוטלה.')};
$('voiceSave').onclick=async()=>{const s=voiceSession;if(!s?.draft||s.phase!=='idle')return;if(s.saved&&!confirm('להחליף את ההקלטה השמורה?'))return;s.phase='saving';voiceControls(s);try{await saveVoiceRecord(s.scope,s.target,s.draft,s.title);s.saved=s.draft;s.draft=null;status('voiceStatus','נשמרה במכשיר באופן מוצפן. הסנכרון יתבצע בחיבור הבא.')}catch(e){status('voiceStatus','לא נשמרה: '+e.message)}finally{s.phase='idle';voiceControls(s)}};
$('voiceDelete').onclick=async()=>{const s=voiceSession;if(!s?.saved||s.phase!=='idle'||!confirm('למחוק את ההקלטה השמורה? המחיקה תסתנכרן גם למכשירים האחרים.'))return;s.phase='saving';voiceControls(s);try{await saveVoiceRecord(s.scope,s.target,null,s.title);s.saved=null;voicePreview(s,null);status('voiceStatus','ההקלטה נמחקה. גיבויים ישנים עשויים עדיין להכיל אותה.')}catch(e){status('voiceStatus','המחיקה לא הושלמה: '+e.message)}finally{s.phase='idle';voiceControls(s)}};
$('viewerVoice').onclick=()=>{const p=viewItems[viewIndex];if(p)openVoice('photo',p.id,p.name)};
$('albumVoice').onclick=()=>openVoice('album',activeTrip,activeTrip);
window.addEventListener('pagehide',()=>{const s=voiceSession;if(s)releaseVoice(s)});
// Updating replaces application files only; IndexedDB, keys and album contents are untouched.
async function waitForWorker(worker,timeout=15000){
 if(!worker||worker.state==='activated')return;
 await new Promise((resolve,reject)=>{let timer;const done=e=>{clearTimeout(timer);worker.removeEventListener('statechange',check);e?reject(e):resolve()};const check=()=>{if(worker.state==='activated')done();else if(worker.state==='redundant')done(Error('העדכון לא הותקן'))};timer=setTimeout(()=>done(Error('העדכון עדיין לא מוכן. נסה שוב.')),timeout);worker.addEventListener('statechange',check);check()});
}
$('updateApp').onclick=async()=>{
 if(busy||importing||syncing){notify('המתן לסיום השמירה או הסנכרון לפני עדכון.');return}
 if(navigator.onLine===false){status('updateStatus','אין חיבור לאינטרנט. נסה שוב כשתתחבר.');return}
 busy=true;$('updateApp').disabled=true;status('updateStatus','בודק עדכון…');
 try{if(navigator.serviceWorker){const reg=await navigator.serviceWorker.getRegistration();if(reg){await reg.update();const w=reg.installing||reg.waiting;if(w){w.postMessage({type:'SKIP_WAITING'});await waitForWorker(w)}}}
  try{sessionStorage.setItem('travel-update-result','1')}catch{}location.reload();
 }catch(e){status('updateStatus','העדכון לא הושלם: '+e.message);busy=false;$('updateApp').disabled=false}
};
try{if(sessionStorage.getItem('travel-update-result')){sessionStorage.removeItem('travel-update-result');status('updateStatus','האפליקציה נטענה מחדש · V9')}}catch{}

init();

