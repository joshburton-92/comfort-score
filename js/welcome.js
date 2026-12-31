// Comfort Score · welcome.js — the welcome tour, and one-page "What's new" notes after big updates
// Loaded by index.html after scene.js and before init.js (classic script, deferred). All names are global.
//
// comfort_onboarded remembers what has been seen (it syncs, so one device is enough): "2" is this tour, "2:<id>" adds the
// last What's new note. To announce something big, fill in WEL_NEWS with a new id; everyone then sees that one page once.
var WEL_VER=2;
var WEL_NEWS=null;             // e.g. {id:"2027-03",icon:"🌊",title:"What’s new",lines:["First thing.","Second thing."]}
var _wel=null;                 // while it's open: {pages, i, fresh}
function welcomeSeen(){try{return(localStorage.getItem("comfort_onboarded")||"").split(":");}catch(e){return[String(WEL_VER)];}}
// What to show at start-up: "tour", "news" or "" for nothing. A shared link to a place or a lesson goes straight there.
function welcomeDue(){
  if(/[?&]lat=/.test(location.search)||/^#(learn|climate)/.test(location.hash))return"";
  var s=welcomeSeen();
  return!(+s[0]>=WEL_VER)?"tour":WEL_NEWS&&s[1]!==WEL_NEWS.id?"news":"";
}
function welcomeHasPlace(){try{return!!(localStorage.getItem("default_loc")||window._FC);}catch(e){return false;}}

// The sky behind each page, dawn to night: sun height, how far east (+) or west (−) of the middle, morning, cloud
var WEL_SKY={dawn:[-4,85,1,.3],rise:[4,74,1,.25],am:[28,42,1,.2],noon:[64,4,1,.5],pm:[24,-40,0,.3],set:[1.5,-66,0,.45],dusk:[-6,-80,0,.2],night:[-34,0,0,0]};
function welcomeSky(k){
  var v=WEL_SKY[k],lat=window._FC&&_FC.latitude!=null?_FC.latitude:-30;
  if(lat===-30)try{var d=JSON.parse(localStorage.getItem("default_loc")||"{}");if(isFinite(+d.lat)&&+d.lat)lat=+d.lat;}catch(e){}
  var az=function(r){return((lat<0?r:180-r)+360)%360;};
  return{lat:lat,sun:{alt:v[0],az:az(v[1])},moon:{alt:v[0]<-5?48:-20,az:az(-28)},lit:.42,wax:true,am:!!v[2],wind:10,storm:false,fog:false,snow:false,rate:0,cloud:v[3],haze:0};
}
function welcomeTile(l,v,s,tap){return"<div class='cond-tile'"+(tap?" style='border-width:1.5px;border-color:color-mix(in srgb,var(--text-sec) 45%,transparent)'":"")+"><div class='cond-lbl'>"+l+(tap?" ›":"")+"</div><div class='cond-val'>"+v+"</div><div class='cond-sub'>"+s+"</div></div>";}
function welcomeOrb(){return"<div class='wl-orb'><div class='wl-ring'></div><img src='icons/icon-192.png' alt=''/><div class='wl-shine'></div></div>";}
function welcomePages(fresh){
  var old=!fresh,d=airDeg,P=[];
  P.push({sky:"dawn",art:welcomeOrb(),title:old?"Welcome to the new Comfort Score":"Welcome to Comfort Score",
    lines:["One number from 0 to 100 for how comfortable it is outside, based on what feels right to <b>you</b>."].concat(old?["There’s a lot that’s new, so here’s a quick look around. Your settings are just as you left them."]:["Here’s a quick look around. It takes about a minute."])});
  P.push({sky:"rise",art:"<div class='wl-score' id='wl-score'></div>",title:"Your score",run:welcomeCount,
    lines:["Temperature, humidity and wind, weighed against the temperatures <b>you</b> find hot and cold. Tap the ring to see what’s taking points off.",
      "<span class='wl-key'>"+[["Very poor",0],["Poor",1],["Moderate",2],["Good",3],["Excellent",4]].map(function(x){return"<span><i style='background:"+SBANDS[x[1]].col+"'></i>"+x[0]+"</span>";}).join("")+"</span>"]});
  P.push({sky:"am",art:"<div class='wl-demo'><div class='wl-pills'><span class='ann ann-cool'>cool 🌬️</span><span class='ann ann-breeze'>gentle breeze 🍃</span><span class='ann ann-uv'>UV high 🧴</span></div><div class='cond-grid'>"
      +welcomeTile("Dew point",d(9),"58% humidity",1)+welcomeTile("UV index","7","High",1)+welcomeTile("Sunset","8:29pm","🌅 Good",1)+"</div></div>",title:"Right now",
    lines:["Tap the pills and tiles to find out more. “Cool 🌬️” opens a pop-up on what the air is doing, for example.","<b>Official warnings</b> appear at the top for Australia, the US, the UK and Ireland, and you can read each one in full."]});
  P.push({sky:"noon",art:"<div class='wl-demo wl-days'>"+[["Fri","☀️",24,13,92],["Sat","⛅",31,17,68],["Sun","🌧️",18,11,74]].map(function(x){
      return"<div class='wl-day'><small>"+x[0]+"</small><em>"+x[1]+"</em><b>"+d(x[2])+"</b><span>"+d(x[3])+"</span><strong style='--rc:"+scoreInfo(x[4]).col+"' class='ring-num'>"+x[4]+"</strong></div>";}).join("")+"</div>",title:"The forecast",
    lines:["Tap a day for its story, then any hour for the detail: score, rain, wind, UV and what to wear.","The <b>map</b> underneath shows the temperature or comfort score of places nearby."]});
  P.push({sky:"pm",title:"Everyday tools",tools:1,
    lines:["<span class='wl-tools'>"+[["🧺","Washing","Will it dry, and when to hang it out"],["👕","What to wear","Real clothes, for however long you’ll be out"],["🏠","Indoors","When to open windows or use the aircon"],["🌄","Sky","Sunsets, stars and the aurora"],["🌎","World","How today compares with cities everywhere"]].map(function(x){return"<span class='wl-tool'><i>"+x[0]+"</i><span><b>"+x[1]+"</b><small>"+x[2]+"</small></span></span>";}).join("")+"</span>"]});
  P.push({sky:"set",art:"<div class='wl-demo wl-bars'>"+[81,80,90,98,95,88,84,87,96,99,97,88].map(function(v,i){return"<span><i style='height:"+Math.round((v-55)*1.9)+"px;background:"+SBANDS[bandForScore(v)].col+"'></i><small>"+"JFMAMJJASOND"[i]+"</small></span>";}).join("")+"</div>",title:"Climate and Learn",
    lines:["<b>Climate</b> shows what a place is like all year, and its Liveability Score: how well it would suit you if you lived there.","<b>Learn</b> has short lessons on how weather and climate work."]});
  P.push({sky:fresh?"dusk":"night",title:"Make it yours",setup:1,lines:["<span id='wl-set'></span>"],run:welcomeSetup});
  if(fresh)P.push({sky:"night",art:"<div class='wl-pin'>📍</div>",title:"Where are you?",where:1,
    lines:["Comfort Score needs a place to show the weather for. Your browser will ask before sharing your location, and you can look up anywhere else any time."]});
  return P;
}
// The ring fills and changes colour as it climbs
function welcomeCount(){
  var el=document.getElementById("wl-score"),to=88,t0=null;if(!el)return;
  var show=function(v){var s=scoreInfo(v);el.innerHTML=scoreRing(v)+"<div class='ring-centre'><span class='ring-num' style='--rc:"+s.col+"'>"+v+"</span><span class='ring-lbl' style='--rc:"+s.col+"'>"+s.label+" "+s.emoji+"</span></div>";};
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)return show(to);
  show(0);
  var step=function(t){if(!document.body.contains(el))return;if(t0===null)t0=t;var f=Math.min(1,Math.max(0,(t-t0-250)/1700));show(Math.round(to*(1-Math.pow(1-f,2.2))));if(f<1)requestAnimationFrame(step);};
  requestAnimationFrame(step);
}
// Units, your cold and hot points, and the theme: the same settings as in the cog, saved as you tap
function welcomeSetup(){
  var el=document.getElementById("wl-set");if(!el)return;
  var row=function(l,c){return"<div class='set-row'><div class='set-row-l'>"+l+"</div>"+c+"</div>";},seg=function(a){return"<div class='set-seg' role='group'>"+a.map(function(x){return"<button type='button' class='unit-btn"+(x[1]?" active":"")+"' aria-pressed='"+!!x[1]+"' onclick='"+x[2]+";welcomeSetup()'>"+x[0]+"</button>";}).join("")+"</div>";};
  var step=function(k,v,nm){return"<div class='wl-step'><button type='button' aria-label='"+nm+", lower' onclick='welcomeTemp(\""+k+"\",-1)'>−</button><b aria-live='polite'>"+airDeg(v)+"</b><button type='button' aria-label='"+nm+", higher' onclick='welcomeTemp(\""+k+"\",1)'>+</button></div>";};
  el.innerHTML=row("Temperature",seg([["°C",!useFahrenheit,"setUnit(\"C\")"],["°F",useFahrenheit,"setUnit(\"F\")"]]))
    +row("I feel cold below",step("tlo",_tlo,"I feel cold below"))+row("I feel hot above",step("thi",_thi,"I feel hot above"))
    +"<div class='set-row set-row-w'><div class='set-row-l'>Theme</div><div class='wl-themes'>"+[["auto","Auto"],["light","Light"],["dark","Dark"],["dynamic","Dynamic"]].map(function(t){
      return"<button type='button' class='wl-th"+(THEME===t[0]?" on":"")+"' aria-pressed='"+(THEME===t[0])+"' onclick='setTheme(\""+t[0]+"\");welcomeSetup()'><i class='"+t[0]+"'></i>"+t[1]+"</button>";}).join("")+"</div></div>"
    +"<div class='wl-note'>"+(THEME==="dynamic"?"Dynamic follows the sun and weather where you’re looking, like the sky behind this.":THEME==="auto"?"Auto follows your phone or computer.":"You can change any of this later with the cog ⚙️ at the top right.")+"</div>";
}
function welcomeTemp(k,by){
  var a=document.getElementById("pref-tlo"),b=document.getElementById("pref-thi"),e=k==="tlo"?a:b,lo=Math.round(toDisp(_tlo)),hi=Math.round(toDisp(_thi));
  if(k==="tlo")lo+=by;else hi+=by;
  if(hi-lo<2||toDisp(-15)>lo||toDisp(45)<hi)return;            // cold stays below hot, both within reason
  a.value=lo;b.value=hi;onTempPref();
  var i=document.activeElement,l=i&&i.getAttribute("aria-label");welcomeSetup();
  if(l){var n=document.querySelector("#wl-set [aria-label='"+l+"']");if(n)n.focus();}
}

