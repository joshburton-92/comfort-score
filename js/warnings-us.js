// Comfort Score · warnings-us.js — official US National Weather Service alerts
// Loaded by index.html after warnings.js (classic script, deferred). All names are global.
//
// api.weather.gov works out which alerts cover a point, so for US places (only) the place's coordinates, to
// about 100 m, are sent to the National Weather Service. No key is needed. Don't add request headers or extra
// query options here: the service turns both away.
var WARN_US_API="https://api.weather.gov/alerts/active?point=";
var WARN_US_TZ=/^(America\/(New_York|Detroit|Kentucky\/.+|Louisville|Indiana\/.+|Indianapolis|Chicago|Menominee|North_Dakota\/.+|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Puerto_Rico|St_Thomas)|Pacific\/(Honolulu|Guam|Saipan|Pago_Pago))$/;
// Tucked away: advisories, statements, outlooks, air quality, frost, and notices that aren't about the weather …
var WARN_US_MINOR=/advisory|statement|outlook|short term forecast|air quality|administrative message|telephone outage|^(freeze|frost)|child abduction|blue alert/i;
// … except these: tsunami advisories, and "statements" that are really updates to a tornado, storm, flash flood or hurricane warning
var WARN_US_KEEP=/^(tsunami advisory|severe weather statement|flash flood statement|tropical cyclone local statement)$/i;

WARN_SRC.us={
  st:{list:null,at:0,checked:0,busy:false,err:false,stale:false},
  is:function(fc){return WARN_US_TZ.test(fc.timezone||"");},
  link:"https://www.weather.gov/alerts",page:"National Weather Service’s alerts page",who:"the National Weather Service",
  credit:"Alerts are from the <a href='https://www.weather.gov/alerts' target='_blank' rel='noopener'>US National Weather Service</a>. They can take a few minutes to reach this app, so in an emergency go by the Weather Service, local radio and TV, and local officials. In a life-threatening emergency call 911.",
  get:function(key){
    return fetchTextTimeout(WARN_US_API+key.split(",").map(Number).join(","),20000).then(function(t){
      var d;try{d=JSON.parse(t);}catch(e){}
      if(!d||!Array.isArray(d.features))throw new Error("the reply wasn’t a list of alerts");
      return d.features.map(warnUSRead).filter(Boolean);
    });
  },
  tuck:true,now:warnUSNow,notes:warnUSNotes,what:function(x){return warnMetric(warnUSWhat(x));},
  text:function(x){return warnUSText([x.desc,x.inst].filter(Boolean).join("\n\n"));}
};

