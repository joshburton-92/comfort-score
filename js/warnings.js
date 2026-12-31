// Comfort Score · warnings.js — official warnings: the box, the pop-ups, and the Bureau of Meteorology (Australia)
// Other countries add themselves to WARN_SRC from their own file (warnings-us.js, warnings-eu.js).
// Loaded by index.html after fire.js (classic script, deferred). All names are global.
//
// /api/warnings (the comfortscore-warnings Worker) gives every current warning in Australia with the
// Bureau's area codes. js/warning-areas.json (made once with warnings-setup.html) has the Bureau's own
// boundaries for those codes, so this place's areas are worked out here on the phone and no location is sent.
//
// Rule for the whole file: "no warnings" is only ever shown after a successful check of both. Anything
// else says it couldn't check.
var WARN_API="/api/warnings",WARN_MAP="js/warning-areas.json?v=1";
var WARN_HOME="https://comfortscore.joshburton.au";      // where the Workers are, whatever address the app was opened from
var WARN_FRESH=5*60000,WARN_RETRY=60000,WARN_KEEP=3*3600000;
var WARN_LINK="https://www.bom.gov.au/weather-and-climate/warnings-and-alerts";
// How close to an area's edge still counts (km): the stored outlines are simplified, so lean towards including
var WARN_NEAR={PW:0.5,FW:0.5,ME:0.5,RC:0.5,FL:0.5,MW:3,TW:3};
// Listed, but not worth turning the box red for
var WARN_MINOR=/^(Sheep Grazier Warning|Exposure|Frost|Hazardous Road Conditions|Wind)$/;
var _warn={list:null,at:0,checked:0,busy:false,err:false,stale:false},_warnMap=null,_warnHere={},_warnTxt={};

// Where warnings come from, by country. st: what's been fetched so far. is: whether a forecast's place is covered.
// A country other than Australia also has get(key) (fetch its list), now(st) (what's current here), text(x) (one in
// full), what(x) (a line for the list) and notes(o) (lines above the text). tuck: only count the minor ones in the
// box. keep and fresh: how old its list may get. An item's lv (2 yellow, 3 amber, 4 red) uses that country's colours.
var WARN_SRC={au:{st:_warn,is:warnIsAU,link:WARN_LINK,page:"Bureau’s warnings page",who:"the Bureau",
  credit:"Warnings are from the <a href='"+WARN_LINK+"' target='_blank' rel='noopener'>Bureau of Meteorology</a>, © Commonwealth of Australia. They can take a few minutes to reach this app, so in an emergency go by the Bureau, ABC local radio and your emergency services. In a life-threatening emergency call 000."}};
