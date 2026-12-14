// Comfort Score · sync.js — keeping settings the same on several devices
// Loaded by index.html straight after core.js (classic script, deferred). All names are global.
//
// Every setting the app saves goes through localStorage. This file notes the time each one
// changes (sync_meta), and when sync is on it sends recent changes to /api/sync (sync-worker.js)
// a few seconds later, and fetches the shared copy whenever the app opens or comes back to the
// front. For each setting the most recent change wins. Indoors rooms are merged reading by
// reading, so readings logged on two devices are both kept.
// Forecast caches and sync's own bookkeeping are never sent.
var SYNC_SKIP=/^(fc_store|gdacs|sync_)/;
var SYNC_URL="/api/sync",_syncApplying=false,_syncTimer=null,_syncBusy=false,_syncErr=null;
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
function syncSoon(){clearTimeout(_syncTimer);_syncTimer=setTimeout(function(){syncNow();},3000);}
function syncKeys(){var o=[];for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(!SYNC_SKIP.test(k))o.push(k);}return o;}
// Readings from both copies of the Indoors rooms; the room settings from the newer copy
function syncMergeRooms(newer,older){
  try{
    var A=JSON.parse(newer||"[]"),B=JSON.parse(older||"[]"),byId={};
    B.forEach(function(r){byId[r.id]=r;});
    A.forEach(function(r){
      var o=byId[r.id];if(!o)return;
      var seen={},all=(r.readings||[]).concat(o.readings||[]).filter(function(x){if(seen[x.t])return false;seen[x.t]=1;return true;});
      all.sort(function(x,y){return x.t-y.t;});r.readings=all.slice(-200);
    });
    return JSON.stringify(A);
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
    changes[k]={v:localStorage.getItem(k),t:meta[k]};if(meta[k]>top)top=meta[k];
  }
  return fetch(SYNC_URL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code:code,changes:changes})})
  .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j&&j.error||("HTTP "+r.status));return j;});})
  .then(function(j){
    var changed=false,m=syncMeta(),again=false;
    _syncApplying=true;
    try{
      for(var k in j.keys){
        if(SYNC_SKIP.test(k))continue;
        var rk=j.keys[k],lt=m[k]||0;
        if(rk.t<=lt)continue;
        var local=localStorage.getItem(k),v=rk.v;
        if(k==="indoor_rooms"&&local&&v){v=syncMergeRooms(v,local);if(v!==rk.v)again=true;}
        if(v===null){if(local!==null){_syncRemove.call(localStorage,k);changed=true;}}
        else if(v!==local){_syncSet.call(localStorage,k,v);changed=true;}
        m[k]=again&&k==="indoor_rooms"?Date.now():rk.t;
      }
    }finally{_syncApplying=false;}
    syncSaveMeta(m);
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
  var last=0;try{last=+(sessionStorage.getItem("sync_reload")||0);}catch(e){}
  if(Date.now()-last<30000)return;
  try{sessionStorage.setItem("sync_reload",String(Date.now()));}catch(e){}
  location.reload();
}
function syncStartup(){if(syncCode())syncNow().then(syncReloadIfChanged);}
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"&&syncCode())syncNow().then(syncReloadIfChanged);});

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
function syncAgo(t){var s=Math.round((Date.now()-t)/1000);return s<60?"just now":s<3600?Math.round(s/60)+" min ago":s<86400?Math.round(s/3600)+" h ago":Math.round(s/86400)+" days ago";}
function syncCardRender(showCode){
  var el=document.getElementById("sync-body");if(!el)return;
  var c=syncCode();
  if(!c){
    el.innerHTML="<div class='bk-note'>Keep your settings the same on your phone and computer: preferences, liveability, saved places and home, your Weather Underground key, and Indoors rooms and readings. Start on the device whose settings you want to keep, then join from the other with the code it shows.</div>"
      +"<div class='bk-btns'><button class='btn btn-p' onclick='syncStart()'>Start syncing</button><button class='btn' onclick='document.getElementById(\"sync-join\").style.display=\"block\";document.getElementById(\"sync-join-code\").focus()'>Join with a code</button></div>"
      +"<div id='sync-join' style='display:none'><input id='sync-join-code' class='bk-text' style='font-size:15px;letter-spacing:0.05em' placeholder='XXXX-XXXX-XXXX-XXXX-XXXX' autocomplete='off' autocorrect='off' autocapitalize='characters' spellcheck='false'/>"
      +"<button class='btn btn-p' style='width:100%' onclick='syncJoin()'>Join</button><div class='bk-note' style='margin-top:8px'>Joining replaces this device’s settings with the shared ones.</div></div>";
    return;
  }
  var at=+(localStorage.getItem("sync_at")||0);
  el.innerHTML="<div class='bk-note'><b>Sync is on.</b> "+(_syncErr?"<span style='color:#c03020'>Last try failed ("+indEscS(_syncErr)+") — it will try again.</span>":at?"Last synced "+syncAgo(at)+".":"Syncing…")
    +" Changes go to your other devices within a few seconds, and arrive when the app is opened there.</div>"
    +"<div class='sync-code' id='sync-code'"+(showCode?"":" style='display:none'")+">"+c+"</div>"
    +"<div class='bk-btns'><button class='btn' onclick='document.getElementById(\"sync-code\").style.display=\"block\";syncShare()'>Show code</button><button class='btn' onclick='syncNow().then(syncReloadIfChanged)'>Sync now</button></div>"
    +"<div style='text-align:center;margin-top:8px'><button class='share-btn' onclick='syncStop()'>Stop syncing on this device</button></div>"
    +"<div class='bk-note' style='margin-top:8px'>Anyone with the code can see and change these settings, so keep it private.</div>";
}
function indEscS(s){return String(s).replace(/[&<>]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;"}[c];});}
