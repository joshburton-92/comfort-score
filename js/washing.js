// Comfort Score · washing.js — Will washing dry?: outside hour by hour, the best day, drying inside, and what's hanging up
// Loaded by index.html after indoors-damp.js (classic script, deferred). All names are global.
//
// Drying is added up hour by hour. An hour's drying is how thirsty the air is (vapour pressure deficit, kPa) times how much
// air moves past, plus sun on a line in the open. Light things (shirts, sheets) are dry at WASH_LIGHT, heavy ones at WASH_HEAVY.
// Comfort Score plays no part: a breezy 15° day is good for washing.
var WASH_LIGHT=4,WASH_HEAVY=11;
var WASH_WET_MM=0.2;                     // rain under this in an hour doesn't count
var WASH_KEY="wash_prefs";

// ── Preferences ────────────────────────────────────────────────────────────
// out: "line" in the open, "cover" a verandah or deck, "none". room: a room id, or "" for whichever's best.
// dry: a tumble dryer for "none", "some" (socks, towels) or "all". up: washing outside now, {t, la, lo}
function washPrefs(){
  var p={out:"line",room:"",dry:"none",up:null};
  try{var o=JSON.parse(localStorage.getItem(WASH_KEY)||"{}")||{};
    if(/^(line|cover|none)$/.test(o.out))p.out=o.out;if(/^(none|some|all)$/.test(o.dry))p.dry=o.dry;if(typeof o.room==="string")p.room=o.room;
    if(o.up&&o.up.t>Date.now()-36*3600000&&o.up.t<=Date.now()+60000)p.up=o.up;
  }catch(e){}
  return p;
}
function washPut(p){try{localStorage.setItem(WASH_KEY,JSON.stringify(p));}catch(e){showToast("Couldn’t save — storage is full or blocked");}}
function washSet(k,v){var p=washPrefs();p[k]=v;washPut(p);setSums();}
function washPrefsRender(){
  var el=document.getElementById("wash-prefs");if(!el)return;
  var p=washPrefs(),rs=indLoad().filter(function(r){return!r.del;});
  var seg=function(l,sm,k,opts){return"<div class='set-row set-row-w'><div class='set-row-l'>"+l+(sm?"<small>"+sm+"</small>":"")+"</div><div class='set-seg' role='group'>"+opts.map(function(o){
    return"<button type='button' class='unit-btn"+(o[0]===p[k]?" active":"")+"' aria-pressed='"+(o[0]===p[k])+"' onclick='washSet(\""+k+"\",\""+o[0]+"\")'>"+o[1]+"</button>";}).join("")+"</div></div>";};
  var h=seg("Outside, I use","Under cover means a deck, verandah or carport that’s open at the sides","out",[["line","Open line"],["cover","Under cover"],["none","Neither"]])
    +"<div class='set-row'><label class='set-row-l' for='wash-room'>Inside, I use"+(rs.length?"":"<small>Add your rooms in Indoors to choose one</small>")+"</label><select id='wash-room' class='wash-sel' onchange='washSet(\"room\",this.value)'><option value=''>Whichever’s best</option>"
    +rs.map(function(r){return"<option value='"+indEsc(r.id)+"'"+(r.id===p.room?" selected":"")+">"+indEsc(r.name)+"</option>";}).join("")+"</select></div>"
    +seg("Tumble dryer","Small things means socks, towels and the like","dry",[["none","None"],["some","Small things"],["all","Everything"]]);
  if(el._h!==h){el.innerHTML=h;el._h=h;}
}
function washSum(){var p=washPrefs(),r=p.room&&indRoom(p.room);return({line:"Open line",cover:"Under cover",none:"Inside only"})[p.out]+(r?", "+r.name.toLowerCase():"")+(p.dry==="none"?"":", dryer"+(p.dry==="some"?" for small things":""));}
function washHeavy(p){return p.dry==="some"?"jeans and jumpers":"jeans and towels";}