function warnSrc(fc){
  if(fc)for(var k in WARN_SRC)if(WARN_SRC[k].is(fc)){_warn=WARN_SRC[k].st;return WARN_SRC[k];}
  return null;
}
function warnIsAU(fc){return!!fc&&/^Australia\//.test(fc.timezone||"");}
function warnKey(){return window._currentLat==null?"":(+window._currentLat).toFixed(3)+","+(+window._currentLon).toFixed(3);}

// ── Which of the Bureau's areas this place is in ─────────────────────────────
function warnRings(a){
  // Rings are stored as whole thousandths of a degree, each point as the step from the one before
  return a.map(function(r){var o=[],x=0,y=0;for(var i=0;i<r.length;i+=2){x+=r[i];y+=r[i+1];o.push(x/1000,y/1000);}return o;});
}
function warnKmTo(rings,lat,lon){
  var kx=111.2*Math.cos(lat*Math.PI/180),ky=111.2,ins=false,best=1e9;
  rings.forEach(function(r){
    for(var n=r.length,i=0,j=n-2;i<n;j=i,i+=2){
      var x1=(r[j]-lon)*kx,y1=(r[j+1]-lat)*ky,x2=(r[i]-lon)*kx,y2=(r[i+1]-lat)*ky;
      if((y1>0)!==(y2>0)&&0<(x2-x1)*(0-y1)/(y2-y1)+x1)ins=!ins;
      var dx=x2-x1,dy=y2-y1,L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,-(x1*dx+y1*dy)/L)):0,cx=x1+t*dx,cy=y1+t*dy,d=cx*cx+cy*cy;
      if(d<best)best=d;
    }
  });
  return ins?0:Math.sqrt(best);
}
function warnType(code){return code.split("_")[1].slice(0,2);}
function warnResolve(map,lat,lon){
  var codes={},st=null,types={};
  Object.keys(map.a).forEach(function(c){
    var t=warnType(c),b=map.a[c][2],near=WARN_NEAR[t];types[t]=1;if(near==null)return;
    var px=near/(111.2*Math.cos(lat*Math.PI/180)),py=near/111.2;
    if(lon*1000<b[0]-px*1000||lon*1000>b[2]+px*1000||lat*1000<b[1]-py*1000||lat*1000>b[3]+py*1000)return;
    var d=warnKmTo(warnRings(map.a[c][1]),lat,lon);
    if(d<=near){codes[c]=map.a[c][0];if(t==="PW"&&(!st||d===0))st=c.split("_")[0];}
  });
  // Cyclone warnings name towns: the ones within 50 km count, and the three nearest within 150 km
  var pts=Object.keys(map.p||{}).map(function(c){return{c:c,d:haversineKm(lat,lon,map.p[c][1]/1000,map.p[c][2]/1000)};}).filter(function(x){return x.d<=150;}).sort(function(a,b){return a.d-b.d;});
  var towns={};pts.forEach(function(x,i){if(i<3||x.d<=50)towns[x.c]=map.p[x.c][0];});
  if(pts.length||Object.keys(map.p||{}).length)types.PT=1;
  if(!st){var any=Object.keys(codes)[0]||(pts[0]&&pts[0].c);st=any?any.split("_")[0]:null;}
  return{codes:codes,towns:towns,st:st,types:types};
}
// Worked out once for each place, then remembered on this device: the boundary file is large
var WARN_MEM="warn_places",WARN_LAST="warn_last";
function warnMem(k){try{var o=JSON.parse(localStorage.getItem(k)||"null");return o&&o.v===WARN_MAP?o:null;}catch(e){return null;}}
function warnArea(){
  var key=warnKey(),mem=warnMem(WARN_MEM);
  if(!_warnHere[key]&&mem&&mem.p[key])_warnHere[key]=mem.p[key];
  // A phone's location shifts a little each time: a spot worked out within 300 m of here will do, without the big file
  if(!_warnHere[key]&&mem){
    var ll=key.split(",").map(Number),bd=0.3;
    Object.keys(mem.p).forEach(function(k){var q=k.split(","),d=haversineKm(ll[0],ll[1],+q[0],+q[1]);if(d<=bd){bd=d;_warnHere[key]=mem.p[k];}});
  }
  if(_warnHere[key])return Promise.resolve(_warnHere[key]);
  return(_warnMap?Promise.resolve(_warnMap):fetchJSONTimeout(WARN_MAP,60000)).then(function(m){
    if(!m||!m.a||!Object.keys(m.a).length)throw new Error("areas");
    _warnMap=m;
    var here=_warnHere[key]=warnResolve(m,+key.split(",")[0],+key.split(",")[1]);
    try{var o=warnMem(WARN_MEM)||{v:WARN_MAP,p:{}},ks=Object.keys(o.p);if(ks.length>=30)delete o.p[ks[0]];o.p[key]=here;localStorage.setItem(WARN_MEM,JSON.stringify(o));}catch(e){}
    return here;
  });
}

