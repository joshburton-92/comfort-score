// Comfort Score · warnings-eu.js — official warnings for the UK and Ireland
// Loaded by index.html after warnings-us.js (classic script, deferred). All names are global.
//
// Both come from MeteoAlarm, by way of the comfortscore-warnings Worker, which passes on the country's whole list.
// This place's area is worked out here on the phone, so no location is sent. UK warnings carry their own mapped
// areas. Irish ones name counties, whose outlines are in js/warning-ireland.json (Natural Earth, public domain).
//
// MeteoAlarm's and the Met Office's terms: show the source, the time of issue, their link and the notice in the
// credit below; don't change the wording; and never show a list more than ten minutes old.
var WARN_IE_MAP="js/warning-ireland.json?v=1",_warnIE=null;
// Headlands Met Éireann uses for its coastal warnings: [longitude, latitude]
var WARN_IE_HEADS={"Malin Head":[-7.37,55.38],"Fair Head":[-6.15,55.22],"Belfast Lough":[-5.7,54.69],"Strangford Lough":[-5.52,54.33],"Carlingford Lough":[-6.08,54.02],"Howth Head":[-6.05,53.37],"Dublin Bay":[-6.1,53.33],"Wicklow Head":[-6,52.96],"Carnsore Point":[-6.36,52.17],"Hook Head":[-6.93,52.12],"Dungarvan":[-7.55,52.06],"Roches Point":[-8.25,51.79],"Mizen Head":[-9.82,51.45],"Valentia":[-10.35,51.93],"Loop Head":[-9.93,52.56],"Slyne Head":[-10.23,53.4],"Erris Head":[-10,54.31],"Rossan Point":[-8.8,54.7],"Bloody Foreland":[-8.28,55.16]};

function warnEUSrc(feed,o){
  var note=" Time delays between this app and the <a href='https://meteoalarm.org' target='_blank' rel='noopener'>www.meteoalarm.org</a> website are possible. For the most up-to-date awareness information as published by the participating National Meteorological and Hydrological Services, please refer to <a href='https://meteoalarm.org' target='_blank' rel='noopener'>www.meteoalarm.org</a>.";
  return{
    st:{list:null,at:0,checked:0,busy:false,err:false,stale:false},
    is:function(fc){return o.tz.test(fc.timezone||"");},link:o.link,page:o.page,who:o.who,credit:o.credit+note+" "+o.sos,
    fresh:3*60000,keep:10*60000,minorName:"Nearby",
    get:function(){
      return Promise.all([warnFetch("/eu/"+feed,30000).then(function(t){
        var d;try{d=JSON.parse(t);}catch(e){}
        if(!d||!Array.isArray(d.warnings))throw new Error(d&&d.error||"the reply wasn’t a list of warnings");
        return warnEURead(d.warnings);
      }),o.map?o.map():null]).then(function(r){return r[0];});
    },
    now:o.now,text:warnEUText,what:o.what,notes:o.notes
  };
}
WARN_SRC.uk=warnEUSrc("uk",{tz:/^Europe\/(London|Belfast)$/,link:"https://weather.metoffice.gov.uk/warnings-and-advice/uk-warnings",page:"Met Office’s warnings page",who:"the Met Office",now:warnUKNow,
  credit:"<a href='https://weather.metoffice.gov.uk/warnings-and-advice/uk-warnings' target='_blank' rel='noopener'>Met Office Weather Warnings</a>, © British Crown copyright "+new Date().getFullYear()+", Met Office. Flood warnings are from the <a href='https://check-for-flooding.service.gov.uk' target='_blank' rel='noopener'>Environment Agency</a>, and may only cover England.",
  sos:"In a life-threatening emergency call 999.",
  what:function(x){return x.flood?"":x.head;},
  notes:function(o){
    var x=o.w,h=x.where?"<div class='wn-where'>Covers: <b>"+warnEsc(x.where.split(" | ").join("; "))+"</b></div>":"";
    if(o.away)h+="<div class='wn-where'>That area is "+warnEUKm(o.away)+" from here, so it doesn’t cover this place.</div>";
    return h;
  }});
WARN_SRC.ie=warnEUSrc("ireland",{tz:/^Europe\/Dublin$/,link:"https://www.met.ie/warnings",page:"Met Éireann’s warnings page",who:"Met Éireann",now:warnIENow,map:warnIEMap,
  credit:"Warnings are from <a href='https://www.met.ie/warnings' target='_blank' rel='noopener'>Met Éireann</a>, the Irish Meteorological Service.",
  sos:"In a life-threatening emergency call 112 or 999.",
  what:function(x){var d=x.desc.split(/\n/)[0];return d.length>170?d.slice(0,165).replace(/\s+\S*$/,"")+"…":d;},
  notes:function(o){
    return(o.county?"<div class='wn-where'>This place is in"+(o.county.length>1?" or close to":"")+": <b>County "+warnEsc(o.county.join(", County "))+"</b></div>":"")
      +(o.marine?"<div class='wn-where'>For the coast and sea "+warnEsc(o.w.where.replace(/^From/,"from"))+". It’s listed because this place is close to the coast.</div>":o.w.where?"<div class='wn-where'>Covers: <b>"+warnEsc(o.w.where)+"</b></div>":"");
  }});