function warnUSRead(f){
  var p=f&&f.properties;
  if(!p||!p.event||p.status!=="Actual"||p.messageType==="Cancel"||/^test$/i.test(p.event))return null;
  var T=function(s){var v=s?Date.parse(s):NaN;return isNaN(v)?null:v;},g=f.geometry,ps=!g?[]:g.type==="Polygon"?[g.coordinates]:g.type==="MultiPolygon"?g.coordinates:[];
  // "expires" is only when this wording is due to be replaced; "ends" is when the event itself is over
  return{id:p.id||f.id,ev:p.event,sev:p.severity,sent:T(p.sent),from:T(p.onset),to:T(p.ends)||null,next:T(p.expires),by:p.senderName||"",
    places:String(p.areaDesc||"").split(/;\s*/).filter(Boolean),desc:p.description||"",inst:p.instruction||"",head:p.headline||p.event,where:"",areas:[],
    rings:ps.map(function(q){return(q[0]||[]).reduce(function(o,c){o.push(c[0],c[1]);return o;},[]);})};
}
function warnUSNow(w){
  var now=Date.now(),R={Extreme:4,Severe:3,Moderate:2,Minor:1},ll=warnKey().split(",").map(Number);
  var on=w.list.filter(function(x){return!(x.to&&x.to<=now)&&!(!x.to&&x.next&&x.next+3600000<=now);}).map(function(x){
    var minor=WARN_US_MINOR.test(x.ev)&&!WARN_US_KEEP.test(x.ev)&&(/^(freeze|frost)/i.test(x.ev)||!/^(Severe|Extreme)$/.test(x.sev))?1:0;
    var away=x.rings.length?warnKmTo(x.rings,ll[0],ll[1]):0;
    return{w:x,where:[],name:warnUSName(x),minor:minor,far:away>1?away:0};
  });
  var kind=function(o){return/watch$/i.test(o.w.ev)?1:0;};
  on.sort(function(a,b){return a.minor-b.minor||(b.w.sev==="Extreme")-(a.w.sev==="Extreme")||kind(a)-kind(b)||(R[b.w.sev]||2)-(R[a.w.sev]||2)||(b.w.sent||0)-(a.w.sent||0);});
  return{on:on,unsure:[]};
}
// One labelled part of an alert ("* WHERE...Pawcatuck River at Westerly."), on one line
function warnUSPart(x,label){var m=new RegExp("(?:^|\\n)\\*?\\s*"+label+"\\.\\.\\.([\\s\\S]*?)(?:\\n\\s*\\n|$)").exec(x.desc);return m?m[1].replace(/-\n(?=[a-z])/g,"-").replace(/\s+/g," ").trim():"";}
function warnUSName(x){
  var n=x.ev.toLowerCase().replace(/^./,function(c){return c.toUpperCase();});
  if(/^red flag warning$/i.test(x.ev))n+=" (fire weather)";
  // Floods: the river, where the alert is about one
  if(/^(flash )?flood /i.test(x.ev)){
    var r=warnUSPart(x,"WHERE").replace(/[.\s]+$/,"");
    if(r&&r.length<=70&&!/[.;]/.test(r)&&/\b(river|creek|brook|fork|bayou|slough|stream|canal|branch|lake)\b/i.test(r)&&!/^(a )?portions?\b|^the following|\bcount(y|ies)\b/i.test(r))n+=" for "+r;
  }
  return n;
}
function warnUSWhat(x){
  var s=warnUSPart(x,"WHAT")||warnUSPart(x,"HAZARD"),m=/^[\s\S]*?[a-z)0-9][.](?=\s|$)/.exec(s);
  s=(m?m[0]:s);return s.length>170?s.slice(0,165).replace(/[\s,]+\S*$/,"")+"…":s;
}
// Extra lines at the top of one alert
function warnUSNotes(o){
  var x=o.w,p=x.places,h="";
  if(p.length)h+="<div class='wn-where'>Covers: <b>"+warnEsc(p.length>4?p.slice(0,3).join("; "):p.join("; "))+"</b>"+(p.length>4?" and "+(p.length-3)+" more areas":"")+"</div>";
  if(o.far)h+="<div class='wn-where'>The part mapped for this alert is about "+Math.round(o.far)+" km from here. It’s listed because the alert also names this county or zone.</div>";
  if(/watch$/i.test(x.ev))h+="<div class='wn-where'>A watch means it’s possible. If it becomes likely or starts, a warning is issued.</div>";
  return h;
}

// ── The alert's text ─────────────────────────────────────────────────────────
// The words stay as issued. This joins lines that were only broken to fit an old 69-character screen, and
// sets out the labels, headlines and lists.
function warnUSText(t){
  var out=[];
  String(t).replace(/\r/g,"").split(/\n\s*\n/).forEach(function(par){
    var L=par.split("\n").map(function(s){return s.trim();}).filter(Boolean),ps=[],prev="";
    L.forEach(function(s){
      var cut=!ps.length||/^([*•]|-\s|\.\.\.)/.test(s),first=s.split(" ")[0].length;
      if(!cut&&/[a-z]-$/.test(prev))ps[ps.length-1]+=s;
      else if(!cut&&(prev.length+1+first>=60||/[a-z,]$/.test(prev)&&/^[a-z]/.test(s)))ps[ps.length-1]+=" "+s;
      else ps.push(s);
      prev=s;
    });
    ps.forEach(function(s){
      var hd=/^\.\.\.(.+?)(\.\.\.)?$/.exec(s),bul=/^-\s/.test(s);
      s=hd?hd[1]:s.replace(/^[*•-]\s+/,"").replace(/^\.(?=[A-Z])/,"");
      var lb=!hd&&/^([A-Z][A-Z \/]{2,28})\.\.\.\s*/.exec(s),rest=lb?s.slice(lb[0].length):s;
      out.push("<p"+(hd?" class='wn-hd'":bul?" class='wn-b'":"")+">"+(lb?"<b>"+warnEsc(lb[1].charAt(0)+lb[1].slice(1).toLowerCase())+(rest?": ":"")+"</b>":"")+warnLink(warnEsc(warnMetric(rest)))+"</p>");
    });
  });
  return out.join("");
}

