// Comfort Score · fcmap.js — the forecast map: nearby places' highs and lows, or best comfort score, for each day
// Loaded by index.html (classic script, deferred, in a fixed order). All names are global.
//
// Sits in the Forecast card and shows about 100 km around the loaded place. Only townships are shown:
// those with a climate profile, and others from towns.txt (GeoNames and Natural Earth), spread out by
// distance, height and size. Where there are no towns the map is left empty.
// One Open-Meteo request brings every day, so the day buttons don't fetch anything.
// The loaded place uses the forecast already on screen, so it always matches the day tiles.
// In the card the map stays still, so a thumb scrolls the page past it; Expand allows panning and
// zooming, and fetches towns for whatever is in view.
var FCMAP_KM=100,FCMAP_MAX=20,FCMAP_MAX_EXP=30,FCMAP_TTL=30*60000;
var FCMAP_BUDGET=400;            // most places fetched in an hour, to stay well inside Open-Meteo's free limit
var FCMAP_GAP=44;                // px: closer than this, a place is left out until you zoom in
// Climate profiles that aren't townships: peaks, lakes, capes, homesteads and the like. Add new ones as "Name|State".
var FCMAP_NOT_TOWNS=["Bluff Knoll|WA","Mount Lofty|SA","Lamington NP (O'Reilly's)|QLD","Maatsuyker Island|TAS","Barrington Tops NP|NSW","Mount Buffalo Chalet|VIC","Cradle Valley|TAS","Mount Bartle Frere|QLD","kunanyi / Mount Wellington|TAS","Mount Ossa|TAS","Kosciuszko (summit zone)|NSW","Macquarie Island|External Territory","Mount Woodroffe|SA","St Mary Peak|SA","Mount Remarkable|SA","Newnes|NSW","Spring Mount|SA","Mount William / duwil|VIC","Mount Bogong|VIC","Mount Bryan (summit)|SA","Tobermorey|NT","Legges Tor|TAS","Frenchmans Cap|TAS","Lake Dobson|TAS","Adels Grove (Lawn Hill)|QLD","Bunya Mountains|QLD","King Davids Peak|TAS","Low Rocky Point|TAS","Hartz Peak|TAS","Mount Read|TAS","Cradle Mountain|TAS","Cape Grim|TAS","Mount McKinlay|SA","Mungerannie|SA","Cameron Corner|SA","Emu Junction|SA","Purni Bore (Simpson Desert)|SA","Paney Homestead|SA","Lake Frome|SA","Lake Eyre North|SA","Mount Crawford|SA","Poeppel Corner|SA","Nonning|SA","Lake Mountain|VIC","Campbell Island|Subantarctic","Auckland Island|Subantarctic","Cape Palliser|Wellington","Mont Humboldt|New Caledonia","New Britain Island|Papua New Guinea – Bougainville","Mount Tabwemasana|Vanuatu","Banzaburo-dake (summit)|Japan","Heiss Island|North-Western","Kotelny Island|Far-Eastern","Sredniy Island|Siberian","Isla la Blanquilla|Venezuela","Isla la Tortuga|Venezuela","Gough Island|Tristan da Cunha (UK)","Big Bend NP (Panther Junction)|Texas","Mount Washington|New Hampshire","Caniapiscau|Quebec","Reliance|Northwest Territories","St Matthew Island|Alaska","Attu|Alaska"];
// The towns: one per line as name, latitude and longitude × 200, and size from 0 to 9
var _fmTowns=null,_fmTownsP=null;
function fcMapTowns(){
  if(_fmTownsP)return _fmTownsP;
  return _fmTownsP=fetch("towns.txt?v=1").then(function(r){if(!r.ok)throw new Error(r.status);return r.text();}).then(function(t){
    _fmTowns=t.split("\n").map(function(l){var a=l.split("\t");return{name:a[0],lat:a[1]/200,lon:a[2]/200,size:+a[3]};});
  }).catch(function(){_fmTowns=[];setTimeout(function(){_fmTownsP=null;},60000);});   // carry on with the profile places alone
}
var _fm={map:null,home:null,day:0,mode:"temp",sel:null,exp:false,seen:false,pts:{},picks:[],viewKey:"",layer:null,
  busy:0,err:false,spent:0,spentAt:0,timer:null,anchor:null};