// ── Reading the feed ─────────────────────────────────────────────────────────
function warnEURead(a){
  var gone={},out=[],T=function(s){var v=s?Date.parse(s):NaN;return isNaN(v)?null:v;};
  // An update or cancellation names the earlier ones it replaces: "sender,identifier,time"
  a.forEach(function(q){var r=q&&q.alert&&q.alert.references;if(r)String(r).split(/\s+/).forEach(function(s){var p=s.split(",");if(p[1])gone[p[1]]=1;});});
  a.forEach(function(q){
    var al=q&&q.alert;
    if(!al||al.status!=="Actual"||al.msgType==="Cancel"||gone[al.identifier])return;
    var infos=(al.info||[]).filter(function(i){return/^en/i.test(i.language||"en");});
    if(!infos.length)infos=al.info||[];
    infos.forEach(function(i,k){
      var par=function(n){return(i.parameter||[]).filter(function(p){return p.valueName===n;}).map(function(p){return String(p.value);});};
      var lv=parseInt(par("awareness_level")[0],10)||{Minor:1,Moderate:2,Severe:3,Extreme:4}[i.severity]||2;
      if(lv<2)return;                                  // green: a daily "no warning" notice
      var ar=i.area||[],clean=function(s){s=String(s||"").trim();return s==="None"?"":s;};
      out.push({id:al.identifier+"/"+k,ev:clean(i.event),head:clean(i.headline)||clean(i.event),lv:Math.min(4,lv),sev:i.severity,sent:T(al.sent),upd:al.msgType==="Update",
        from:T(i.onset||i.effective),to:T(i.expires),by:clean(i.senderName),where:ar.map(function(r){return clean(r.areaDesc);}).filter(Boolean).join("; "),areas:[],
        flood:/^\s*12\b/.test(par("awareness_type")[0]||""),impacts:par("impacts"),desc:clean(i.description),inst:clean(i.instruction),
        codes:[].concat.apply([],ar.map(function(r){return(r.geocode||[]).map(function(g){return String(g.value);});})),
        rings:[].concat.apply([],ar.map(function(r){return[].concat(r.polygon||[]).map(function(s){return String(s).trim().split(/\s+/).reduce(function(o,c){var p=c.split(",");o.push(+p[1],+p[0]);return o;},[]);});}))});
    });
  });
  return out;
}
function warnEUSort(on){on.sort(function(a,b){return a.minor-b.minor||(b.lv||0)-(a.lv||0)||(a.away||0)-(b.away||0)||(a.w.from||0)-(b.w.from||0);});return on;}
function warnEUKm(d){return d<1?"less than 1 km":"about "+Math.round(d)+" km";}
function warnEULive(w){var now=Date.now();return w.list.filter(function(x){return!x.to||x.to>now;});}

// ── UK ───────────────────────────────────────────────────────────────────────
function warnUKName(x){
  var m=/^((?:severe )?flood (?:warning|alert))\s*:\s*(.+)$/i.exec(x.ev);
  if(m)return m[1].charAt(0).toUpperCase()+m[1].slice(1).toLowerCase()+" for "+m[2];
  return x.ev||x.head;
}
function warnUKNow(w){
  var ll=warnKey().split(",").map(Number),on=[],unsure=[];
  warnEULive(w).forEach(function(x){
    if(!x.rings.length){unsure.push(x);return;}
    var d=warnKmTo(x.rings,ll[0],ll[1]),near=x.flood&&d>0.5;
    // A flood warning is for a few streets or fields, so ones within 5 km are listed as nearby
    if(d>(x.flood?5:1))return;
    on.push({w:x,where:[],name:warnUKName(x)+(near?" ("+(d<1?"under 1":Math.round(d))+" km away)":""),lv:near?0:x.lv,minor:near?1:0,away:near?d:0});
  });
  return{on:warnEUSort(on),unsure:unsure};
}

