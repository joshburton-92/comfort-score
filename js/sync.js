// Comfort Score · sync.js — keeping settings the same on several devices
// Loaded by index.html straight after core.js (classic script, deferred). All names are global.
//
// Every setting the app saves goes through localStorage. This file notes the time each one
// changes (sync_meta), and when sync is on it sends recent changes to /api/sync (sync-worker.js)
// a few seconds later, and fetches the shared copy whenever the app opens or comes back to the
// front. For each setting the most recent change wins. Indoors rooms are merged reading by
// reading, so readings logged on two devices are both kept.
// Forecast caches and sync's own bookkeeping are never sent.
// Only real settings are synced. Caches, per-device choices and anything left over from older
// versions of the app stay on the device, so a big leftover can't block syncing.
var SYNC_ALLOW=/^(default_loc|wu_api_key|sliders_locked|sleep_(on|from|to|tlo|thi)|pref_(tlo|thi|rain)|liv_prefs(_v3)?|liv_sort|comfort_(unit|theme|stars|settings|onboarded|liv_feature_v1|set_hint)|indoor_rooms|indoor_deleted|sky_bortle|wear_prefs|wash_prefs|almanac)$/;
var SYNC_SKIP={test:function(k){return !SYNC_ALLOW.test(k);}};
var SYNC_MAXV=400000;        // characters in one setting; the almanac is the big one, at about 20,000 a year
// The Workers only exist at the main address. A copy of the app opened from another one (a pages.dev address,
// say) keeps its own separate settings and readings, and syncs through the main address.
var SYNC_HOME="https://comfortscore.joshburton.au",SYNC_AWAY=location.origin!==SYNC_HOME;
var SYNC_URL=(SYNC_AWAY?SYNC_HOME:"")+"/api/sync",_syncApplying=false,_syncTimer=null,_syncBusy=false,_syncErr=null;
function syncCode(){try{return localStorage.getItem("sync_code")||"";}catch(e){return"";}}
function syncMeta(){try{return JSON.parse(localStorage.getItem("sync_meta")||"{}")||{};}catch(e){return{};}}
var _syncSet=Storage.prototype.setItem,_syncRemove=Storage.prototype.removeItem;
function syncSaveMeta(m){try{_syncSet.call(localStorage,"sync_meta",JSON.stringify(m));}catch(e){}}
// Note when each setting changes, and send it on soon after
(function(){
  function mark(store,k){
    if(store!==localStorage||_syncApplying||SYNC_SKIP.test(k))return;
    var m=syncMeta();m[k]=Date.now();syncSaveMeta(m);
    if(syncCode())syncSoon();
  }
  Storage.prototype.setItem=function(k,v){var old=this===localStorage?this.getItem(k):null;_syncSet.call(this,k,v);if(old!==String(v))mark(this,k);};
  Storage.prototype.removeItem=function(k){var had=this===localStorage&&this.getItem(k)!==null;_syncRemove.call(this,k);if(had)mark(this,k);};
})();
function syncSoon(){clearTimeout(_syncTimer);_syncTimer=setTimeout(function(){_syncTimer=null;syncNow();},1200);}
// Send anything waiting straight away, e.g. when the app is closed or switched away from
function syncFlush(){
  var code=syncCode();if(!code||!_syncTimer)return;
  clearTimeout(_syncTimer);_syncTimer=null;
  var meta=syncMeta(),since=+(localStorage.getItem("sync_sent")||0),changes={},n=0;
  for(var k in meta){if(SYNC_SKIP.test(k)||meta[k]<=since)continue;var fv=localStorage.getItem(k);if(fv&&fv.length>SYNC_MAXV)continue;changes[k]={v:fv,t:meta[k]};n++;}
  if(!n)return;
  var body=JSON.stringify({code:code,changes:changes});
  if(body.length<60000)try{fetch(SYNC_URL,{method:"POST",keepalive:true,headers:{"content-type":"text/plain"},body:body});}catch(e){}
}
function syncKeys(){var o=[];for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(!SYNC_SKIP.test(k))o.push(k);}return o;}
// Combine two copies of the Indoors rooms. Rooms are matched by id, or by the same name and type
// (a room set up separately on each device before syncing). Room settings come from the newer
// copy; readings from both are kept. A room on only one side is kept unless it was deleted.
function syncMergeRooms(newer,older){
  try{
    var A=JSON.parse(newer||"[]"),B=JSON.parse(older||"[]"),del=[];
    try{del=JSON.parse(localStorage.getItem("indoor_deleted")||"[]");}catch(e){}
    function key(r){return String(r.name||"").trim().toLowerCase()+"|"+(r.type||"");}
    function gone(r){return del.indexOf(r.id)>=0||(r.alias||[]).some(function(a){return del.indexOf(a)>=0;});}
    var out=A.filter(function(r){return !gone(r);});
    B.forEach(function(o){
      if(gone(o))return;
      var r=null;
      for(var i=0;i<out.length;i++)if(out[i].id===o.id){r=out[i];break;}
      if(!r)for(var j=0;j<out.length;j++)if(key(out[j])===key(o)){r=out[j];break;}
      if(!r){out.push(o);return;}
      // Remember both ids, so deleting the room on either device removes it everywhere
      var al=(r.alias||[]).concat(o.alias||[],o.id!==r.id?[o.id]:[]).filter(function(a,i,x){return a!==r.id&&x.indexOf(a)===i;});
      if(al.length)r.alias=al;
      var seen={},all=(r.readings||[]).concat(o.readings||[]).filter(function(x){if(seen[x.t])return false;seen[x.t]=1;return true;});
      all.sort(function(x,y){return x.t-y.t;});r.readings=all.slice(-200);
      // Windows, aircon and heating switches: the newest version of each, from both
      var ev={};(o.events||[]).concat(r.events||[]).forEach(function(e){var p=ev[e.id];if(!p||e.m>p.m)ev[e.id]=e;});
      var evs=Object.keys(ev).map(function(k){return ev[k];}).sort(function(x,y){return x.t-y.t||(x.id<y.id?-1:1);});
      if(evs.length)r.events=evs.slice(-250);
    });
    return JSON.stringify(out);
  }catch(e){return newer;}
}
// The almanac's saved days, always written in the same order so two copies can be compared
function almText(o){
  var out={v:1,p:{}};Object.keys(o.p||{}).sort().forEach(function(k){var d=(o.p[k]||{}).d||{},z={};Object.keys(d).sort().forEach(function(x){z[x]=d[x];});out.p[k]={d:z};});return JSON.stringify(out);
}
// Days from both copies are kept. Where both have a day, the station's own readings win, then the newer copy
function syncMergeAlm(newer,older){
  try{
    var A=JSON.parse(newer),B=JSON.parse(older);if(!A||!A.p)return older;if(!B||!B.p)return newer;
    Object.keys(B.p).forEach(function(k){var a=A.p[k]=A.p[k]||{d:{}},b=(B.p[k]||{}).d||{};Object.keys(b).forEach(function(x){if(!a.d[x]||(b[x][9]||0)>(a.d[x][9]||0))a.d[x]=b[x];});});
    return almText(A);
  }catch(e){return newer;}
}
// Send changes made here since the last sync, and take any newer ones from the shared copy.
// Resolves to true when something here changed.
function syncNow(all){
  var code=syncCode();if(!code)return Promise.resolve(false);
  if(_syncBusy)return Promise.resolve(false);
  _syncBusy=true;
  var meta=syncMeta(),since=all?0:+(localStorage.getItem("sync_sent")||0),changes={},top=since;
  for(var k in meta){
    if(SYNC_SKIP.test(k)||meta[k]<=since)continue;
    var cv=localStorage.getItem(k);if(meta[k]>top)top=meta[k];if(cv&&cv.length>SYNC_MAXV)continue;
    changes[k]={v:cv,t:meta[k]};
  }
  return fetch(SYNC_URL,{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({code:code,changes:changes})})
  .then(function(r){return r.text().then(function(t){
    var j=null;try{j=JSON.parse(t);}catch(e){}
    if(!j)throw new Error("the sync server sent an unexpected reply (HTTP "+r.status+" from "+String(r.url||SYNC_URL).replace(/^https?:\/\//,"").split("/")[0]+(/1102|exceeded/i.test(t)?", over its time limit":/1101|threw/i.test(t)?", it hit an error":"")+")");
    if(!r.ok||j.error)throw new Error(j.error||("HTTP "+r.status));
    return j;});})
  .then(function(j){
    var changed=false,m=syncMeta(),again=false;
    _syncApplying=true;
    try{
      var order=Object.keys(j.keys).sort(function(a,b){return(a==="indoor_rooms")-(b==="indoor_rooms");});
      for(var oi=0;oi<order.length;oi++){var k=order[oi];
        if(SYNC_SKIP.test(k))continue;
        var rk=j.keys[k],lt=m[k]||0,local=localStorage.getItem(k),v=rk.v;
        if(k==="indoor_rooms"&&local&&v&&local!==v){
          // Readings from both sides are always kept, whichever copy is newer
          var merged=rk.t>lt?syncMergeRooms(v,local):syncMergeRooms(local,v);
          if(merged!==v)again=true;
          if(merged!==local){_syncSet.call(localStorage,k,merged);changed=true;}
          m[k]=again?Date.now():rk.t;
          continue;
        }
        if(k==="almanac"){
          // Never a reason to reload the page: nothing on screen changes
          if(!v||local===v){if(rk.t>lt)m[k]=rk.t;continue;}
          var al=!local?v:rk.t>lt?syncMergeAlm(v,local):syncMergeAlm(local,v);
          if(al!==local)_syncSet.call(localStorage,k,al);
          if(al!==v){m[k]=Date.now();again=true;}else m[k]=rk.t;
          continue;
        }
        if(k==="indoor_deleted"&&local&&v&&local!==v){
          try{var dl=JSON.parse(local).concat(JSON.parse(v)).filter(function(a,i,x){return x.indexOf(a)===i;}).slice(-50);
            _syncSet.call(localStorage,k,JSON.stringify(dl));m[k]=Date.now();again=true;}catch(e){}
          continue;
        }
        if(rk.t<=lt)continue;
        if(v===null){if(local!==null){_syncRemove.call(localStorage,k);changed=true;}}
        else if(v!==local){_syncSet.call(localStorage,k,v);changed=true;}
        m[k]=rk.t;
      }
    }finally{_syncApplying=false;}
    syncSaveMeta(m);
    // A setting the server doesn’t know yet (its own list is older than the app’s) stays waiting, and is tried again
    for(var sk in changes)if(!j.keys[sk])top=Math.min(top,changes[sk].t-1);
    _syncSet.call(localStorage,"sync_sent",String(top));
    _syncSet.call(localStorage,"sync_at",String(Date.now()));
    _syncErr=null;_syncBusy=false;
    if(again)syncSoon();
    syncCardRender();
    return changed;
  })
  .catch(function(e){_syncBusy=false;_syncErr=e.message||"failed";syncCardRender();return false;});
}
// After changes arrive from another device the page reloads, so everything shows them.
// Not more than once every 30 seconds, so a problem can never loop.
function syncReloadIfChanged(changed){
  if(!changed)return;
  if(document.documentElement.classList.contains("welcoming")){window._welReload=true;return;}   // not in the middle of the welcome tour
  // Don't reload while something is open; Indoors redraws itself from the new readings
  var pop=document.getElementById("pop-ov"),set=document.getElementById("set-ov");
  if((pop&&pop.classList.contains("open"))||(set&&set.classList.contains("open"))){
    // Redraw Indoors with the new readings, unless a room is being edited or a reading typed
    var ttl=document.getElementById("pop-ttl"),t=document.getElementById("ind-t");
    if(pop.classList.contains("open")&&ttl&&/Indoors/.test(ttl.textContent)&&document.querySelector(".ind-tabs")
      &&!document.getElementById("ind-face")&&!(t&&t.value)&&!(document.getElementById("ind-qt")||{}).value&&!/^(INPUT|SELECT)$/.test((document.activeElement||{}).tagName||"")&&typeof indRender==="function")
      try{indRender();}catch(e){}
    return;
  }
  var last=0;try{last=+(sessionStorage.getItem("sync_reload")||0);}catch(e){}
  if(Date.now()-last<30000)return;
  try{sessionStorage.setItem("sync_reload",String(Date.now()));}catch(e){}
  location.reload();
}
function syncStartup(){
  // What to wear preferences saved before they were on the list above: count them as just changed
  try{var m=syncMeta();if(localStorage.getItem("wear_prefs")&&!m.wear_prefs){m.wear_prefs=Date.now();syncSaveMeta(m);}}catch(e){}
  if(syncCode())syncNow().then(syncReloadIfChanged);}
document.addEventListener("visibilitychange",function(){
  if(!syncCode())return;
  if(document.visibilityState==="visible")syncNow().then(syncReloadIfChanged);else syncFlush();
});
window.addEventListener("pagehide",syncFlush);
window.addEventListener("focus",function(){if(syncCode())syncNow().then(syncReloadIfChanged);});
// While the app is open and in front, check for changes from the other device every minute
setInterval(function(){if(syncCode()&&document.visibilityState==="visible")syncNow().then(syncReloadIfChanged);},60000);

// ── Turning sync on and off ────────────────────────────────────────────────
function syncNewCode(){
  var A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",b=new Uint8Array(20),s="";
  crypto.getRandomValues(b);
  for(var i=0;i<20;i++){s+=A[b[i]&31];if(i%4===3&&i<19)s+="-";}
  return s;
}
function syncCleanCode(raw){
  var c=String(raw||"").toUpperCase().replace(/[^A-Z2-7]/g,"");
  if(c.length!==20)return null;
  return c.match(/.{4}/g).join("-");
}
// This device's settings become the shared copy
function syncStart(){
  var m=syncMeta(),now=Date.now();
  syncKeys().forEach(function(k){if(!m[k])m[k]=now;});
  syncSaveMeta(m);
  _syncSet.call(localStorage,"sync_code",syncNewCode());
  _syncSet.call(localStorage,"sync_sent","0");
  syncNow(true).then(function(){if(!_syncErr)showToast("Sync is on — now join from your other device");});
  syncCardRender(true);
}
// Join the shared copy: its settings replace this device's; settings it doesn't have are added
function syncJoin(){
  var code=syncCleanCode(document.getElementById("sync-join-code").value);
  if(!code){showToast("A sync code has 20 letters and numbers");return;}
  var m={};syncKeys().forEach(function(k){m[k]=1;});
  syncSaveMeta(m);
  _syncSet.call(localStorage,"sync_code",code);
  _syncSet.call(localStorage,"sync_sent","0");
  syncNow(true).then(function(changed){
    if(_syncErr){showToast("Couldn’t join: "+_syncErr);_syncRemove.call(localStorage,"sync_code");syncCardRender();return;}
    showToast("Joined — settings updated");
    if(changed)setTimeout(function(){location.reload();},700);
  });
}
function syncStop(){
  if(!confirm("Stop syncing on this device? Its settings stay as they are; changes here won’t reach your other devices."))return;
  _syncRemove.call(localStorage,"sync_code");_syncRemove.call(localStorage,"sync_sent");
  syncCardRender();
}
function syncShare(){
  var c=syncCode();if(!c)return;
  if(navigator.share)navigator.share({title:"Comfort Score sync code",text:c}).catch(function(){});
  else if(navigator.clipboard)navigator.clipboard.writeText(c).then(function(){showToast("Sync code copied");});
}
// Opened from somewhere other than the main address: say so, and how to move over without losing anything
function syncAwayNote(code){
  if(!SYNC_AWAY)return"";
  var ok=code&&!_syncErr&&localStorage.getItem("sync_at");
  return"<div class='bk-note' style='padding:10px 12px;border-radius:12px;border:1px solid rgba(190,130,20,.6);background:rgba(190,130,20,.12)'><b>This copy isn’t at the main address.</b> It’s running from "+indEscS(location.host)+", and has its own settings and readings. "
    +(ok?"They’re now in the shared copy. To move over, open "+SYNC_HOME.slice(8)+" in your browser, join there with this code, check your readings are there, then add that one to your home screen."
    :code?"Wait until it has synced before moving to "+SYNC_HOME.slice(8)+", or readings saved only here would be left behind."
    :"Before moving to "+SYNC_HOME.slice(8)+", sync this copy or save a backup, or readings saved only here would be left behind.")+"</div>";
}
function syncAgo(t){var s=Math.round((Date.now()-t)/1000);return s<60?"just now":s<3600?Math.round(s/60)+" min ago":s<86400?Math.round(s/3600)+" h ago":Math.round(s/86400)+" days ago";}
function syncCardRender(showCode){
  var el=document.getElementById("sync-body");if(!el)return;
  var c=syncCode();if(typeof setSums==="function")setSums();
  if(!c){
    el.innerHTML=syncAwayNote(c)+"<div class='bk-note'>Keep your settings the same on your phone and computer: preferences, liveability, saved places and home, your Weather Underground key, and Indoors rooms and readings. Start on the device whose settings you want to keep, then join from the other with the code it shows.</div>"
      +"<div class='bk-btns'><button class='btn btn-p' onclick='syncStart()'>Start syncing</button><button class='btn' onclick='document.getElementById(\"sync-join\").style.display=\"block\";document.getElementById(\"sync-join-code\").focus()'>Join with a code</button></div>"
      +"<div id='sync-join' style='display:none'><input id='sync-join-code' class='bk-text' style='font-size:15px;letter-spacing:0.05em' placeholder='XXXX-XXXX-XXXX-XXXX-XXXX' autocomplete='off' autocorrect='off' autocapitalize='characters' spellcheck='false'/>"
      +"<button class='btn btn-p' style='width:100%' onclick='syncJoin()'>Join</button><div class='bk-note' style='margin-top:8px'>Joining replaces this device’s settings with the shared ones.</div></div>";
    return;
  }
  var at=+(localStorage.getItem("sync_at")||0);
  el.innerHTML=syncAwayNote(c)+"<div class='bk-note'><b>Sync is on.</b> "+(_syncErr?"<span style='color:#c03020'>Last try failed ("+indEscS(_syncErr)+") — it will try again.</span>":at?"Last synced "+syncAgo(at)+".":"Syncing…")
    +" Changes go to your other devices within a few seconds, and arrive when the app is opened there.</div>"
    +"<div class='sync-code' id='sync-code'"+(showCode?"":" style='display:none'")+">"+c+"</div>"
    +"<div class='bk-btns'><button class='btn' onclick='document.getElementById(\"sync-code\").style.display=\"block\";syncShare()'>Show code</button><button class='btn' onclick='syncNow().then(syncReloadIfChanged)'>Sync now</button></div>"
    +"<div style='text-align:center;margin-top:8px'><button class='share-btn' onclick='syncStop()'>Stop syncing on this device</button></div>"
    +"<div class='bk-note' style='margin-top:8px'>Anyone with the code can see and change these settings, so keep it private.</div>";
}
function indEscS(s){return String(s).replace(/[&<>]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;"}[c];});}