// ── Checking ─────────────────────────────────────────────────────────────────
// Some networks (a workplace, say) block the check altogether. After one round of tries has failed, it stops saying
// "Checking…" and tries again quietly, less and less often. A tap, or the network changing, tries straight away.
function warnWait(w){return[WARN_RETRY,5*60000,15*60000,30*60000][Math.min(3,w.fails||0)];}
function warnLoad(fc,force){
  var src=warnSrc(fc);if(!src||!warnKey())return;
  var w=_warn,key=warnKey(),age=Date.now()-w.at;
  if(w.busy&&w.key===key)return;
  if(!force&&w.key===key&&age<(w.err?warnWait(w):src.fresh||WARN_FRESH))return;
  if(w.key!==key){w.tries=0;clearTimeout(w.tm);if(src.get)w.list=null;}       // another country’s list is for one place only
  w.busy=true;w.key=key;
  var list=src.get?src.get(key).then(function(a){return{ok:true,checked:Date.now(),warnings:a};}):age<WARN_FRESH&&w.list&&!w.err&&!force?Promise.resolve(null):warnFetch("",40000).then(function(t){try{return JSON.parse(t);}catch(e){throw new Error("the reply wasn’t a list of warnings");}});
  // The last list this device got, to go on with (it's shown with its time) if a new one can't be had
  if(!src.get&&!w.list){var last=warnMem(WARN_LAST);if(last&&Date.now()-last.at<WARN_KEEP){w.list=last.w;w.checked=last.at;w.stale=true;}}
  Promise.all([src.get?null:warnArea().catch(function(e){throw{part:"The boundary file",e:e};}),list.catch(function(e){throw{part:"The list of warnings",e:e};})]).then(function(r){
    if(w.key!==key)return;
    var d=r[1];
    if(d){
      if(!d.ok||!Array.isArray(d.warnings)||!d.checked)throw{part:"The list of warnings",e:new Error(d.error||"unexpected answer")};
      w.list=d.warnings;w.checked=d.checked;w.stale=!!d.stale;w.part=!!d.partial;w.at=Date.now();
      if(!w.part&&!src.get)try{localStorage.setItem(WARN_LAST,JSON.stringify({v:WARN_MAP,at:d.checked,w:d.warnings}));}catch(e){}
    }
    w.err=false;w.why="";w.fails=0;
  }).catch(function(x){if(w.key===key){w.err=true;w.at=Date.now();w.why=(x&&x.part||"The check")+" couldn’t be loaded ("+(x&&x.e?(x.e.name==="AbortError"?"it took too long":x.e.message||x.e):x&&x.message||"unknown reason")+").";}})
  .then(function(){
    if(w.key!==key)return;
    // Not all there yet: try again by itself a few times before saying it couldn't check
    var again=w.err||w.part||w.stale,wait=w.part&&!w.err?1500:[4000,10000,20000][w.tries||0];
    w.more=again&&!(w.err&&w.fails)&&(w.tries||0)<(w.part&&!w.err?8:3);
    if(w.err&&!w.more)w.fails=(w.fails||0)+1;
    if(w.more){w.tries=(w.tries||0)+1;clearTimeout(w.tm);w.tm=setTimeout(function(){if(_warn===w&&w.key===key&&window._FC)warnLoad(window._FC,true);},wait);}
    else w.tries=0;
    w.busy=false;
    if(typeof reRenderLive==="function"&&window._FC&&warnBoxHTML()!==w.box)reRenderLive();       // only when there's something new to show
    if(warnListOpen())showWarnings(true);
  });
}
// null: not known (still checking, or it couldn't check)
function warnNow(){
  var src=warnSrc(window._FC),w=_warn,here=_warnHere[warnKey()];
  if(src&&src.get)return!w.list||w.key!==warnKey()||Date.now()-w.checked>(src.keep||WARN_KEEP)?null:src.now(w);
  if(!w.list||!here||Date.now()-w.checked>WARN_KEEP)return null;
  var now=Date.now(),on=[],unsure=[];
  w.list.forEach(function(x){
    if(x.to&&x.to<=now)return;
    var hit=[],known=false,mine=false;
    x.areas.forEach(function(c){
      var t=warnType(c),st=c.split("_")[0];
      if(st===here.st)mine=true;
      if(here.codes[c]!=null)hit.push(here.codes[c]);
      else if(x.ev==="Tropical Cyclone"&&here.towns[c]!=null)hit.push(here.towns[c]);
      else if(/_FA001$/.test(c)&&st===here.st)hit.push("the whole state");
      if(here.types[t]&&t!=="PT"||t==="PT"&&here.types.PT||t==="RS"||/_FA001$/.test(c))known=true;     // RS: one river gauge, always listed with its catchment
    });
    if(hit.length)on.push({w:x,where:hit.filter(function(n,i){return n&&hit.indexOf(n)===i;}),name:warnName(x)+warnFor(x,hit),base:warnName(x),minor:warnMinor(x)});
    else if(!known&&mine)unsure.push(x);
  });
  var R={Extreme:4,Severe:3,Unknown:2.5,Moderate:2,Minor:1};
  // Two of the same name from different offices (a river on the border, say): show who issued each
  on.forEach(function(o){if(on.some(function(q){return q.name===o.name&&q.w.id!==o.w.id&&warnOffice(q.w)!==warnOffice(o.w);}))o.office=warnOffice(o.w);});
  on.sort(function(a,b){return a.minor-b.minor||(R[b.w.sev]||2)-(R[a.w.sev]||2)||(b.w.sent||0)-(a.w.sent||0);});
  return{on:on,unsure:unsure};
}
// A calm entry: graziers, bushwalkers, frost, road weather and ordinary coastal wind. A gale or worse isn't calm.
function warnMinor(x){return WARN_MINOR.test(x.ev)&&!(x.ev==="Wind"&&/^(gale|storm|hurricane)/i.test(x.head))?1:0;}
// "Severe Thunderstorm Warning for the …" → "Severe thunderstorm warning"
function warnName(x){
  var m=/^(.*?\b(?:warning|watch|alert|advice)(?: to sheep graziers)?)\b/i.exec(x.head),n=m?m[1]:x.head.slice(0,70);
  if(/^wind warning$|^strong wind|^gale|^storm force|^hurricane force/i.test(n)&&x.ev==="Wind")n="Coastal "+n;
  n=n.toLowerCase().replace(/^./,function(c){return c.toUpperCase();});
  return n;
}
// Which of the Bureau's offices issued it: the third letter of the ID
function warnOffice(x){return{N:"NSW",V:"Victoria",Q:"Queensland",S:"SA",W:"WA",T:"Tasmania",D:"NT"}[x.id.charAt(2)]||"national";}
function warnLabel(o){return o.name+(o.office?" ("+o.office+")":"");}