// ── Ireland ──────────────────────────────────────────────────────────────────
function warnIEMap(){
  if(_warnIE)return Promise.resolve();
  return fetchJSONTimeout(WARN_IE_MAP,30000).then(function(m){if(!m||!m.c||!m.coast)throw new Error("the county outlines couldn’t be read");_warnIE=m;});
}
function warnIEHere(lat,lon){
  var c={},best=null,bd=1e9;
  Object.keys(_warnIE.c).forEach(function(k){
    var d=warnKmTo(warnRings(_warnIE.c[k][1]),lat,lon);
    if(d<=0.7)c[k]=_warnIE.c[k][0];                    // the outlines are only good to several hundred metres
    if(d<bd){bd=d;best=k;}
  });
  if(!Object.keys(c).length&&bd<=15)c[best]=_warnIE.c[best][0];
  // How far the coast is, whichever side of it this place is on
  var kx=111.2*Math.cos(lat*Math.PI/180),sea=1e9;
  warnRings(_warnIE.coast).forEach(function(r){for(var i=0,j=r.length-2;i<r.length;j=i,i+=2){
    var x1=(r[j]-lon)*kx,y1=(r[j+1]-lat)*111.2,dx=(r[i]-r[j])*kx,dy=(r[i+1]-r[j+1])*111.2,L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,-(x1*dx+y1*dy)/L)):0;
    sea=Math.min(sea,Math.hypot(x1+t*dx,y1+t*dy));
  }});
  return{c:c,home:best,sea:sea};
}
// Direction from the middle of Ireland, clockwise: headlands are always named in that order around the coast
function warnIEDir(lon,lat){return(Math.atan2((lon+7.9)*0.596,lat-53.4)*180/Math.PI+360)%360;}
function warnIECoast(x,lat,lon){
  var t=x.where+" "+x.head,hd=Object.keys(WARN_IE_HEADS).map(function(k){return[t.toLowerCase().indexOf(k.toLowerCase()),k];}).filter(function(q){return q[0]>=0;}).sort(function(a,b){return a[0]-b[0];});
  if(/\ball\b[^.]{0,20}\bcoast/i.test(t)||hd.length<2)return true;       // all round, or not in a form this knows: include it
  var D=function(k){return warnIEDir(WARN_IE_HEADS[k][0],WARN_IE_HEADS[k][1]);},a=D(hd[0][1]),span=(D(hd[hd.length-1][1])-a+360)%360,me=(warnIEDir(lon,lat)-a+363)%360;
  return me<=span+6;
}
function warnIEName(x){
  var m=/status\s+(?:yellow|orange|red)\s*[-–:]?\s*(.*?)\s*\bwarning\b/i.exec(x.head),n=m&&m[1]||x.ev.replace(/^(yellow|orange|red)\s+/i,"").replace(/-/g," and ").replace(/^(high|low) and /i,"$1 ");
  if(/advisory/i.test(x.head)&&!m)return"Weather advisory";
  return{2:"Yellow",3:"Orange",4:"Red"}[x.lv]+" "+n.toLowerCase().replace(/^marine gale$/,"coastal gale")+" warning";
}
function warnIENow(w){
  if(!_warnIE)return null;
  var ll=warnKey().split(",").map(Number),me=warnIEHere(ll[0],ll[1]),on=[],unsure=[];
  warnEULive(w).forEach(function(x){
    var land=x.codes.filter(function(c){return _warnIE.c[c];}),sea=x.codes.some(function(c){return/^EI8\d\d$/.test(c);}),mine=land.filter(function(c){return me.c[c];});
    if(mine.length)on.push({w:x,where:[],name:warnIEName(x),lv:x.lv,minor:0,county:Object.keys(me.c).map(function(k){return me.c[k];})});
    else if(sea){if(me.sea<=8&&warnIECoast(x,ll[0],ll[1]))on.push({w:x,where:[],name:warnIEName(x),lv:x.lv,minor:0,marine:true});}
    else if(!land.length)unsure.push(x);
  });
  return{on:warnEUSort(on),unsure:unsure};
}

// ── One warning in full, in its own words ────────────────────────────────────
function warnEUText(x){
  var P=function(t){return String(t).replace(/\r/g,"").split(/\n+/).map(function(s){return s.trim();}).filter(Boolean).map(function(s){var b=/^[-•*]\s+/.test(s);return"<p"+(b?" class='wn-b'":"")+">"+warnLink(warnEsc(s.replace(/^[-•*]\s+/,"")))+"</p>";}).join("");};
  return(x.head&&x.head!==x.ev?"<p class='wn-hd'>"+warnEsc(x.head)+"</p>":"")+P(x.desc)
    +(x.impacts.length?"<p class='wn-hd'>What to expect</p>"+x.impacts.map(function(s){return"<p class='wn-b'>"+warnEsc(s)+"</p>";}).join(""):"")
    +(x.inst?"<p class='wn-hd'>What should I do?</p>"+P(x.inst):"");
}