// ── Opening, moving and closing ────────────────────────────────────────────
// kind: "tour" or "news"
function welcomeOpen(kind){
  if(_wel)return;
  var fresh=!welcomeHasPlace(),pages=kind==="news"&&WEL_NEWS?[{sky:"am",art:"<div class='wl-pin'>"+WEL_NEWS.icon+"</div>",title:WEL_NEWS.title,lines:WEL_NEWS.lines}]:welcomePages(fresh);
  _wel={pages:pages,i:0,fresh:fresh,from:document.activeElement};
  var e=document.createElement("div");e.id="welcome";e.setAttribute("role","dialog");e.setAttribute("aria-modal","true");e.setAttribute("aria-labelledby","wl-t");
  document.body.appendChild(e);document.documentElement.classList.add("welcoming");
  var x=null,y=null;
  e.addEventListener("touchstart",function(v){x=v.touches.length===1?v.touches[0].clientX:null;y=v.touches[0].clientY;},{passive:true});
  e.addEventListener("touchend",function(v){if(x===null)return;var t=v.changedTouches[0],dx=t.clientX-x;if(Math.abs(dx)>55&&Math.abs(dx)>1.6*Math.abs(t.clientY-y))welcomeGo(dx<0?1:-1,true);x=null;},{passive:true});
  welcomeShow(1);
  if(window.appReady)appReady();
}
function welcomeShow(dir){
  var W=_wel,p=W.pages[W.i],n=W.pages.length,last=W.i===n-1,e=document.getElementById("welcome");
  window._sceneFake=welcomeSky(p.sky);sceneUpdate();
  var b=p.where?"<button type='button' class='btn' onclick='welcomeClose(\"search\")'>🔍 Search for a place</button><button type='button' class='btn btn-p' onclick='welcomeClose(\"locate\")'>📍 Use my location</button>"
    :(W.i?"<button type='button' class='btn' onclick='welcomeGo(-1)'>Back</button>":"")+"<button type='button' class='btn btn-p' onclick='"+(last?"welcomeClose()":"welcomeGo(1)")+"'>"+(last?(n===1?"Got it":"Start using Comfort Score"):W.i?"Next":"Take a look")+"</button>";
  e.innerHTML="<div class='wl-top'>"+(p.where&&W.i?"<button type='button' class='wl-skip' onclick='welcomeGo(-1)'>‹ Back</button>":"<span></span>")+(last?"":"<button type='button' class='wl-skip' onclick='welcomeSkip()'>Skip</button>")+"</div>"
    +"<div class='wl-page "+(dir<0?"back":"")+"'>"+(p.art?"<div class='wl-art' aria-hidden='true'>"+p.art+"</div>":"")
    +"<div class='wl-card'><h1 id='wl-t' tabindex='-1'>"+p.title+"</h1>"+p.lines.map(function(l){return"<div class='wl-l'>"+l+"</div>";}).join("")+"</div></div>"
    +"<div class='wl-foot'>"+(n>1?"<div class='wl-dots' role='img' aria-label='Page "+(W.i+1)+" of "+n+"'>"+W.pages.map(function(_,i){return"<i"+(i===W.i?" class='on'":"")+"></i>";}).join("")+"</div>":"")+"<div class='wl-btns"+(p.where?" two":"")+"'>"+b+"</div></div>";
  if(p.run)p.run();
  document.getElementById("wl-t").focus({preventScroll:true});
}
function welcomeGo(by,swipe){
  if(!_wel)return;var i=_wel.i+by;
  if(i<0||i>=_wel.pages.length)return;                          // swiping past the end does nothing: finishing is a tap
  _wel.i=i;welcomeShow(by);
}
// Someone new still needs a place, so Skip takes them to that page
function welcomeSkip(){if(_wel.fresh){_wel.i=_wel.pages.length-1;welcomeShow(1);}else welcomeClose();}
function welcomeClose(then){
  if(!_wel)return;
  try{localStorage.setItem("comfort_onboarded",WEL_VER+(WEL_NEWS?":"+WEL_NEWS.id:""));}catch(e){}
  var from=_wel.from;_wel=null;window._sceneFake=null;
  document.getElementById("welcome").remove();document.documentElement.classList.remove("welcoming");
  applyTheme();sceneUpdate();if(window._LW)reRenderAll();
  if(window._welReload){location.reload();return;}              // settings arrived from another device in the meantime
  if(then==="locate")detectLocation();else if(then==="search"){document.getElementById("live-status").textContent="";openSearch();}
  else if(from&&from.focus&&from!==document.body)from.focus({preventScroll:true});
}
function replayOnboard(){closeSettings();setView("forecast");welcomeOpen("tour");}
document.addEventListener("keydown",function(e){
  if(!_wel)return;
  if(e.key==="Escape"){e.stopPropagation();if(!_wel.pages[_wel.i].where)welcomeSkip();}
  else if(e.key==="ArrowRight")welcomeGo(1);else if(e.key==="ArrowLeft")welcomeGo(-1);
  else if(e.key==="Tab"){                                       // keep the keyboard inside the welcome
    var f=document.querySelectorAll("#welcome button"),a=f[0],z=f[f.length-1],c=document.activeElement;
    if(!document.getElementById("welcome").contains(c)||e.shiftKey&&(c===a||c.id==="wl-t")){e.preventDefault();(e.shiftKey?z:a).focus();}
    else if(!e.shiftKey&&c===z){e.preventDefault();a.focus();}
  }
});