// ── Flood warnings that a flood watch talks about ────────────────────────────
function warnIsWatch(x){return x.ev==="Riverine Flood"&&/^flood watch\b/i.test(x.head);}
// "Flood Watch for Bemm, Cann and Genoa Rivers" → ["Bemm","Cann","Genoa"]
function warnRivers(head){
  return head.replace(/^.*?\bfor\s+(?:parts of\s+)?(?:the\s+)?/i,"").split(/,|\band\b|&/).map(function(n){
    return n.replace(/\b(?:upper|lower|middle|mid|north|south|east|west)\b/gi," ").replace(/\b(?:rivers?|creeks?|catchments?|basins?|coast(?:al)?|downstream|upstream|between|above|below|at|to|from|of|in)\b[\s\S]*$/i,"").replace(/\s+/g," ").trim();
  }).filter(function(n){return n.length>2;});
}
function warnHasName(text,n){return new RegExp("(^|[^A-Za-z])"+n.replace(/[^A-Za-z ]/g,".")+"(?![A-Za-z])","i").test(text);}
// Current flood warnings for the rivers in a watch, one per bulletin. The state has to agree as well as
// the name, because some river names are used in more than one state.
function warnRelated(x){
  if(!warnIsWatch(x)||!_warn.list)return[];
  var now=Date.now(),riv={},by={},out=[],n=warnNow(),st=function(w){return w.areas.map(function(c){return c.split("_")[0];});};
  _warn.list.forEach(function(w){if(w.id===x.id)warnRivers(w.head).forEach(function(k){(riv[k]=riv[k]||[]).push.apply(riv[k],st(w));});});
  _warn.list.forEach(function(w){
    if(w.ev!=="Riverine Flood"||warnIsWatch(w)||(w.to&&w.to<=now))return;
    var mine=warnRivers(w.head).filter(function(k){return riv[k]&&st(w).some(function(q){return riv[k].indexOf(q)>=0;});});
    if(!mine.length)return;
    var e=by[w.id];if(!e){e=by[w.id]={rivers:[],parts:[],w:w};out.push(e);}
    mine.forEach(function(k){if(e.rivers.indexOf(k)<0)e.rivers.push(k);});e.parts.push(w);
  });
  return out.map(function(e){
    var hit=n?n.on.filter(function(o){return o.w.id===e.w.id;})[0]:null;
    return{rivers:e.rivers,o:hit||{w:e.w,where:[],name:warnName(e.w),minor:0,away:e.parts.map(function(w){return w.where.replace(/^[^:]{3,30}:\s*/,"");}).join("; ")},
      says:((/^[\s\S]*?[.](?=\s|$)/.exec(e.w.desc)||[""])[0]).slice(0,200)};
  });
}
// Make each "flood warning" in the watch tappable where the same paragraph names a river that has one
function warnLinkMentions(html,rel){
  if(!rel.length)return html;
  return html.replace(/<p[^>]*>[\s\S]*?<\/p>/g,function(p){
    var plain=p.replace(/<[^>]+>/g," "),hit=[];
    if(!/flood warning/i.test(plain))return p;
    rel.forEach(function(r,i){if(r.rivers.some(function(k){return warnHasName(plain,k);}))hit.push(i);});
    if(!hit.length)return p;
    return p.replace(/((?:minor|moderate|major|final) )?flood warnings?/ig,function(m){return"<button type='button' class='wn-in' onclick='"+(hit.length===1?"showRelated("+hit[0]+")":"warnToRelated()")+"'>"+m+"</button>";});
  });
}
function warnRelBox(rel,text){
  if(!rel.length)return/flood warnings? (?:is|are) current/i.test(text)?"<div class='wn-where'>It mentions a flood warning, but this app can’t find one that’s current for these rivers. It may have ended since the watch was issued.</div>":"";
  return"<div id='warn-rel'><div class='wn-relh'>Flood warning"+(rel.length>1?"s":"")+" for rivers in this watch</div>"+rel.map(function(r,i){
    return"<button type='button' class='wn-i"+(r.o.where.length?"":" away")+"' onclick='showRelated("+i+")'><span><b>"+warnEsc(r.o.base||r.o.name)+": "+warnEsc(warnJoin(r.rivers))+"</b><small>"+(r.says?warnEsc(r.says)+" ":"")+(r.o.where.length?"Covers this place.":"Doesn’t cover this place.")+"</small></span><i>›</i></button>";}).join("")+"</div>";
}
function warnToRelated(){var e=document.getElementById("warn-rel");if(e)e.scrollIntoView({block:"start",behavior:"smooth"});}
function showRelated(i){var r=(window._warnRel||[])[i];if(r)warnView(r.o,window._warnShown);}
// What a severe weather or thunderstorm warning is for: " for damaging winds and heavy rainfall". Taken from the
// Bureau's own description, and only from the paragraphs about this place's districts where it treats them
// separately. If the wording isn't recognised it adds nothing, and the name stays as it was.
function warnFor(x,areas){
  // Floods: the river or catchment this place is in
  if(x.ev==="Riverine Flood"){var rv=(areas||[]).filter(function(n,i,a){return n&&n!=="the whole state"&&a.indexOf(n)===i;});return rv.length?" for "+warnJoin(rv):"";}
  if(!/^(Weather|Thunderstorm)$/.test(x.ev))return"";
  var ps=String(x.desc||"").split(/\n\s*\n/),mine=ps.filter(function(q){return(areas||[]).some(function(a){return a&&q.toLowerCase().indexOf(a.toLowerCase())>=0;});});
  // Leave out sentences about what's over, or what has already been recorded
  var t=(mine.length?mine:ps).join(" ").replace(/\s+/g," ").replace(/([a-z)][.])\s/g,"$1\n").split("\n").filter(function(q){return!/no longer|not expected|has (?:now )?(?:eased|contracted|moved)|have (?:now )?(?:eased|contracted|moved)|(?:was|were|been) (?:recorded|reported|observed)/i.test(q);}).join(" ").toLowerCase();
  var o=[],dir="(?:[ ,]+(?:locally|possibly|peak|and|to|or|(?:north|south|east|west|-)+(?:erly)?))*[ ,]+",at=function(re,name){var m=re.exec(t);if(m)o.push([m.index,typeof name==="function"?name(m[0]):name]);};
  at(new RegExp("\\b(?:damaging|destructive)(?:"+dir+"destructive)?"+dir+"(?:winds?|gusts)\\b"),function(){
    var de=new RegExp("destructive"+dir+"(?:winds?|gusts)").test(t),loc=/locally destructive/.test(t);
    return de?(loc?"damaging, locally destructive winds":"destructive winds"):"damaging winds";});
  at(/\b(?:large|giant)\b[^.]{0,18}\bhail(?:stones)?\b/,function(){return/possibly giant hail/.test(t)?"large, possibly giant hail":/giant hail/.test(t)?"giant hail":"large hail";});
  at(/\b(?:heavy|intense)(?: (?:to|and|or|locally|heavy|intense))* rain(?:fall)?\b/,function(){return/\bintense rain/.test(t)?(/locally intense/.test(t)?"heavy, locally intense rainfall":"intense rainfall"):"heavy rainfall";});
  at(/\btornado(?:es)?\b/,"tornadoes");
  at(/\bblizzards?\b/,"blizzards");
  at(/\bheavy snow(?:fall)?\b/,"heavy snow");
  at(/\bdamaging surf\b/,"damaging surf");
  at(/\babnormally high (?:tides?|seas?)\b/,"abnormally high tides");
  at(/\bstorm (?:surge|tide)\b/,"a storm tide");
  if(!o.some(function(q){return/rainfall/.test(q[1]);}))at(/\bflash flooding\b/,"flash flooding");
  o=o.sort(function(a,b){return a[0]-b[0];}).map(function(q){return q[1];});
  if(!o.length)return"";
  // Commas inside a name would muddle a list of several
  if(o.length>1)o=o.map(function(q){return q.replace(/^damaging, locally destructive/,"damaging to destructive").replace(/^large, possibly giant/,"large to giant").replace(/^heavy, locally intense/,"heavy to intense");});
  return" for "+(o.length>1?o.slice(0,-1).join(", ")+" and "+o[o.length-1]:o[0]);
}
function warnWhen(t){
  var tz=window._FC&&window._FC.timezone||undefined,d=new Date(t),D=function(v){return new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).format(v);};
  var h=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",minute:"2-digit",hour12:true}).format(d).replace(/\s/g," ").toLowerCase(),a=D(d),n=D(new Date());
  if(a===n)return h+" today";
  if(a===D(new Date(Date.now()+864e5)))return h+" tomorrow";
  if(a===D(new Date(Date.now()-864e5)))return h+" yesterday";
  return h+" "+new Intl.DateTimeFormat("en-AU",{timeZone:tz,weekday:"short",day:"numeric",month:"short"}).format(d);
}
function warnEsc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];});}