try{if(localStorage.getItem("fcmap_mode")==="comfort")_fm.mode="comfort";}catch(e){}

// ── One place, one day ───────────────────────────────────────────────────────
// High and low as on the day tiles (fcNightLows), and the best hour's score from waking hours;
// for today, from the hours still to come
function fcMapDay(fc,dateStr,today){
  if(!fc||!fc.daily||!fc.hourly)return null;
  var D=fc.daily,H=fc.hourly,i=D.time.indexOf(dateStr);if(i<0)return null;
  var off=(fc.utc_offset_seconds||0)*1000,now=Date.now(),all=[];
  for(var j=0;j<H.time.length;j++){
    if(H.time[j].slice(0,10)!==dateStr||H.temperature_2m[j]==null||H.dew_point_2m[j]==null||H.wind_speed_10m[j]==null)continue;
    all.push(j);
  }
  if(today){var left=all.filter(function(k){return Date.parse(H.time[k]+":00Z")-off>now;});if(left.length)all=left;}
  var awake=all.filter(function(k){return !inSleep(fcMin(H.time[k]));});if(awake.length)all=awake;
  var best=-1,at=-1;
  all.forEach(function(k){var s=calc(H.temperature_2m[k],H.dew_point_2m[k],H.wind_speed_10m[k],(H.precipitation||[])[k]||0).score;if(s>best){best=s;at=k;}});
  var hi=D.temperature_2m_max[i],lo=(D.low_after||[])[i];
  if(lo==null&&D.temperature_2m_min)lo=D.temperature_2m_min[i];
  return{hi:hi,lo:lo,best:at<0?null:best,at:at<0?"":fcHourLabel(fc,at)};
}
function fcMapT(c){return c==null?"–":String(Math.round(toDisp(c))).replace("-","\u2212")+"\u00B0";}
// Pill colour for a high: blue when cold through green and amber to deep red
var FCMAP_RAMP=[[-15,92,74,178],[0,52,112,196],[10,40,146,186],[18,34,148,110],[24,122,170,46],[29,232,176,36],[34,232,120,30],[39,208,62,34],[45,140,24,54]];
function fcMapCol(t){
  var R=FCMAP_RAMP,c;
  if(t<=R[0][0])c=R[0].slice(1);
  else if(t>=R[R.length-1][0])c=R[R.length-1].slice(1);
  else for(var i=1;i<R.length;i++)if(t<=R[i][0]){var f=(t-R[i-1][0])/(R[i][0]-R[i-1][0]);c=[1,2,3].map(function(k){return Math.round(R[i-1][k]+(R[i][k]-R[i-1][k])*f);});break;}
  return c;
}
function fcMapStyle(rgb){
  var lum=(0.299*rgb[0]+0.587*rgb[1]+0.114*rgb[2]);
  return"background:rgb("+rgb.join(",")+");color:"+(lum>138?"#10222c":"#fff");
}