// ── Metric figures, in brackets after the original ───────────────────────────
var WARN_WORDS={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
function warnMetric(t){
  var N="(\\d[\\d,]*(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)";
  // The character before is checked so "1 1/2 inches" isn't read as "2 inches"
  var re=new RegExp("(^|[^\\w./-])(?:"+N+"(\\s*(?:to|and|or|-)\\s*))?"+N+"[ -](mph|knots?|kts?|inch(?:es)?|feet|foot|ft|miles?|degrees(?: F(?:ahrenheit)?)?)\\b(?! per degree)","gi");
  var num=function(s){return WARN_WORDS[s.toLowerCase()]||parseFloat(s.replace(/,/g,""));};
  return t.replace(re,function(m,pre,a,sep,b,u,at){
    // "2 1/2 to 3 feet" or "1 1/2 inches": part of the number is outside what was matched
    if(/\d\s*\/?\s*$/.test(t.slice(Math.max(0,at-3),at+pre.length))||/\/\s*$/.test(pre)||/\d\/\d\s*(?:to|and|or|-)\s*$/i.test(t.slice(Math.max(0,at-10),at+pre.length)))return m;
    var x=a?num(a):null,y=num(b),dec=/\.\d/.test(b)||a&&/\.\d/.test(a),f,un,aft=t.slice(at+m.length,at+m.length+24),rnd=function(v,s){return Math.round(v/s)*s;};
    if(sep&&/and/i.test(sep)&&!/between\s*$/i.test(t.slice(Math.max(0,at-10),at+pre.length)))x=null;
    u=u.toLowerCase();
    if(u==="mph"){un="\u00a0km/h";f=function(v){v*=1.609;return v<20?Math.round(v):rnd(v,5);};}
    else if(/^k/.test(u)){un="\u00a0km/h";f=function(v){v*=1.852;return v<20?Math.round(v):rnd(v,5);};}
    else if(/^inch/.test(u)){
      var s0=t.lastIndexOf(". ",at)+1,s1=t.indexOf(". ",at+m.length),sen=t.slice(s0,s1<0?t.length:s1);
      if(/snow/i.test(sen)&&!/rain|\bice\b|sleet|hail/i.test(sen)){un="\u00a0cm";f=function(v){v*=2.54;return v<10?Math.round(v*2)/2:Math.round(v);};}
      else{un="\u00a0mm";f=function(v){v*=25.4;return v<20?Math.round(v):rnd(v,5);};}
    }
    else if(/^f/.test(u)){un="\u00a0m";f=function(v){v*=0.3048;return v>=100?rnd(v,10):v>=10?Math.round(v):v>=3&&!dec?rnd(v,0.5):dec?v.toFixed(2):(Math.round(v*10)/10);};}
    else if(/^mile/.test(u)){un="\u00a0km";f=function(v){v*=1.609;return v<10?Math.round(v*10)/10:Math.round(v);};}
    else{
      // Only clear temperatures: not slopes, or "10 degrees above normal", or "20 degrees below zero"
      var bef=t.slice(Math.max(0,t.lastIndexOf(". ",at)),at);
      if(useFahrenheit||/^\s*(above|below|warmer|cooler|colder|hotter|north|south|east|west|or steeper)/i.test(aft)||!/temperature|heat ind|wind chill|\bhighs?\b|\blows?\b/i.test(bef)||/\b(rise|rising|drop|fall|warm|cool|slopes?)\b[^.]{0,20}$/i.test(bef))return m;
      un="°C";f=function(v){return Math.round((v-32)*5/9);};
    }
    var p=x==null?null:f(x),q=f(y);
    return m+" ("+(p==null||p===q?"":p+"–")+q+un+")";
  });
}