// ── The box at the top of the main card ──────────────────────────────────────
function warnBox(){return _warn.box=warnBoxHTML();}
function warnBoxHTML(){
  var src=warnSrc(window._FC);if(!src)return"";
  var n=warnNow(),w=_warn,btn=function(cls,inner){return"<button type='button' class='wn "+cls+"' onclick='showWarnings()'>"+inner+"</button>";};
  if(!n)return w.err&&!w.more?btn("err","Couldn’t check for official warnings ›"):btn("ok","Checking for official warnings…");
  if(n.on.length){
    var seen={},names=n.on.filter(function(o){if(seen[o.name])return false;return seen[o.name]=1;}),red=n.on.some(function(o){return!o.minor;});
    // Other countries issue a lot of advisories: beside a real warning they're only counted here, and listed in the pop-up
    var more="";
    if(src.tuck){
      var big=red?names.filter(function(o){return!o.minor;}):names,left=names.length-big.length;
      if(big.length>4){left+=big.length-4;more="<span class='wn-s'>and "+left+" more</span>";big=big.slice(0,4);}
      else if(left)more="<span class='wn-s'>and "+left+" less serious</span>";
      names=big;
    }
    var lv=n.on.reduce(function(a,o){return Math.max(a,o.lv||0);},0);
    return btn(lv?"lv lv"+lv:red?"red":"calm","<span class='wn-h'>⚠️ Warnings<span class='wn-go'>›</span></span>"+names.map(function(o){return"<span class='wn-l'>"+warnEsc(o.name)+"</span>";}).join("")+more
      +((w.err||w.stale)&&!w.more?"<span class='wn-s'>As of "+warnWhen(w.checked)+". Couldn’t check since.</span>":""));
  }
  if((w.err||w.stale||w.part)&&w.more)return btn("ok","Checking for official warnings…");
  if(w.err||w.stale)return btn("err","No warnings as of "+warnWhen(w.checked)+", but couldn’t check since ›");
  if(w.part)return btn("err","Some warnings couldn’t be read. Tap to try again ›");
  if(n.unsure.length)return btn("err","A warning "+(src.get?"for this country":"in your state")+" couldn’t be matched to this place ›");
  return btn("ok","No current warnings ›");
}