// ── Outside ────────────────────────────────────────────────────────────────
function washRate(t,dp,w,uv,cover){
  var v=Math.max(0,(airEs(t)-airEs(Math.min(t,dp)))/10),r=v*(0.5+0.04*Math.min(w,35)*(cover?0.7:1))+(cover?0:Math.min(1,uv/8)*0.9*Math.min(1,v/0.5));
  return t<=0?r*0.2:r;
}
// Each hour from i0: how fast it dries, and why not if it's no good (no)
function washHours(fc,i0,cover){
  var H=fc.hourly,D=fc.daily,out=[],live=fcNowIdx(fc),L=window._LW||{};
  for(var i=i0;i<H.time.length;i++){
    var g=function(k){var a=H[k];return a&&a[i]!=null?a[i]:null;},t=g("temperature_2m"),dp=g("dew_point_2m"),w=g("wind_speed_10m")||0,mm=g("precipitation"),c=g("weather_code")||0;if(t==null||dp==null)break;
    if(i===live&&L.temp!=null&&L.effDP!=null){t=L.temp;dp=L.effDP;if(L.wind!=null)w=L.wind;if(L.wxCode>=51)c=Math.max(c,L.wxCode);}
    var iso=H.time[i],d=D.time.indexOf(iso.slice(0,10)),sr=d>=0&&D.sunrise[d],ss=d>=0&&D.sunset[d],q=window._AQ&&window._AQ.hourly,k=q&&q.time?q.time.indexOf(iso):-1,aq=k>=0&&q.us_aqi?q.us_aqi[k]||0:0,gu=g("wind_gusts_10m")||0;
    var wet=c>=51&&(mm==null||mm>=WASH_WET_MM),day=sr&&ss?iso.slice(0,13)>=sr.slice(0,13)&&iso.slice(0,13)<ss.slice(0,13):+iso.slice(11,13)>=7&&+iso.slice(11,13)<18;
    if(+iso.slice(11,13)<7&&iso.slice(0,10)!==H.time[Math.max(0,live)].slice(0,10))day=false;      // nobody's hanging it out at dawn a day ahead
    var no=!day?"dark":c>=95?"storm":wet&&(!cover||w>=20||gu>=40)?"wet":aq>100?"smoke":gu>=(cover?50:65)?"wind":t<=0?"ice":Math.min(t,t-dp)<1.5&&t-dp<1.5?"damp":"";
    out.push({i:i,iso:iso,t:t,dp:dp,rain:wet,no:no,r:washRate(t,dp,w,g("uv_index")||0,cover),hr:+iso.slice(11,13)});
  }
  return out;
}
// The stretches of one day when washing can be out. lt and hv: hours from the start until light and heavy things are dry
function washRun(hs,from,frac){
  var s=null,out=[];
  for(var k=from;k<=hs.length;k++){
    var h=hs[k],ok=h&&!h.no&&(!s||h.iso.slice(0,10)===s.day);
    if(!s&&ok&&h.r>=0.2)s={k:k,day:h.iso.slice(0,10),off:k===0?frac:0,sum:0,len:0,lt:null,hv:null};
    if(!s)continue;
    if(ok){
      var w=k===s.k?1-s.off:1,a=s.sum+h.r*w;
      if(s.lt==null&&a>=WASH_LIGHT)s.lt=s.len+(WASH_LIGHT-s.sum)/h.r;
      if(s.hv==null&&a>=WASH_HEAVY)s.hv=s.len+(WASH_HEAVY-s.sum)/h.r;
      s.sum=a;s.len+=w;
    }else{s.end=k;s.why=h?h.no||"dark":"dark";s.hs=hs;out.push(s);s=null;if(h&&!h.no)k--;}
  }
  return out;
}
function washBest(a){return a.slice().sort(function(x,y){var v=function(s){return s.hv!=null?100-s.hv*0.01:s.lt!=null?50+s.sum:s.sum;};return v(y)-v(x);})[0]||null;}
// A clock time, x hours after a stretch starts, to the half hour: "10:30am"
function washAt(s,x){return washClock(s.hs[s.k].hr+s.off+x);}
function washClock(h){var m=Math.round(h*2)*30,H=Math.floor(m/60)%24,M=m%60;return M===0&&H===0?"midnight":M===0&&H===12?"midday":(H%12||12)+(M?":30":"")+(H<12?"am":"pm");}
function washDay(iso,n){return n===0?"today":n===1?"tomorrow":new Date(iso+"T12:00:00Z").toLocaleDateString("en-AU",{weekday:"long",timeZone:"UTC"});}
var WASH_WHY={wet:"before the rain",storm:"before the storm",wind:"before the wind picks up",smoke:"before the air gets smoky",ice:"before it freezes",damp:"before the air turns damp",dark:"before the evening damp"};
function washPlan(fc,p){
  var i0=fcNowIdx(fc),mn=placeMinNow(fc),cover=p.out==="cover";if(i0<0)i0=0;
  var hs=washHours(fc,i0,cover);if(!hs.length)return null;
  var runs=washRun(hs,0,mn==null?0:(mn%60)/60),today=hs[0].iso.slice(0,10),days=[];
  for(var n=0;n<6;n++){
    var iso=new Date(Date.parse(today)+n*864e5).toISOString().slice(0,10),dh=hs.filter(function(h){return h.iso.slice(0,10)===iso;});
    var lit=dh.filter(function(h){return h.no!=="dark";});if(!dh.length||n>0&&lit.length<8||n===0&&!lit.length&&!dh.length)continue;
    var b=washBest(runs.filter(function(s){return s.day===iso;})),c={};lit.forEach(function(h){if(h.no)c[h.no]=(c[h.no]||0)+1;});
    var why=Object.keys(c).sort(function(x,y){return c[y]-c[x];})[0]||(lit.length?"slow":"dark");
    days.push({n:n,iso:iso,s:b,why:why,q:!b||b.sum<WASH_LIGHT/2?0:b.lt==null?1:b.hv==null?2:b.hv<=6.5?4:3});
  }
  return{hs:hs,days:days,runs:runs};
}
var WASH_Q=["Not outside","Won’t finish","Light things only","Good","Great"],WASH_QC=["#c03020","#b06010","#7a7000","#3a9a2a","#1a7a3a"];
var WASH_NO={wet:"rain",storm:"storms",wind:"too windy",smoke:"poor air quality",ice:"freezing",damp:"damp air",slow:"too cool and damp",dark:"the sun’s down"};