// ── Which places to show ─────────────────────────────────────────────────────
function fcMapKey(lat,lon){return(+lat).toFixed(3)+","+(+lon).toFixed(3);}
function fcMapHit(a,b){return a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];}
// A name short enough for a label: no state, nothing in brackets
function fcMapShort(n){return n.split(",")[0].replace(/\s*\(.*$/,"");}
// Label sizes in px; in the expanded map a named place has its name above its figures
function fcMapSize(p){
  var w=useFahrenheit?64:56;
  return _fm.exp&&p.name?[Math.max(w,Math.min(112,fcMapShort(p.name).length*6.2+16)),36]:[w,23];
}
// Where a label can sit beside its dot without covering another label or dot: right, left, above, below
function fcMapSpot(x,y,sz,rects,W,H){
  var w=sz[0],h=sz[1],g=6,opt=[["r",x+g,y-h/2],["l",x-g-w,y-h/2],["t",x-w/2,y-g-h],["b",x-w/2,y+g]];
  var dot=[x-5,y-5,x+5,y+5];
  if(rects.some(function(r){return fcMapHit(dot,r);}))return null;
  for(var i=0;i<opt.length;i++){
    var o=opt[i],r=[o[1],o[2],o[1]+w,o[2]+h];
    if(r[0]<2||r[1]<2||r[2]>W-2||r[3]>H-2)continue;
    if(rects.some(function(q){return fcMapHit([r[0]-2,r[1]-2,r[2]+2,r[3]+2],q);}))continue;
    return{side:o[0],rects:[dot,r]};
  }
  return null;
}
function fcMapPick(){
  var m=_fm.map,S=m.getSize(),W=S.x,H=S.y,cen=m.getCenter(),max=_fm.exp?FCMAP_MAX_EXP:FCMAP_MAX,out=[];
  // Room for the map credit, and the zoom buttons when expanded
  var rects=[[W-215,H-17,W,H]];if(_fm.exp)rects.push([0,0,50,86]);
  function near(lon){return lon+360*Math.round((cen.lng-lon)/360);}
  function px(lat,lon){return m.latLngToContainerPoint([lat,near(lon)]);}
  function add(p,q,s){p.x=q.x;p.y=q.y;p.side=s.side;p.show=near(p.lon);rects=rects.concat(s.rects);out.push(p);}
  var h=_fm.home,hq=px(h.lat,h.lon);
  if(hq.x>0&&hq.x<W&&hq.y>0&&hq.y<H){
    var hp={home:true,name:h.name,lat:h.lat,lon:h.lon,elev:h.elev,key:"home"},hs=fcMapSpot(hq.x,hq.y,fcMapSize(hp),rects,W,H);
    if(hs)add(hp,hq,hs);
  }
  var cached=function(p){var c=_fm.pts[p.key];return!!(c&&c.fc);};
  function cand(p){
    var q=px(p.lat,p.lon);if(q.x<4||q.y<4||q.x>W-4||q.y>H-4)return null;
    // Bigger towns, places with a climate profile, and places already fetched get a head start
    var bonus=(p.size||0)*10+(p.prof?12:0)+(cached(p)?20:0);
    return{p:p,q:q,bonus:bonus,d:Infinity};
  }
  // Take the candidate furthest from everything shown so far, over and over. Height counts as
  // distance too (20 m = 1 px), so a mountain shows beside the plain below it.
  function spread(list,min){
    list=list.filter(Boolean);
    function measure(c,o){var d=Math.hypot(c.q.x-o.x,c.q.y-o.y)+(c.p.elev!=null&&o.elev!=null?Math.min(40,Math.abs(c.p.elev-o.elev)/20):0);if(d<c.d)c.d=d;}
    list.forEach(function(c){out.forEach(function(o){measure(c,o);});if(!out.length)c.d=1e4-Math.hypot(c.q.x-W/2,c.q.y-H/2);});
    while(out.length<max&&list.length){
      var b=0;for(var i=1;i<list.length;i++)if(list[i].d+list[i].bonus>list[b].d+list[b].bonus)b=i;
      var c=list.splice(b,1)[0];
      if(c.d+c.bonus<min)break;
      var s=fcMapSpot(c.q.x,c.q.y,fcMapSize(c.p),rects,W,H);if(!s)continue;
      var first=!out.length;add(c.p,c.q,s);
      list.forEach(function(x){if(first)x.d=Infinity;measure(x,c.p);});
    }
  }
  // Everything in view, once each: a town that also has a climate profile uses the profile's name and height
  var B=m.getBounds().pad(0.05),list=[],prof=[];
  function inView(lat,lon){var x=near(lon);return lat>B.getSouth()&&lat<B.getNorth()&&x>B.getWest()&&x<B.getEast();}
  if(typeof CLIM_CACHE!=="undefined")CLIM_CACHE.forEach(function(e){
    if(e.lat==null||e.lon==null||!inView(e.lat,e.lon)||haversineKm(h.lat,h.lon,e.lat,e.lon)<3)return;
    if(FCMAP_NOT_TOWNS.indexOf(e.name+"|"+(e.ter||""))>=0||/\bsummit\b/i.test(e.name))return;
    prof.push({name:e.name,ter:e.ter,lat:e.lat,lon:e.lon,elev:e.elev,prof:true,size:0,key:fcMapKey(e.lat,e.lon)});
  });
  (_fmTowns||[]).forEach(function(t){
    if(!inView(t.lat,t.lon)||haversineKm(h.lat,h.lon,t.lat,t.lon)<3)return;
    var dup=null;prof.forEach(function(p){if(haversineKm(p.lat,p.lon,t.lat,t.lon)<4)dup=p;});
    if(dup){dup.size=Math.max(dup.size,t.size);return;}
    list.push({name:t.name,lat:t.lat,lon:t.lon,elev:null,size:t.size,key:fcMapKey(t.lat,t.lon)});
  });
  spread(prof.concat(list).map(cand),FCMAP_GAP);
  return out;
}

// ── Fetching ─────────────────────────────────────────────────────────────────
function fcMapGet(list,withElev){
  if(!list.length)return Promise.resolve();
  var q="latitude="+list.map(function(p){return p.lat;}).join(",")+"&longitude="+list.map(function(p){return p.lon;}).join(",")
    +(withElev?"&elevation="+list.map(function(p){return p.elev;}).join(","):"")
    +"&hourly=temperature_2m,dew_point_2m,wind_speed_10m,precipitation&daily=temperature_2m_max,temperature_2m_min"
    +"&wind_speed_unit=kmh&timezone=auto&forecast_days=9&past_days=1";
  return fetchJSONTimeout("https://api.open-meteo.com/v1/forecast?"+q,15000)
    .catch(function(e){if(e&&e.status===429)throw e;return fetchJSONTimeout("/api/om?"+q,15000);})
    .then(function(d){
      d=Array.isArray(d)?d:[d];
      if(d.length!==list.length||!d[0].hourly)throw new Error("bad");
      d.forEach(function(f,i){
        fcNightLows(f);
        _fm.pts[list[i].key]={at:Date.now(),fc:f,elev:list[i].elev!=null?list[i].elev:f.elevation};
      });
    });
}
function fcMapLoadPicks(){
  var now=Date.now();
  if(now-_fm.spentAt>3600000){_fm.spent=0;_fm.spentAt=now;}
  var need=_fm.picks.filter(function(p){var c=_fm.pts[p.key];return !p.home&&(!c||(!c.wait&&now-c.at>FCMAP_TTL));});
  if(!need.length||_fm.err)return;
  need=need.slice(0,Math.max(0,FCMAP_BUDGET-_fm.spent));if(!need.length)return;
  _fm.spent+=need.length;
  need.forEach(function(p){var c=_fm.pts[p.key];_fm.pts[p.key]={at:now,wait:true,fc:c&&c.fc,elev:c&&c.elev};});
  _fm.busy++;
  // Places with a profile send their own height, so a hill's forecast is for the hill
  var hasE=need.filter(function(p){return p.elev!=null;}),noE=need.filter(function(p){return p.elev==null;});
  Promise.all([fcMapGet(hasE,true),fcMapGet(noE,false)]).catch(function(){
    _fm.err=true;
    need.forEach(function(p){if(_fm.pts[p.key]&&_fm.pts[p.key].wait)delete _fm.pts[p.key];});
  }).then(function(){_fm.busy--;fcMapPaint();if(!_fm.err)fcMapLoadPicks();});
}
function fcMapRetry(){_fm.err=false;fcMapLoadPicks();fcMapPaint();}

// ── Drawing ──────────────────────────────────────────────────────────────────
function fcMapEsc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return"&#"+c.charCodeAt(0)+";";});}
function fcMapFc(p){return p.home?window._FC:(_fm.pts[p.key]||{}).fc;}
function fcMapControls(){
  var keys=window._7dayKeys||[],el=document.getElementById("fm-days");if(!el)return;
  if(_fm.day>=keys.length)_fm.day=0;
  var x=el.scrollLeft;
  el.innerHTML=keys.map(function(k,i){
    var d=new Date(k+"T12:00:00Z"),f=function(o){o.timeZone="UTC";return d.toLocaleDateString("en-AU",o);};
    return"<button class='fm-day"+(i===_fm.day?" active":"")+"' aria-pressed='"+(i===_fm.day)+"' aria-label='"+(i?f({weekday:"long",day:"numeric",month:"long"}):"Today")+"' onclick='fcMapSetDay("+i+")'>"+(i?f({weekday:"short"}):"Today")+"</button>";
  }).join("");
  el.scrollLeft=x;
  ["temp","comfort"].forEach(function(m){var b=document.getElementById("fm-m-"+m);b.classList.toggle("active",_fm.mode===m);b.setAttribute("aria-pressed",_fm.mode===m);});
}
function fcMapPaint(){
  fcMapControls();
  if(!_fm.map||!window._FC)return;
  var keys=window._7dayKeys||[],day=keys[_fm.day];
  // Redrawing replaces the markers, so give keyboard focus back to the one that had it
  var fo=document.activeElement&&document.activeElement.querySelector?document.activeElement.querySelector(".fm-lab[data-k]"):null,fk=fo&&fo.getAttribute("data-k");
  _fm.layer.clearLayers();
  _fm.picks.forEach(function(p){
    var c=_fm.pts[p.key]||{};
    if(p.elev==null&&c.elev!=null)p.elev=c.elev;
    var v=fcMapDay(fcMapFc(p),day,_fm.day===0);if(!v||v.hi==null)return;
    var css,txt,say=p.name+": ";
    if(_fm.mode==="comfort"){
      if(v.best==null)return;
      css=fcMapStyle(SBANDS[bandForScore(v.best)].col.match(/[\d.]+/g).slice(0,3).map(Number));txt="<b>"+v.best+"</b>";say+="best score "+v.best;
    }else{css=fcMapStyle(fcMapCol(v.hi));txt="<b>"+fcMapT(v.hi)+"</b><i>"+fcMapT(v.lo)+"</i>";say+="high "+fcMapT(v.hi)+", low "+fcMapT(v.lo);}
    var html="<span class='fm-dot"+(p.home?" home":"")+"'></span><span class='fm-lab fm-"+p.side+(p.home?" home":"")+(_fm.sel===p.key?" sel":"")+"' data-k='"+p.key+"' style='"+css+"'>"
      +(_fm.exp&&p.name?"<em>"+fcMapEsc(fcMapShort(p.name))+"</em>":"")+"<span>"+txt+"</span></span>";
    var mk=L.marker([p.lat,p.show],{icon:L.divIcon({className:"fm-pin",iconSize:[0,0],html:html}),zIndexOffset:p.home?2000:_fm.sel===p.key?1500:0,keyboard:true,bubblingMouseEvents:false});
    mk.on("click",function(){_fm.sel=p.key;fcMapPaint();}).addTo(_fm.layer);
    var el=mk.getElement();if(el){el.setAttribute("aria-label",say);if(fk===p.key)el.focus({preventScroll:true});}
  });
  fcMapInfo(day);
  var msg=document.getElementById("fm-msg"),n=_fm.picks.filter(function(p){return !p.home&&fcMapFc(p);}).length;
  msg.innerHTML=_fm.err?"Couldn\u2019t load nearby places. <button onclick='fcMapRetry()'>Try again</button>"
    :(!_fmTowns&&_fm.seen)||(_fm.busy&&!n)?"Loading nearby places\u2026"
    :_fm.exp&&!_fm.busy&&_fm.spent>=FCMAP_BUDGET&&n<_fm.picks.length-2?"That\u2019s the most the map can load for now. Try more in an hour.":"";
  msg.style.display=msg.innerHTML?"block":"none";
}
// The strip under the map: the tapped place's figures, or the loaded place's to begin with
function fcMapInfo(day){
  var el=document.getElementById("fm-info"),p=null;
  _fm.picks.forEach(function(x){if(x.key===_fm.sel&&fcMapFc(x))p=x;});
  if(!p)p={home:true,key:"home",name:_fm.home.name,elev:_fm.home.elev};
  var v=fcMapDay(fcMapFc(p),day,_fm.day===0);if(!v){el.innerHTML="";return;}
  var el2=p.elev!=null?" \u00B7 "+Math.round(p.elev)+" m":"";
  el.innerHTML="<div class='fm-i-t'><div class='fm-i-n'>"+fcMapEsc(p.name+(p.ter?", "+p.ter:""))+"<small>"+el2+"</small></div>"
    +"<div class='fm-i-v'>High "+fcMapT(v.hi)+", low that night "+fcMapT(v.lo)+"</div>"
    +(v.best!=null?"<div class='fm-i-v'>Best score <b style='color:"+SBANDS[bandForScore(v.best)].col.replace("0.92","1")+"'>"+v.best+"</b> at "+v.at+"</div>":"")+"</div>"
    +(p.home?"<div class='fm-i-h'>Tap a place for details</div>":"<button class='fm-load' onclick='fcMapLoad()'>Load this place</button>");
}
function fcMapSetDay(i){_fm.day=i;fcMapPaint();}
function fcMapSetMode(m){_fm.mode=m;try{localStorage.setItem("fcmap_mode",m);}catch(e){}fcMapPaint();}
function fcMapLoad(){
  var p=null;_fm.picks.forEach(function(x){if(x.key===_fm.sel)p=x;});if(!p||p.home)return;
  fcMapExpand(false);
  fetchWeatherWithCb(p.lat,p.lon,p.name+(p.ter?", "+p.ter:""),null,p.prof&&p.elev!=null?p.elev:undefined);pageScrollTo(0,true);
}