// ── The list, and one warning in full ────────────────────────────────────────
// keep: redraw what's already open, where it's scrolled to. Only a tap can open the pop-up, never a check finishing.
function warnPop(title,html,keep){
  if(keep){
    var b=document.getElementById("pop-body"),was=b.scrollTop;
    if(!warnListOpen()||b._warnHTML===html)return;
    b.innerHTML="<div class='washing-reason'>"+html+"</div>";b._warnHTML=html;b.scrollTop=was;return;
  }
  document.getElementById("pop-ttl").textContent=title;
  document.getElementById("pop-body").innerHTML="<div class='washing-reason'>"+html+"</div>";
  document.getElementById("pop-body")._warnHTML=html;
  document.getElementById("pop-ov").classList.add("open");
  document.getElementById("pop-body").scrollTop=0;
}
function warnCredit(){return"<div class='wn-foot'>"+(warnSrc(window._FC)||WARN_SRC.au).credit+"</div>";}
function warnListOpen(){var o=document.getElementById("pop-ov");return!!(o&&o.classList.contains("open")&&document.getElementById("warn-list"));}
// again: redrawing the open list after a check, not a tap. Only a tap starts another check.
function showWarnings(again){
  var src=warnSrc(window._FC)||WARN_SRC.au,n=warnNow(),w=_warn,h="<div id='warn-list'>";
  if(!again&&(w.err||w.part)&&!w.busy&&!w.more&&Date.now()-w.at>3000)warnLoad(window._FC,true);
  if(!n)h+="<div class='wn-none'>"+(w.err&&!w.busy&&!w.more?"<b>Couldn’t check for warnings.</b> That doesn’t mean there aren’t any: look on the <a href='"+src.link+"' target='_blank' rel='noopener'>"+src.page+"</a>.<div class='wn-chk'>"+warnEsc(w.why||"")+"</div>":"Checking with "+src.who+"…")+"</div>";
  else{
    window._warnOn=n.on;
    if(!n.on.length)h+="<div class='wn-none'><b>No current warnings"+(w.err||w.stale?" as of "+warnWhen(w.checked)+", and couldn’t check since":n.unsure.length?" that name this place’s areas":" for this place")+".</b></div>";
    if(src.get)n.on.forEach(function(o,i){
      var x=o.w,wt=src.what(x);
      if(o.minor&&i&&!n.on[i-1].minor)h+="<div class='wn-relh' style='margin-top:12px'>"+(src.minorName||"Less serious")+"</div>";
      h+="<button type='button' class='wn-i"+warnCls(o)+"' onclick='showWarning("+i+")'><span><b>"+warnEsc(o.name)+"</b><small>"+warnSpan(x)+(o.far?" · mapped area is about "+Math.round(o.far)+" km away":"")+"</small>"+(wt?"<small style='font-weight:600;margin-top:2px'>"+warnEsc(wt)+"</small>":"")+"</span><i>›</i></button>";
    });
    else n.on.forEach(function(o,i){h+="<button type='button' class='wn-i"+(o.minor?" calm":"")+"' onclick='showWarning("+i+")'><span><b>"+warnEsc(warnLabel(o))+"</b><small>"+(o.where.length&&o.w.ev!=="Riverine Flood"?warnEsc(warnJoin(o.where)):"")+(o.w.to?(o.where.length&&o.w.ev!=="Riverine Flood"?" · u":"U")+"ntil "+warnWhen(o.w.to):"")+"</small></span><i>›</i></button>";});
    if(n.unsure.length)h+="<div class='wn-none'>Also current in "+(src.get?"this country":"your state")+", for areas this app can’t match to a place: "+warnEsc(warnJoin(n.unsure.map(warnName).filter(function(x,i,a){return a.indexOf(x)===i;})))+". <a href='"+src.link+"' target='_blank' rel='noopener'>See the "+(src.get?"official":"Bureau’s")+" page</a>.</div>";
    h+="<div class='wn-chk'>"+(w.err||w.stale?"Last checked ":"Checked ")+warnWhen(w.checked)+"."+(w.err&&w.why?" "+warnEsc(w.why):"")+"</div>";
  }
  warnPop("Warnings ⚠️",h+warnCredit()+"</div>",again===true);
}
function warnJoin(a){return a.length>3?a.slice(0,3).join(", ")+" and "+(a.length-3)+" more":a.length>1?a.slice(0,-1).join(", ")+" and "+a[a.length-1]:a[0]||"";}
function showWarning(i){var o=(window._warnOn||[])[i];if(!o)return showWarnings();warnView(o,null);}
// "From 9:00 am today · until 5:00 pm today"
function warnSpan(x){var f=x.from&&x.from>Date.now()?"From "+warnWhen(x.from)+" · u":"U";return f+(x.to?"ntil "+warnWhen(x.to):"ntil further notice");}
// One warning from another country: the list already has all its words
function warnCls(o){return o.lv?" lv lv"+o.lv:o.minor?" calm":"";}
function warnViewOther(src,o){
  var x=o.w,t=src.text(x);window._warnShown=o;window._warnFrom=null;window._warnOpen=x.id;
  warnPop(o.name,"<div class='wn-top"+warnCls(o)+"'><b>"+warnEsc(o.name)+"</b><small>"+warnSpan(x)+"</small>"+(x.sent?"<small>"+(x.upd?"Updated ":"Issued ")+warnWhen(x.sent)+(x.by?" by "+warnEsc(x.by):"")+"</small>":"")+"</div>"
    +src.notes(o)+"<div id='warn-full'>"+t+"</div>"+(/\(\d[^()]*(km\/h|mm|cm|\sm|km|°C)\)/.test(t)?"<div class='wn-chk'>Metric figures in brackets were added by this app.</div>":"")
    +"<button type='button' class='wn-back' onclick='warnBack()'>‹ All warnings</button>"+warnCredit());
}
function warnBack(){var b=window._warnFrom;if(b)warnView(b,null);else showWarnings();}
// from: the flood watch this was opened from, to go back to
function warnView(o,from){
  var src=warnSrc(window._FC);if(src&&src.get)return warnViewOther(src,o);
  var x=o.w,k=x.id+x.sent,own=[x.head+".",x.desc,x.inst].filter(Boolean).join("\n\n"),got=_warnTxt[k];
  var watch=warnIsWatch(x),rel=watch?warnRelated(x):[],show=function(t){return warnLinkMentions(warnText(t),rel);};
  window._warnShown=o;window._warnFrom=from||null;if(watch)window._warnRel=rel;
  var h="<div class='wn-top"+(o.minor?" calm":"")+"'><b>"+warnEsc(warnLabel(o))+"</b>"
    +"<small>"+(x.sent?"Issued "+warnWhen(x.sent):"")+(x.from&&x.from>Date.now()?" · from "+warnWhen(x.from):"")+(x.to?" · until "+warnWhen(x.to):"")+"</small></div>"
    +(o.where.length?"<div class='wn-where'>This place is in: <b>"+warnEsc(o.where.join(", "))+"</b></div>":"")
    +(o.away?"<div class='wn-where'>This one is for: <b>"+warnEsc(o.away)+"</b>. That doesn’t include this place.</div>":"")
    +(watch?"<div class='wn-where'>A watch means flooding is possible. Any flood warning for this place would be listed separately.</div>":"")
    +"<div id='warn-relbox'>"+(watch?warnRelBox(rel,got||own):"")+"</div>"
    +(x.ev==="Riverine Flood"&&!watch&&!o.away?"<div class='wn-where'>It’s for rivers and creeks across that catchment, so it doesn’t mean this address will flood.</div>":"")
    +"<div id='warn-full'>"+show(got||own)+(got===undefined?"<div class='wn-chk'>Getting the full bulletin…</div>":"")+"</div>"
    +"<button type='button' class='wn-back' onclick='warnBack()'>‹ "+(from?warnEsc(warnLabel(from)):"All warnings")+"</button>"+warnCredit();
  window._warnOpen=k;warnPop(warnLabel(o),h);
  if(got===undefined)warnFetch("/text/"+x.id,20000).then(function(t){_warnTxt[k]=t;}).catch(function(){_warnTxt[k]=null;}).then(function(){
    var el=document.getElementById("warn-full");
    if(el&&window._warnOpen===k&&watch)document.getElementById("warn-relbox").innerHTML=warnRelBox(rel,_warnTxt[k]||own);
    if(el&&window._warnOpen===k)el.innerHTML=show(_warnTxt[k]||own)+(_warnTxt[k]?"":"<div class='wn-chk'>This is the Bureau’s summary. The full bulletin couldn’t be loaded.</div>");
    if(_warnTxt[k]===null)delete _warnTxt[k];
  });
}
// Ask the warnings Worker. The changing ?t= and no-store mean an old saved reply is never used. A copy of
// the app opened from another address (a pages.dev one, say) has no Workers, so it asks the main address.
function warnFetch(path,ms){
  var q=WARN_API+path+"?t="+Math.floor(Date.now()/1000),here=location.origin===WARN_HOME;
  return fetchTextTimeout((here?"":WARN_HOME)+q,ms).catch(function(e){
    if(here||e.name==="AbortError")throw e;
    return fetchTextTimeout(q,ms).catch(function(){throw e;});
  });
}
function fetchTextTimeout(url,ms){
  var c=typeof AbortController==="function"?new AbortController():null,t=setTimeout(function(){if(c)c.abort();},ms);
  var o={cache:"no-store"};if(c)o.signal=c.signal;
  return fetch(url,o).then(function(r){
    if(r.ok)return r.text();
    var at="";try{at=((r.headers.get("cf-ray")||"").split("-")[1]||"");}catch(e){}      // which Cloudflare location answered
    return r.text().catch(function(){return"";}).then(function(t){
      var m="";try{m=JSON.parse(t).error||"";}catch(e){}
      throw new Error("error "+r.status+" from "+(r.url||url).replace(/^https?:\/\//,"").replace(/\?.*$/,"")+(at?", "+at:"")+(m?": "+m:""));
    });
  }).then(function(s){clearTimeout(t);if(!s.trim())throw new Error("empty");return s;},function(e){clearTimeout(t);throw e;});
}
// The Bureau's plain text is broken into short lines for teleprinters. The words stay exactly as issued: this
// only joins the broken lines, keeps bullets and headings apart, and lets tables scroll sideways.
function warnText(t){
  var L=String(t).replace(/\r/g,"").replace(/\n+Copyright Commonwealth of Australia[\s\S]*$/i,"").split("\n"),out=[],p=null,tb=null;
  if(/^ID[A-Z]\d{5}\s*$/.test(L[0]))L.shift();
  if(/^Australian Government Bureau of Meteorology\s*$/.test(L[0]))L.shift();
  var end=function(){if(p)out.push("<p"+(p.b?" class='wn-b'":p.h?" class='wn-hd'":"")+">"+warnLink(warnEsc(p.t))+"</p>");p=null;if(tb)out.push("<pre>"+warnEsc(tb.join("\n"))+"</pre>");tb=null;};
  // A table has three or more columns. "Snowy River        (Minor flood warning…)" is a name with a note, not a table.
  var gaps=function(l){return((l||"").trim().match(/ {3,}/g)||[]).length;},tab=function(i){return gaps(L[i])>1||gaps(L[i])===1&&(gaps(L[i-1])>1||gaps(L[i+1])>1);};
  L.forEach(function(l,i){
    var s=l.trim();
    if(!s){end();return;}
    if(tab(i)&&!/^[*•-]\s/.test(s)){if(!tb)end();(tb=tb||[]).push(l.replace(/\s+$/,""));return;}
    if(tb)end();
    var bul=/^[*•-]\s+/.test(s),note=gaps(l)===1,prev=(L[i-1]||"").trim(),open=!!p&&p.t.split("(").length>p.t.split(")").length;
    s=s.replace(/ {2,}/g," ");
    // Carry on the line before if it was a full one, left a bracket open, or leads into a web address
    var full=prev.length>=55&&!(p&&p.note)&&!/[:]$/.test(prev)&&!(prev===prev.toUpperCase()&&/[A-Z]{4}/.test(prev)),web=/^(https?:|www\.)/i.test(s)&&!/[.:;]$/.test(prev);
    if(p&&!bul&&!note&&(full||open||web))p.t+=" "+s;
    else{
      end();
      var item=!bul&&/^ {2,}\S/.test(l)&&s.length<=90&&(note||!/[.:]$/.test(s))&&s!==s.toUpperCase();      // an indented list, such as the catchments
      p={t:s.replace(/^[*•-]\s+/,""),b:bul||item,note:note,h:s===s.toUpperCase()&&/[A-Z]{4}/.test(s)||/^[^.]{3,60}:$/.test(s)};
    }
  });
  end();return out.join("");
}
function warnLink(s){return s.replace(/\b(https?:\/\/[^\s<>()]+|www\.[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>()]*)?)/gi,function(u){var e=/[.,;:]+$/.exec(u),v=e?u.slice(0,-e[0].length):u;return"<a href='"+(/^http/i.test(v)?v:"https://"+v)+"' target='_blank' rel='noopener'>"+v+"</a>"+(e?e[0]:"");});}

setInterval(function(){if(document.visibilityState==="visible"&&window._FC)warnLoad(window._FC);},60000);
window.addEventListener("online",function(){if(_warn.err&&window._FC){_warn.fails=0;warnLoad(window._FC,true);}});
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"&&window._FC)warnLoad(window._FC);});