// ── Inside ─────────────────────────────────────────────────────────────────
var _washIn={at:0,rooms:[],busy:false};
function washRooms(){
  if(!airAtHome()||!indLoad().length){_washIn={at:Date.now(),rooms:[]};return Promise.resolve();}
  return indForecast().then(function(r){
    var o=[];indLoad().forEach(function(m){if(m.del)return;try{var pl=indPlan(m,r.fc,r.aq),S=pl&&pl.hours.length?dmpState(m,pl,r.fc):null;if(S)o.push(washRoom(m,pl,S,r.fc));}catch(e){console.warn("washing",e);}});
    _washIn={at:Date.now(),rooms:o};
  }).catch(function(){});
}
// How long a load would take in this room, hour by hour: a fire, the dehumidifier, the aircon, a fan, or nothing
function washRoom(room,pl,S){
  var H=pl.hours,has=indHas(room,"dehum"),fan=indHas(room,"fan"),cur=pl.cur||{},fireNow=pl.curSt==="heat"&&indBurns(pl.curDev||indHeaters(room)[0]),speed=S.rate?Math.max(0.7,Math.min(1.3,S.rate/5)):1;
  var sum=0,lt=null,hv=null,use={},rate0=0;
  for(var k=0;k<36;k++){
    var h=H[Math.min(k,H.length-1)],T=h.Rn,es=airEs(T),e=S.run[Math.min(k,H.length-1)],m,f;
    if(k===0&&fireNow||h.act==="heat"&&indBurns(h.dev)){m="fire";f=0.55;e=Math.min(e+2,0.65*es);}
    else if(k===0&&pl.curSt==="cool"||h.act==="cool"){m="cool";f=0.6;e=Math.min(e+1.5,airEs(13.5));}
    else if(has){m="dehum";f=0.8*speed;e=Math.min(e+1,0.52*es);}
    else if(fan){m="fan";f=0.8;e=Math.min(e+3,0.85*es);}
    else{m="none";f=0.35;e=Math.min(e+3,0.85*es);}
    var r=Math.max(0.02,(es-e)/10*f);if(k===0)rate0=r;if(k<4)use[m]=(use[m]||0)+1;
    if(lt==null&&sum+r>=WASH_LIGHT)lt=k+(WASH_LIGHT-sum)/r;if(hv==null&&sum+r>=WASH_HEAVY)hv=k+(WASH_HEAVY-sum)/r;
    sum+=r;
  }
  var main=use.fire?"fire":Object.keys(use).sort(function(a,b){return use[b]-use[a];})[0];
  return{room:room,lt:lt,hv:hv,m:main,fireNow:fireNow,fireAt:!fireNow&&use.fire?H.filter(function(h){return h.act==="heat"&&indBurns(h.dev);})[0]:null,has:has,dOn:!!(cur.dehum&&cur.dehum.on),damp:S.known&&S.rh>=DMP_HI&&!cur.wash,rh:S.rh,known:S.known,t:H[0].R,r0:rate0,
    evap:!!(cur.evap&&cur.evap.on)||H[0].act==="evap",up:cur.wash&&cur.wash.on?cur.wash.since:null};
}
function washPick(p){
  var R=_washIn.rooms;if(!R.length)return null;
  var c=p.room&&R.filter(function(x){return x.room.id===p.room;})[0];if(c)return c;
  return R.slice().sort(function(a,b){var v=function(x){return(x.hv==null?40:x.hv)+(x.damp&&!x.has?15:0)+(x.evap?20:0);};return v(a)-v(b);})[0];
}
function washLen(x){if(x==null)return"more than a day and a half";var n=Math.max(1,Math.round(x));return n>=22?"about a day"+(n>=28?" and a half":""):"about "+n+" hour"+(n>1?"s":"");}
function washRoomName(r){var n=r.name;return/^(the|my|our) /i.test(n)||/['’]s\b/.test(n)?indEsc(n):"the "+indEsc(/^[A-Z][a-z]/.test(n)?n.charAt(0).toLowerCase()+n.slice(1):n);}
function washInside(p){
  var x=washPick(p),dry=p.dry==="all"?" Or use the dryer.":p.dry==="some"?" Socks and towels can go in the dryer.":"";
  if(!x)return{head:"Dry it inside",body:"Use a warm room with space around the airer. With a dehumidifier, shut the window and door. Without one, open the window a little and point a fan at it. Expect most of a day for "+washHeavy(p)+"."+dry
    +(indLoad().length?"":" <button type='button' class='air-a' onclick='openIndoors()'>Add your rooms for better times ›</button>"),x:null};
  var b="",t=" "+(x.lt==null&&x.hv==null?"It will be slow: more than a day and a half.":"Allow "+washLen(x.lt)+" for shirts and sheets, and "+washLen(x.hv)+" for "+washHeavy(p)+"."),keep=" Keep the airer at least a metre from the fire, and don’t hang anything over it.";
  var when=x.fireAt?indHr(window._FC,x.fireAt.i):"";
  if(x.evap)b="The evaporative cooler puts water into the air, so washing will dry slowly in here while it’s on.";
  else if(x.m==="fire")b=(x.fireNow?"The fire’s going, so let it do the drying.":"You’re due to light the fire about "+when+", and that will do most of the drying.")+keep+(x.has?" If anything’s still damp when it dies down, run the dehumidifier on its laundry setting.":"");
  else if(x.m==="cool")b="The aircon takes water out of the air as it cools, so put the airer where it blows."+(x.has?" If you turn the aircon off, switch to the dehumidifier on its laundry setting.":"");
  else if(x.m==="dehum")b=(x.dOn?"Leave the dehumidifier on, using its laundry setting":"Run the dehumidifier on its laundry setting")+", with the window and door shut.";
  else b=(x.m==="fan"?"Point the fan at the airer and ":"Space things out, and ")+"open the window a little so the damp air can get out.";
  if(x.damp&&!x.has&&x.m!=="fire")b+=" The room’s already damp, about "+dmpPct(x.rh)+", so use somewhere drier if you can.";
  return{head:"Dry it in "+washRoomName(x.room),body:b+t+dry,x:x};
}

// ── What's hanging up ──────────────────────────────────────────────────────
// Outside is kept with the preferences. Inside it's a switch on the room (k "wash"), so Indoors knows about it too.
function washUpOut(p){var u=p.up;if(!u||window._currentLat==null)return null;return haversineKm(+u.la,+u.lo,+window._currentLat,+window._currentLon)<30?u:null;}
function washUpIn(){var o=null;indLoad().forEach(function(r){if(r.del||o)return;var w=indStateAt(indEvents(r),Date.now()).wash;if(w&&w.on&&Date.now()-w.since<48*3600000)o={room:r,t:w.since};});return o;}
function washIsRoom(room){var p=washPrefs();return p.room===room.id||(room.events||[]).some(function(e){return e.k==="wash"&&!e.del&&Date.now()-e.t<60*864e5;});}
function washHang(id){
  var was=washUpIn();if(was&&was.room.id!==id){indSwitch(was.room,"wash",false,Date.now(),"g"+Date.now().toString(36));indPutEv(was.room);}
  if(id){var r=indRoom(id);if(!r)return;indSwitch(r,"wash",true,Date.now(),"g"+Date.now().toString(36));indPutEv(r);}
  var p=washPrefs();p.up=id?null:{t:Date.now(),la:Math.round(window._currentLat*10)/10,lo:Math.round(window._currentLon*10)/10};washPut(p);washAgain();
}
function washDone(id){
  if(id){var r=indRoom(id);if(r){indSwitch(r,"wash",false,Date.now(),"g"+Date.now().toString(36));indPutEv(r);}}
  else{var p=washPrefs();p.up=null;washPut(p);}
  washAgain();
}
function washDehum(id){var r=indRoom(id);if(!r)return;indSwitch(r,"dehum",true,Date.now(),"g"+Date.now().toString(36));indPutEv(r);washAgain();}
function washAgain(){washBtn();checkWashing();}
// Washing that's outside: how dry it should be, and when to bring it in
function washOutNow(fc,p,u){
  var cover=p.out==="cover",i0=fcNowIdx(fc),off=(Date.now()-u.t)/3600000,mn=placeMinNow(fc),fr=mn==null?0:(mn%60)/60,a=i0-(off-fr),sum=0;     // a: when it went out, in hourly steps
  var hs=washHours(fc,Math.max(0,Math.floor(a)),cover),k0=Math.max(0,Math.floor(a)),lt=null,hv=null,end=null,soaked=false;
  for(var k=0;k<hs.length;k++){
    var h=hs[k],s=k===0?Math.max(0,a-k0):0,x=k0+k,r=h.r,past=x+1<=i0+fr;
    if(!past&&end==null&&h.no&&x>=i0)end={k:k,x:Math.max(x,i0+fr),why:h.no,now:x===i0};
    if(h.rain&&!cover){if(x<=i0){sum=0;soaked=true;lt=hv=null;}r=0;}
    if(end&&x>=end.x&&!past&&!end.now)break;
    if(lt==null&&sum+r*(1-s)>=WASH_LIGHT)lt=x+s+(WASH_LIGHT-sum)/r;if(hv==null&&sum+r*(1-s)>=WASH_HEAVY)hv=x+s+(WASH_HEAVY-sum)/r;
    sum+=r*(1-s);if(end&&end.now)break;
  }
  var now=i0+fr,say=function(v){return v==null?null:v<=now+0.1?"now":washClock(+fc.hourly.time[Math.floor(v)].slice(11,13)+v%1);},bring=end?(end.now?"now":washClock(+fc.hourly.time[Math.floor(end.x)].slice(11,13)+end.x%1)):null;
  return{lt:say(lt),hv:say(hv),end:end,bring:bring,soaked:soaked};
}
function washBtn(){
  var b=document.getElementById("washing-btn"),fc=window._FC;if(!b||!fc)return;
  var p=washPrefs(),u=washUpOut(p),t="Washing";
  try{if(u){var o=washOutNow(fc,p,u);t=o.end&&o.end.now||o.hv==="now"?"Bring washing in":o.bring?"Washing: in by "+o.bring:"Washing’s out";}else if(airAtHome()&&washUpIn())t="Washing’s drying";}catch(e){}
  b.innerHTML="<span class='action-btn-icon'>&#129530;</span>"+t;
}

// ── The pop-up ─────────────────────────────────────────────────────────────
function washCard(col,head,body,btns){return"<div class='ind-adv' style='border-color:"+hzRgba(col,0.45)+";background:"+hzRgba(col,0.08)+"'><div class='ind-adv-h' style='color:"+col+"'>"+head+"</div><div class='ind-adv-b'>"+body+"</div>"+(btns?"<div class='ind-chips wash-b'>"+btns+"</div>":"")+"</div>";}
function washUp1(s){return s.charAt(0).toUpperCase()+s.slice(1);}
function washHtml(){
  var fc=window._FC,p=washPrefs(),P=washPlan(fc,p),out=[],hvN=washHeavy(p),cover=p.out==="cover",blue="#2a8fb4";if(!P)return null;
  var put=cover?"Put the airer out":"Hang it out",day0=P.days[0],T=day0&&day0.n===0?day0:null,good=P.days.filter(function(d){return d.n>0&&d.q>=3;})[0],u=washUpOut(p),In=airAtHome()?washUpIn():null,ins=washInside(p),outOk=false;
  // What's up now
  if(u){
    var o=washOutNow(fc,p,u),all=o.hv==="now",st=o.soaked&&!o.lt?"It’s been rained on, so it’s starting again.":all?"Everything should be dry.":(o.lt==="now"?"Shirts and sheets should be dry now":o.lt?"Shirts and sheets should be dry by about "+o.lt:"Shirts and sheets probably won’t dry in time")+(o.hv?", and "+hvN+" by about "+o.hv+".":o.lt?", but "+hvN+" won’t be.":".");
    out.push(washCard(all?"#1a7a3a":o.end&&o.end.now?"#c03020":blue,"🧺 Washing’s been outside since "+indClock(u.t),st+" "+(o.end&&o.end.now?"Bring it in now: "+({wet:"it’s raining",storm:"there’s a storm about",wind:"it’s too windy",smoke:"the air’s smoky",ice:"it’s freezing",damp:"the air’s damp",dark:"it’s dark and will get damp again"})[o.end.why]+".":o.bring?"Bring it in by "+o.bring+", "+WASH_WHY[o.end.why]+".":""),
      "<button onclick='washDone()'>Brought in</button>"+(ins.x&&!all?"<button onclick='washHang(\""+ins.x.room.id+"\")'>Finish it in "+washRoomName(ins.x.room)+"</button>":"")));
  }
  if(In){
    var x=_washIn.rooms.filter(function(z){return z.room.id===In.room.id;})[0],el=(Date.now()-In.t)/3600000,left=function(n){return n==null?null:n-el;},a=x?left(x.lt):null,b=x?left(x.hv):null,w=function(v){return indClock(Math.round((Date.now()+v*3600000)/1800000)*1800000);};
    var txt=!x?"Working out how long it needs…":b!=null&&b<=0.3?"Everything should be about dry.":a==null?"It’ll be slow to dry as the room is now.":(a<=0.3?"Shirts and sheets should be about dry":"Shirts and sheets should be dry by about "+w(a))+(b!=null?", and "+hvN+" by about "+w(b)+".":". "+washUp1(hvN)+" will take more than a day and a half.");
    out.push(washCard(blue,"🧺 Washing’s been in "+washRoomName(In.room)+" since "+indClock(In.t),txt+(x&&x.has&&!x.dOn&&!x.fireNow&&x.m!=="cool"?" That’s with the dehumidifier on, and it’s off at the moment.":"")+(x&&x.fireNow?" Keep it at least a metre from the fire.":""),
      "<button onclick='washDone(\""+In.room.id+"\")'>Put away</button>"+(x&&x.has&&!x.dOn&&!x.fireNow?"<button onclick='washDehum(\""+In.room.id+"\")'>Dehumidifier’s on now</button>":"")));
  }
  // Outside
  if(p.out!=="none"){
    var s=T&&T.s,q=T?T.q:0,tm=P.days.filter(function(d){return d.n===1;})[0],head,body,col,next=good?washUp1(washDay(good.iso,good.n))+(good.n===1?" looks":" is the next day that looks")+" "+(good.q===4?"great":"good")+": "+(cover?"put the airer":"hang it")+" out at "+washAt(good.s,0)+" and everything should be dry by about "+washAt(good.s,good.s.hv)+".":"";
    var start=s&&s.k>0?"from "+washAt(s,0):"now",dark=(P.hs[0].no==="dark"||P.hs[0].hr>=17)&&(!T||q===0),dawn=P.hs[0].no==="dark"&&s;
    if(q>=2){
      outOk=q>=3;col=WASH_QC[q];head=put+" "+start;
      body=(s.k>0&&!dawn?({wet:"It’s wet until then. ",storm:"There’s a storm about until then. ",damp:"The air’s too damp before that. ",smoke:"The air’s too smoky before that. ",wind:"It’s too windy before that. ",ice:"It’s freezing until then. "})[P.hs[0].no]||"It won’t dry much before that. ":"")
        +"Shirts and sheets should be dry by about "+washAt(s,s.lt)+(s.hv!=null?", and "+hvN+" by about "+washAt(s,s.hv)+".":", but "+hvN+" won’t be.")+" Bring everything in by "+washAt(s,s.len)+", "+WASH_WHY[s.why]+"."
        +(s.hv==null&&next?" "+next:"");
    }else if(q===1){
      col=WASH_QC[1];head="Start it outside, finish it inside";body="There’s only time for it to part-dry. "+(start==="now"?put+" now":put+" "+start)+", and bring it in by "+washAt(s,s.len)+", "+WASH_WHY[s.why]+"."+(next?" "+next:"");
    }else if(dark&&tm&&tm.q>=2){
      outOk=true;col="#5a8aa8";head=put+" tomorrow from "+washAt(tm.s,0);body="Shirts and sheets should be dry by about "+washAt(tm.s,tm.s.lt)+(tm.s.hv!=null?", and "+hvN+" by about "+washAt(tm.s,tm.s.hv)+".":", but "+hvN+" won’t be.")+" Bring it in by "+washAt(tm.s,tm.s.len)+", "+WASH_WHY[tm.s.why]+".";
    }else{
      col="#c03020";head=dark?"Tomorrow’s not a drying day":"Not outside today";var wy=dark?tm&&tm.why:T&&T.why;
      body=({wet:"It’s too wet.",storm:"Storms are about.",wind:cover?"It’s windy enough to blow an airer over.":"It’s too windy.",smoke:"The air’s too smoky, and the smell would get into everything.",ice:"It’s too cold: washing would freeze.",damp:"The air’s too damp for anything to dry.",dark:"The sun’s down.",slow:"It’s too cool, still or damp for much to dry."})[wy]||"It won’t dry much.";
      body+=next?" "+next:" None of the next few days looks good enough for "+hvN+".";
    }
    if(!u&&(!In||q>=2))out.push(washCard(col,(q>=2||dark&&outOk?(cover?"🌤️ ":"☀️ "):"⛅ ")+head,body+(window._washWind?" <b>"+window._washWind+"</b>":""),dark||q===0?"":"<button onclick='washHang()'>"+(In?"Moved outside":"It’s out now")+"</button>"));
    // The days ahead
    out.push("<div class='wash-days'>"+P.days.slice(0,5).map(function(d){var s=d.s,n=d.n===0?"Today":new Date(d.iso+"T12:00:00Z").toLocaleDateString("en-AU",{weekday:"short",timeZone:"UTC"});
      return"<div><b>"+n+"</b><span style='color:"+WASH_QC[d.q]+"'>"+WASH_Q[d.q]+"</span><small>"+(d.q===0?washUp1(WASH_NO[d.why]||""):washAt(s,0)+" to "+washAt(s,s.hv!=null&&d.q>=3?s.hv:s.len))+"</small></div>";}).join("")+"</div>");
  }
  // Inside
  var hang=ins.x&&!In?"<button onclick='washHang(\""+ins.x.room.id+"\")'>It’s hanging up in there now</button>":"";
  if(!In&&!u)out.push(outOk?"<details class='wash-in'><summary>🏠 Drying it inside instead?</summary>"+washCard(blue,ins.head,ins.body,hang)+"</details>":washCard(blue,"🏠 "+ins.head,ins.body,hang));
  out.push("<div class='air-f'><p>"+(cover?"Outside times are for under cover, so they leave out the sun and only count rain that could blow in. ":"")+"Shirts and sheets mean light things; heavy or crowded loads take longer.</p><button type='button' class='air-a' onclick='washPrefsOpen()'>How you dry washing ›</button></div>");
  return out.join("");
}
function washPrefsOpen(){closePop();openSettings("wash");}
function washShow(html){document.getElementById("pop-ttl").textContent="Will washing dry? 🧺";document.getElementById("pop-body").innerHTML="<div class='washing-reason ind'>"+html+"</div>";document.getElementById("pop-ov").classList.add("open");}
function checkWashing(again){
  var fc=window._FC;if(!fc)return;
  window._washWind="";
  var i0=fcNowIdx(fc);
  if(i0>=0){
    var ix=[];for(var k=i0;k<=i0+12&&k<fc.hourly.time.length;k++)ix.push(k);
    var W=windOver(fc,ix);
    if(W.lvl)window._washWind=(tcActive()?"🌀 Cyclone winds":"💨 "+windName(W.lvl))+" from "+fcHourLabel(fc,W.first)+", gusting to "+Math.round(W.gust)+" km/h. Dry it inside, and bring the airer or line in.";
  }
  var h=washHtml();if(!h)return;
  washShow(h);
  // Rooms take a moment, as they need Indoors' own forecast
  if(again!==true&&airAtHome()&&indLoad().length)washRooms().then(function(){
    if(!document.getElementById("pop-ov").classList.contains("open")||document.getElementById("pop-ttl").textContent.indexOf("Will washing")!==0)return;
    var d=document.querySelector(".wash-in"),o=d&&d.open,n=washHtml();if(n){washShow(n);d=document.querySelector(".wash-in");if(d&&o)d.open=true;}
  });
}
// From the numbers typed in by hand: no forecast, so these conditions are taken to last
function checkWashingManual(){
  var v=function(id,d){var x=parseFloat(document.getElementById(id).value);return isNaN(x)?d:x;},p=washPrefs(),t=fromDisp(v("m-temp",toDisp(20))),dp,w=v("m-wind",0);
  if(document.getElementById("m-mode").value==="dp")dp=fromDisp(v("m-dp",toDisp(10)));
  else{var g=Math.log(Math.max(1,v("m-rh",60))/100)+17.62*t/(243.12+t);dp=243.12*g/(17.62-g);}
  dp=Math.min(t,dp);
  var r=washRate(t,dp,w,3,p.out==="cover"),lt=WASH_LIGHT/r,hv=WASH_HEAVY/r,col=hv<=5?WASH_QC[4]:hv<=9?WASH_QC[3]:lt<=8?WASH_QC[2]:WASH_QC[0];
  washShow(t<=0?washCard("#5a8aa8","❄️ Too cold to dry outside","Washing would freeze on the line, so dry it inside.")
    :lt>10?washCard(WASH_QC[0],"Won’t dry outside in this",(airRH(t,dp)>=85?"The air’s already close to full of water":w<8?"It’s too cool and still":"It’s too cool and damp")+", so even shirts would take more than a day’s drying.")
    :washCard(col,hv<=9?"Good drying weather":"Light things only","Shirts and sheets should take "+washLen(lt)+(hv<=12?", and "+washHeavy(p)+" "+washLen(hv)+".":", but "+washHeavy(p)+" won’t dry in a day."))
    +"<div class='air-f'><p>This uses the numbers you typed, as if they last all day. Rain and sunset aren’t checked.</p></div>");
}