// ── Setting up and keeping in step ───────────────────────────────────────────
// Called by renderForecast() whenever the forecast is drawn or redrawn
function fcMapUpdate(){
  var lat=window._currentLat,lon=window._currentLon;if(lat==null||lon==null||!window._FC)return;
  var nm=(document.getElementById("live-locname").textContent||window._currentLabel||"your location").trim();
  var same=_fm.home&&_fm.home.lat===lat&&_fm.home.lon===lon;
  if(!same){_fm.day=0;_fm.sel=null;_fm.viewKey="";_fm.err=false;if(_fm.exp)fcMapExpand(false);}
  _fm.home={lat:+lat,lon:+lon,name:nm,elev:window._FC.elevation};
  if(!same&&_fm.map)fcMapFit();
  fcMapDraw();
}
function fcMapReady(){return typeof L!=="undefined"&&(typeof CLIM_CACHE!=="undefined"||window.CLIM_FAIL);}
function fcMapDraw(){
  fcMapControls();
  var el=document.getElementById("fc-map");
  // Wait until it's nearly on screen, and the map library and place list have arrived
  if(!el||!_fm.home||!_fm.seen||!el.offsetWidth||!fcMapReady())return;
  if(!_fm.map){
    // Still in the card: no dragging, pinching or scroll zoom until it's expanded
    _fm.map=L.map(el,{zoomControl:false,dragging:false,touchZoom:false,doubleClickZoom:false,boxZoom:false,scrollWheelZoom:false,keyboard:false,zoomSnap:0.25,minZoom:4,maxZoom:12});
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"\u00a9 OpenStreetMap contributors",maxZoom:13}).addTo(_fm.map);
    _fm.layer=L.layerGroup().addTo(_fm.map);
    _fm.zoom=L.control.zoom({position:"topleft"});
    fcMapFit();
    _fm.map.on("moveend",function(){if(!_fm.exp)return;clearTimeout(_fm.timer);_fm.timer=setTimeout(fcMapDraw,350);});
    if(window.ResizeObserver)new ResizeObserver(function(){
      if(!el.offsetWidth||(el.offsetWidth===_fm.w&&el.offsetHeight===_fm.h))return;
      _fm.w=el.offsetWidth;_fm.h=el.offsetHeight;
      _fm.map.invalidateSize({animate:false});if(!_fm.exp)fcMapFit();fcMapDraw();
    }).observe(el);
  }
  var c=_fm.map.getCenter(),S=_fm.map.getSize();
  var vk=[c.lat.toFixed(4),c.lng.toFixed(4),_fm.map.getZoom(),S.x,S.y,_fm.exp,useFahrenheit,typeof CLIM_CACHE!=="undefined"].join();
  if(!_fmTowns){fcMapTowns().then(fcMapDraw);fcMapPaint();return;}   // the town list loads the first time the map is nearly on screen
  if(vk!==_fm.viewKey){_fm.viewKey=vk;_fm.picks=fcMapPick();}
  fcMapLoadPicks();
  fcMapPaint();
}
function fcMapFit(){
  var h=_fm.home,d=FCMAP_KM/111.2,k=Math.max(0.1,Math.cos(h.lat*Math.PI/180)),lat=Math.max(-84,Math.min(84,h.lat));
  // Fits the smaller side of the map: 100 km above and below in the card, 100 km either side on an upright phone when expanded
  _fm.map.setView([lat,h.lon],Math.max(4,_fm.map.getBoundsZoom(L.latLngBounds([lat-d,h.lon-d/k],[lat+d,h.lon+d/k]),false)),{animate:false});
}
function fcMapExpand(on){
  var w=document.getElementById("fm-wrap");if(on===undefined)on=!_fm.exp;
  if(!w||on===_fm.exp||(on&&!_fm.map))return;
  _fm.exp=on;
  // Moved to the end of the page while expanded, so nothing around the card can clip it
  if(on){_fm.anchor=document.createComment("fm");w.parentNode.insertBefore(_fm.anchor,w);document.body.appendChild(w);}
  else{_fm.anchor.parentNode.insertBefore(w,_fm.anchor);_fm.anchor.remove();}
  w.classList.toggle("fm-exp",on);
  document.body.style.overflow=on?"hidden":"";
  var b=document.getElementById("fm-exp-btn");b.innerHTML=on?"&#x2715; Close":"&#x2922; Expand";b.focus({preventScroll:true});
  ["dragging","touchZoom","doubleClickZoom","scrollWheelZoom","keyboard"].forEach(function(h){var x=_fm.map[h];if(x)x[on?"enable":"disable"]();});
  if(on)_fm.zoom.addTo(_fm.map);else _fm.zoom.remove();
  clearTimeout(_fm.timer);
  _fm.map.invalidateSize({animate:false});fcMapFit();fcMapDraw();
}
document.addEventListener("keydown",function(e){if(e.key==="Escape"&&_fm.exp)fcMapExpand(false);});
window.addEventListener("popstate",function(){if(_fm.exp)fcMapExpand(false);});
(function(){
  var el=document.getElementById("fc-map");if(!el)return;
  if(!window.IntersectionObserver){_fm.seen=true;return;}
  // Also redraws when the map comes back on screen after another tab was showing
  new IntersectionObserver(function(es){if(es.some(function(x){return x.isIntersecting;})){_fm.seen=true;fcMapDraw();}},{rootMargin:"300px"}).observe(el);
})();
