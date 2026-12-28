// Comfort Score · fire.js — fire danger: official ratings and a local estimate in Australia, the
// Canadian Fire Weather Index everywhere else (last section)
// Loaded by index.html after hazards.js (classic script, deferred). All names are global.
//
// Official: the Bureau of Meteorology's rating and Fire Behaviour Index (FBI) for each fire weather
// district, four days ahead, from Esri Australia's public copy of them. In SA the CFS's own map service
// is read as well, for total fire bans and later updates. The official rating always leads.
//
// Estimate: the FBI worked out from this place's own forecast with the official system's models for
// grass (Cheney et al. 1998, curing from Cruz et al. 2015) and dry eucalypt forest (Cheney et al. 2012),
// and its intensity thresholds (AFDRS Fire Behaviour Index Technical Guide 2.1). Each kind of vegetation
// nearby is scored by itself and the highest counts. Fuel amounts are typical ones, not measured.
//
// What's around home is kept inside default_loc ({fire:{f:[kinds],dry:"green|part|full",at:ms}}), so it
// belongs to that place and syncs with it.
var FIRE_BOM="https://services1.arcgis.com/vHnIGBHHqDR6y0CR/arcgis/rest/services/Fire_Districts_-_4_Day_Forecast/FeatureServer/5/query";
var FIRE_CFS="https://cfs.geohub.sa.gov.au/server/rest/services/CFS_Custodial_Read/South_Australia_Fire_Danger_Ratings_Read/FeatureServer/1/query";
var FIRE_FRESH=30*60000,FIRE_RETRY=2*60000,FIRE_DRYDAYS=21;
var FIRE_KIND={grass:{n:"Long grass or crop",s:"Long grass"},grazed:{n:"Grazed or slashed grass",s:"Grazed grass"},bush:{n:"Bush",s:"Bush"},town:{n:"Houses and mown lawns",s:"Mown grass"}};
var FIRE_DRY={green:{n:"Green",c:40},part:{n:"Partly dry",c:80},full:{n:"Fully dry",c:100}};
var FIRE_WHO={SA:["the CFS","www.cfs.sa.gov.au"],NSW:["the NSW RFS","www.rfs.nsw.gov.au"],ACT:["the ACT ESA","esa.act.gov.au"],VIC:["the CFA","www.cfa.vic.gov.au"],QLD:["the Queensland Fire Department","www.fire.qld.gov.au"],TAS:["the Tasmania Fire Service","www.fire.tas.gov.au"],NT:["Secure NT","securent.nt.gov.au"],WA:["Emergency WA","www.emergency.wa.gov.au"]};
// Arid scrub and saltbush country, where the grass between the bushes is thin and short. The official system
// scores that far lower than long grass, and there's no forest. These are the districts where short, sparse grass
// came closer to the official numbers than long grass did (checked against all of 29 December 2026's).
var FIRE_SPARSE={NSW:/^(South Western|Far Western)$/,SA:/^North (West|East) Pastoral$/,WA:/^(South Goldfields|Eucla)$/};
var _fire=null,_fireM=null;
function fireIsAU(fc){return!!fc&&/^Australia\//.test(fc.timezone||"")&&!!(fc.hourly&&fc.hourly.relative_humidity_2m);}
function fireDateIn(tz,t){return new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));}

// ── The models ───────────────────────────────────────────────────────────────
// Intensity (kW/m) to FBI: straight lines between the official thresholds, rounded down
var FIRE_TH={grass:[[0,0],[100,6],[3000,12],[9000,24],[17500,50],[25000,100],[90000,200]],bush:[[0,0],[100,6],[750,12],[4000,24],[10000,50],[30000,100],[90000,200]]};
function fireFBI(I,th){
  for(var i=1;i<th.length;i++)if(I<=th[i][0])return Math.floor(th[i-1][1]+(I-th[i-1][0])/(th[i][0]-th[i-1][0])*(th[i][1]-th[i-1][1]));
  return 200;
}
// load t/ha; kind: grass (natural), grazed, town (very short)
function fireGrass(t,rh,w,cure,kind){
  var K={grass:[0.054,0.269,1.4,0.838,4.5],grazed:[0.054,0.209,1.1,0.715,2.7],town:[0.054,0.1045,0.55,0.357,1.5]}[kind];
  var C=cure<20?0:1.036/(1+103.989*Math.exp(-0.0996*(cure-20)));
  var m=Math.max(5,9.58-0.205*t+0.138*rh),M=m<=12?Math.exp(-0.108*m):w<=10?0.684-0.0342*m:0.547-0.0228*m;
  var R=(w<5?K[0]+K[1]*w:K[2]+K[3]*Math.pow(w-5,0.844))*Math.max(0,M)*C;      // km/h
  return fireFBI(18600*K[4]/10*R/3.6,FIRE_TH.grass);
}
// A typical long-unburnt dry eucalypt forest: litter 10 t/ha, near-surface 3.5, shrubs 2, bark 2, canopy 4.5
function fireBush(t,rh,w,df,hour,summer){
  var A=Math.max(1,Math.min(10,df))/10,day=hour>=7&&hour<20;
  var m=summer&&hour>=12&&hour<=17?2.76+0.124*rh-0.0187*t:day?3.6+0.169*rh-0.045*t:3.08+0.198*rh-0.0483*t;
  var M=m<=4?2.31:m<=20?18.35*Math.pow(m,-1.495):0.05;
  var R=(30+(w>5?1.5308*Math.pow(w-5,0.8576)*Math.pow(3*A,0.9301)*Math.pow(3*A*20,0.6366)*1.03:0))*M;   // m/h
  var flame=0.0193*Math.pow(R,0.723)*Math.exp(0.64*1)*1.07;
  var load=(13.5+(flame>1?4:0)+(flame>12?2.25:0))*A;
  return fireFBI(18600*load/10*R/3600,FIRE_TH.bush);
}
// How dry (cured) the grass is, 25–100%: the last month's rain against what the sun could evaporate.
// Summer rain doesn't green up southern annual grasses again, so there it stays at least mostly dry.
function fireCuring(fc,date){
  var D=fc.daily||{},T=D.time||[],i=T.indexOf(date);if(i<0)i=T.length;
  var P=0,E=0,n=0,lat=fc.latitude,mo=+date.slice(5,7);
  for(var k=Math.max(0,i-32);k<i;k++){
    var a=D.temperature_2m_max[k],b=D.temperature_2m_min[k];if(a==null||b==null)continue;
    var J=Math.floor((Date.parse(T[k]+"T12:00:00Z")-Date.UTC(+T[k].slice(0,4),0,0))/864e5),f=lat*Math.PI/180,d=0.409*Math.sin(0.0172*J-1.39);
    var ws=Math.acos(Math.max(-1,Math.min(1,-Math.tan(f)*Math.tan(d)))),Ra=37.6*(1+0.033*Math.cos(0.0172*J))*(ws*Math.sin(f)*Math.sin(d)+Math.cos(f)*Math.cos(d)*Math.sin(ws));
    E+=Math.max(0,0.0023*0.408*Ra*((a+b)/2+17.8)*Math.sqrt(Math.max(0,a-b)));P+=(D.precipitation_sum||[])[k]||0;n++;
  }
  if(n<10||E<5)return 100;
  var r=P/E,G=[[0.15,100],[0.3,95],[0.5,80],[0.75,60],[1,45],[1.5,25]],c=r<=0.15?100:25;
  for(var g=1;g<G.length;g++)if(r>G[g-1][0]&&r<=G[g][0])c=G[g-1][1]+(r-G[g-1][0])/(G[g][0]-G[g-1][0])*(G[g][1]-G[g-1][1]);
  if(lat<-31)c=Math.max(c,mo<=3?90:mo===12?80:0);
  return Math.round(c/5)*5;
}
function fireDrought(fc,date){
  var D=fc.daily||{},T=D.time||[],i=T.indexOf(date);if(i<0)i=T.length;
  var ds=T.slice(Math.max(0,i-20),i),ev=getDailyTmaxRhMin(fc,ds);
  return calcDroughtFactor((D.precipitation_sum||[]).slice(Math.max(0,i-20),i),ev.tmax,ev.rhmin);
}

// ── What's around ────────────────────────────────────────────────────────────
function fireHome(){try{var d=JSON.parse(localStorage.getItem("default_loc")||"null");return d&&(d.lat!=null||d.stationId)?d:null;}catch(e){return null;}}
// Home can be a weather station, sometimes saved without its position, so that's matched by its ID
function fireAtHome(){
  var d=fireHome(),w=window._currentWU;if(!d)return false;
  if(d.stationId&&w&&w.stationId===d.stationId)return true;
  return d.lat!=null&&window._currentLat!=null&&haversineKm(+d.lat,+d.lon,+window._currentLat,+window._currentLon)<3;
}
function fireSparse(){
  if(!_fire||_fire.key!==fireKey()||!_fire.days||!FIRE_SPARSE[_fire.state])return false;
  for(var k in _fire.days)return FIRE_SPARSE[_fire.state].test(_fire.days[k].dist);
  return false;
}
// kinds nearby, and how dry the grass is if they've said so lately. set: chosen, not assumed
function fireSetting(){
  var s=fireAtHome()?fireHome().fire||{}:{},f=(s.f||[]).filter(function(k){return FIRE_KIND[k];});
  var sp=!f.length&&fireSparse();
  return{f:f.length?f:sp?["grazed"]:["grass","bush"],set:f.length>0,sparse:sp,dry:s.dry&&FIRE_DRY[s.dry]&&Date.now()-(s.at||0)<FIRE_DRYDAYS*864e5?s.dry:null};
}
function fireSave(fn){
  var d=fireHome();if(!d||!fireAtHome())return;
  d.fire=d.fire||{};fn(d.fire);
  localStorage.setItem("default_loc",JSON.stringify(d));
  if(typeof reRenderLive==="function")reRenderLive();
  var p=window._firePop;if(p)showFirePop(p.date,p.backDi);
}
function firePick(k){fireSave(function(s){var f=s.f||[],i=f.indexOf(k);if(i>=0)f.splice(i,1);else f.push(k);s.f=f;});}
function fireDry(k){fireSave(function(s){if(k==="auto"){delete s.dry;delete s.at;}else{s.dry=k;s.at=Date.now();}});}

// ── The estimate for a day ───────────────────────────────────────────────────
// H: hourly arrays to use (the forecast's own, or one weather model's)
function fireEst(fc,date,H,kinds){
  H=H||{time:fc.hourly.time,t:fc.hourly.temperature_2m,rh:fc.hourly.relative_humidity_2m,w:fc.hourly.wind_speed_10m};
  var s=kinds?{f:kinds,set:false,dry:fireSetting().dry}:fireSetting(),df=fireDrought(fc,date),cure=s.dry?FIRE_DRY[s.dry].c:fireCuring(fc,date),mo=+date.slice(5,7),by={},n=0,top={fbi:-1,hour:null};
  s.f.forEach(function(k){by[k]=0;});
  for(var i=0;i<H.time.length;i++){
    if(H.time[i].slice(0,10)!==date||H.t[i]==null||H.rh[i]==null||H.w[i]==null)continue;
    var h=+H.time[i].slice(11,13);n++;
    s.f.forEach(function(k){
      var v=k==="bush"?fireBush(H.t[i],H.rh[i],H.w[i],df,h,mo>=10||mo<=3):fireGrass(H.t[i],H.rh[i],H.w[i],cure,k);
      if(v>by[k])by[k]=v;if(v>top.fbi)top={fbi:v,hour:h};
    });
  }
  return n<6?null:{fbi:top.fbi,hour:top.hour,by:by,cure:cure,dry:s.dry,set:s};
}
function fireOfficial(date){return _fire&&_fire.key===fireKey()&&_fire.days?_fire.days[date]||null:null;}
// What leads for a day: the official rating, or the estimate where there isn't one
function fireDay(fc,date){
  var o=fireOfficial(date);
  if(o)return{off:o,fbi:o.fbi,info:ffdiInfo(o.fbi)};
  var e=fireEst(fc,date);return e?{est:e,fbi:e.fbi,info:ffdiInfo(e.fbi)}:null;
}

// ── Official ratings ─────────────────────────────────────────────────────────
function fireKey(){return window._currentLat==null?"":(+window._currentLat).toFixed(3)+","+(+window._currentLon).toFixed(3);}
function fireLoad(fc){
  if(!fireIsAU(fc)||window._currentLat==null)return;
  var key=fireKey(),tz=fc.timezone,age=_fire?Date.now()-_fire.at:1e12;
  if(_fire&&_fire.key===key&&(_fire.busy||age<(_fire.days?FIRE_FRESH:FIRE_RETRY)))return;
  var old=_fire&&_fire.key===key&&_fire.days?_fire:null,me=_fire={key:key,at:Date.now(),busy:true,days:old?old.days:null,state:old?old.state:null};
  var pt=(+window._currentLon).toFixed(4)+","+(+window._currentLat).toFixed(4);
  function q(url,fields,near){return fetchJSONTimeout(url+"?geometry="+pt+"&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects"+(near?"&distance=8000&units=esriSRUnit_Meter":"")+"&outFields="+fields+"&returnGeometry=false&f=json",12000)
    .then(function(d){if(!d||!d.features)throw new Error("bad");return d.features.map(function(f){return f.attributes;});});}
  var F="DIST_NAME,STATE_CODE,FireBehavIndex,FireDanger,Start_Time,End_Time";
  q(FIRE_BOM,F).then(function(a){return a.length?a:q(FIRE_BOM,F,true);})      // a jetty or beach just outside the district's edge
  .then(function(a){
    var days={},st=null;
    a.forEach(function(x){
      if(x.FireBehavIndex==null||!x.Start_Time||!x.End_Time)return;
      var dt=fireDateIn(tz,(x.Start_Time+x.End_Time)/2);st=st||(/Capital Territory/.test(x.DIST_NAME)?"ACT":x.STATE_CODE);
      if(!days[dt]||days[dt].fbi<x.FireBehavIndex)days[dt]={fbi:x.FireBehavIndex,dist:x.DIST_NAME};
    });
    if(!Object.keys(days).length)throw new Error("none");
    me.days=days;me.state=st;
    if(st!=="SA")return;
    return q(FIRE_CFS,"*").then(function(b){
      b.forEach(function(x){for(var i=0;i<=4;i++){
        var m=/^(\d\d)\/(\d\d)\/(\d{4})$/.exec(x["ratingdate_"+i]||""),v=parseInt(x["fbi"+i],10);if(!m||isNaN(v))continue;
        var dt=m[3]+"-"+m[2]+"-"+m[1],p=days[dt];
        if(!p||p.dist===x.firebandistrict)days[dt]={fbi:v,dist:x.firebandistrict,ban:x["tfb"+i]==="Yes"};
      }});
    }).catch(function(){});
  }).catch(function(e){me.err=e&&e.message==="none"?"none":"load";})
  .then(function(){
    me.busy=false;me.at=Date.now();
    if(_fire!==me)return;
    if(typeof reRenderLive==="function"&&window._FC)reRenderLive();
    var p=window._firePop,ov=document.getElementById("pop-ov");
    if(p&&ov&&ov.classList.contains("open")&&document.getElementById("fire-pop"))showFirePop(p.date,p.backDi);
  });
}
// The same day from three weather models, for the range in the pop-up
function fireModels(fc){
  var key=fireKey();
  if(_fireM&&_fireM.key===key&&(_fireM.busy||Date.now()-_fireM.at<(_fireM.d?FIRE_FRESH*2:FIRE_RETRY)))return;
  var me=_fireM={key:key,at:Date.now(),busy:true};
  fetchJSONTimeout("https://api.open-meteo.com/v1/forecast?latitude="+window._currentLat+"&longitude="+window._currentLon
    +"&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m&models=ecmwf_ifs025,gfs_seamless,icon_seamless&wind_speed_unit=kmh&timezone=auto&forecast_days=10",12000)
  .then(function(d){me.d=d.hourly&&d.hourly.time?d.hourly:null;}).catch(function(){})
  .then(function(){me.busy=false;me.at=Date.now();
    var p=window._firePop;if(_fireM===me&&me.d&&p&&document.getElementById("fire-pop"))showFirePop(p.date,p.backDi);});
}
function fireRange(fc,date,e){
  var v=[e.fbi],M=_fireM&&_fireM.key===fireKey()?_fireM.d:null;
  if(M)["ecmwf_ifs025","gfs_seamless","icon_seamless"].forEach(function(m){
    if(!M["temperature_2m_"+m])return;
    var x=fireEst(fc,date,{time:M.time,t:M["temperature_2m_"+m],rh:M["relative_humidity_2m_"+m],w:M["wind_speed_10m_"+m]});if(x)v.push(x.fbi);});
  return{lo:Math.min.apply(null,v),hi:Math.max.apply(null,v),n:v.length};
}

// ── Pill, day line and pop-up ────────────────────────────────────────────────
function firePill(fc){
  if(!fireIsAU(fc))return fwiPill(fc);
  var today=fireDateIn(fc.timezone,Date.now());
  if(_fire&&_fire.key===fireKey()&&_fire.busy&&!_fire.days)return null;       // wait for the official rating
  var d=fireDay(fc,today);if(!d||(!d.info&&!(d.off&&d.off.ban)))return null;
  var ban=d.off&&d.off.ban,i=d.info||ffdiInfo(12),al=d.fbi>=24||ban;
  return{alert:al,html:"<span class='ann ann-fire' style='color:"+i.tx+";border-color:"+i.col+";background:"+hzRgba(i.col,0.18)+"' onclick='showFirePop(\""+today+"\",null)'>🔥 "+(al?"Fire danger: ":"")+i.label+(d.off?"":" (estimate)")+(ban?" · total fire ban":"")+"</span>"};
}
function fireDayLine(fc,date,di){
  if(!fireIsAU(fc))return fwiDayLine(fc,date,di);
  var d=fireDay(fc,date);if(!d||(!d.info&&!(d.off&&d.off.ban)))return"";
  var i=d.info||{label:"No rating",tx:"var(--text)"};
  return"<div style='color:"+i.tx+";cursor:pointer' onclick='showFirePop(\""+date+"\","+di+")'>🔥 Fire danger"+(d.off?"":" estimate")+": "+i.label+" ("+d.fbi+")"+(d.off&&d.off.ban?" · total fire ban":"")+" ›</div>";
}
function fireHr(h){return h===0?"midnight":h===12?"midday":h<12?h+" am":(h-12)+" pm";}
function showFirePop(date,backDi){
  var fc=window._FC;if(!fireIsAU(fc))return;
  window._firePop={date:date,backDi:backDi};
  fireLoad(fc);fireModels(fc);
  var o=fireOfficial(date),e=fireEst(fc,date),home=fireAtHome(),main=o?ffdiInfo(o.fbi):e?ffdiInfo(e.fbi):null;
  var who=FIRE_WHO[_fire&&_fire.state]||["your state’s fire service",""],busy=_fire&&_fire.busy&&!_fire.days;
  var link=who[1]?"<a href='https://"+who[1]+"' target='_blank' rel='noopener' style='color:inherit;text-decoration:underline'>"+who[0]+"</a>":who[0];
  var key={Moderate:"Plan and prepare.",High:"Be ready to act.",Extreme:"Take action now to protect your life and property.",Catastrophic:"For your survival, leave bush fire risk areas."};
  var dn=new Date(date+"T12:00:00Z").toLocaleDateString("en-AU",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"});
  var adv="";
  if(o&&o.ban)adv+="<div style='font-weight:800;margin-bottom:6px'>🚫 Total fire ban in "+o.dist+".</div>";
  adv+=(main&&main.label!=="Moderate"
    ?"Know your bushfire plan and your triggers to leave, and keep up with warnings."
    :"Stay aware of conditions, and check local restrictions before lighting fires or using machinery outdoors.")
    +(o&&o.ban?" Check what’s not allowed with ":" Total fire bans are usually declared the evening before. Check with ")+link+".";
  if(e){
    var r=fireRange(fc,date,e),f=function(v){return v>=200?"200+":String(v);},s=e.set,rows=s.f.map(function(k){return(s.sparse?"sparse, short grass":FIRE_KIND[k].s.toLowerCase())+" "+f(e.by[k]);}),long=s.sparse?fireEst(fc,date,null,["grass"]):null;
    var spread=r.hi-r.lo>=5,est=spread?f(r.lo)+"–"+f(r.hi):f(e.fbi),hiI=ffdiInfo(r.hi),grassy=s.f.some(function(k){return k!=="bush";});
    adv+="<div class='fire-est'><div class='fire-est-h'>"+(home?"At home":"At this place")+": about "+est+" <small>our estimate</small></div>"
      +"<div>"+(e.fbi>=12&&e.hour!=null?"Worst around "+fireHr(e.hour)+". ":"")+"In the main forecast: "+rows.join(", ")+"."
      +(spread?" The range is from different weather models, which don’t agree on the wind or the timing.":"")+"</div>"
      +(long&&long.fbi>=24&&long.fbi>r.hi?"<div style='font-weight:800;margin-top:5px'>Near long dry grass or a crop it would be about "+f(long.fbi)+", so go by that if there’s any around you.</div>":"")
      +(o&&hiI&&r.hi>=(o.fbi<12?12:o.fbi<24?24:o.fbi<50?50:100)?"<div style='font-weight:800;margin-top:5px'>This could be higher than the district’s rating, so plan for the higher one.</div>":"")
      +(o&&main&&r.hi<o.fbi?"<div style='margin-top:5px'>A lower number here doesn’t make it safe. Go by the official rating.</div>":"");
    if(home){
      adv+="<div class='fire-q'>What’s around your home? <small>Pick all that apply</small></div><div class='fire-ch'>"
        +Object.keys(FIRE_KIND).map(function(k){var on=s.set&&s.f.indexOf(k)>=0;return"<button aria-pressed='"+on+"' class='"+(on?"on":"")+"' onclick='firePick(\""+k+"\")'>"+FIRE_KIND[k].n+"</button>";}).join("")+"</div>"
        +(s.set?"":"<div>Until you choose, this assumes "+(s.sparse?"the sparse, short grass that’s typical of this district":"long grass and bush")+".</div>");
      if(grassy)adv+="<div class='fire-q'>How dry is the grass?</div><div class='fire-ch'>"
        +[["auto","Estimate it"]].concat(Object.keys(FIRE_DRY).map(function(k){return[k,FIRE_DRY[k].n];})).map(function(b){var on=(e.dry||"auto")===b[0];return"<button aria-pressed='"+on+"' class='"+(on?"on":"")+"' onclick='fireDry(\""+b[0]+"\")'>"+b[1]+"</button>";}).join("")+"</div>"
        +"<div>"+(e.dry?"Your answer is used for three weeks, then it goes back to an estimate.":"Estimated at about "+e.cure+"% dry from the last month’s rain and heat.")+"</div>";
    }else adv+="<div style='margin-top:5px'>This assumes "+(s.sparse?"the sparse, short grass that’s typical of this district":"long grass and bush nearby")+(grassy?", with the grass about "+e.cure+"% dry":"")+"."+(fireHome()?" You can say what’s around your own home from your home location.":" Set this as your default location (⌂) to say what’s around you.")+"</div>";
    adv+="<div style='margin-top:7px'>⛰️ This assumes flat ground. Fire runs faster uphill, roughly doubling in speed for every 10° of slope, so a home above a gully or slope is at more risk than the number suggests.</div></div>";
  }
  hazardPop({title:"Fire danger",col:main?main.col:"#64BF30",tx:main?main.tx:"var(--fd-mod)",
    headline:"🔥 "+(main?main.label+" fire danger":o?"No fire danger rating":"Low fire danger")+(o?" · "+o.fbi:e?" · estimate":""),
    sub:(o?"Official rating for "+o.dist+", "+dn:busy?"Getting the official rating…":_fire&&_fire.err==="load"?dn+" · The official rating didn’t load, so this is an estimate":_fire&&_fire.days&&date>Object.keys(_fire.days).sort().pop()?dn+" · Official ratings aren’t out this far ahead, so this is an estimate":dn+" · No official rating found for here, so this is an estimate"),
    lead:main?key[main.label]:"Most fires are unlikely to spread fast or be a threat.",
    advice:"<div id='fire-pop'>"+adv+"</div>",
    foot:"Official ratings: Bureau of Meteorology"+(_fire&&_fire.state==="SA"?" and CFS":"")+", by way of public map services that can lag the source. They’re set by the most dangerous tenth of the whole district, not by one spot. Later days are preliminary and can change. The estimate uses this place’s forecast with the grass and forest models behind the official system, typical fuel amounts and flat ground. It’s a guide only. In a fire, follow official warnings, and call 000 in an emergency.",
    backDi:backDi});
}

// ── Outside Australia: the Canadian Fire Weather Index (FWI) ─────────────────
// Van Wagner & Pickett 1985/1987, worked out once a day from midday temperature, humidity and wind and
// the rain in the 24 hours before. It describes the mid-afternoon peak. Three moisture codes carry over
// from day to day: fine surface fuels (FFMC), the layer under them (DMC) and deep, slow-drying fuels (DC).
// The deep one takes weeks to settle and the forecast only holds 32 past days, so those days are run
// twice: the first time through stands in for the month before.
// Classes are the ones the EU's global and European fire systems (GWIS and EFFIS) use for every country.
var FWI_CLS=[
  {at:70,label:"Very extreme",col:"#C2185B",tx:"var(--fd-vext)",lead:"Fires could spread very fast and be close to impossible to control."},
  {at:50,label:"Extreme",col:"#E5391F",tx:"var(--fd-red)",lead:"Fires could start easily, spread fast and be very hard to control."},
  {at:38,label:"Very high",col:"#F78100",tx:"var(--fd-ext)",lead:"Fires could start easily, spread quickly and be hard to control."},
  {at:21.3,label:"High",col:"#FFDD39",tx:"var(--fd-high)",lead:"Fires could start easily and spread. Take care with anything that could spark."},
  {at:11.2,label:"Moderate",col:"#64BF30",tx:"var(--fd-mod)",lead:"Fires can start, but usually spread slowly enough to control."}];
function fwiInfo(v){for(var i=0;i<FWI_CLS.length;i++)if(v>=FWI_CLS[i].at)return FWI_CLS[i];return null;}
// Day-length factors by month, for the latitude band
function fwiLe(lat,m){
  return(lat>=30?[6.5,7.5,9,12.8,13.9,13.9,12.4,10.9,9.4,8,7,6]:lat>=10?[7.9,8.4,8.9,9.5,9.9,10.2,10.1,9.7,9.1,8.6,8.1,7.8]
    :lat>-10?[9,9,9,9,9,9,9,9,9,9,9,9]:lat>-30?[10.1,9.6,9.1,8.5,8.1,7.8,7.9,8.3,8.9,9.4,9.9,10.2]:[11.5,10.5,9.2,7.9,6.8,6.2,6.5,7.4,8.7,10,11.2,11.8])[m-1];
}
function fwiLf(lat,m){
  var N=[-1.6,-1.6,-1.6,0.9,3.8,5.8,6.4,5,2.4,0.4,-1.6,-1.6];
  return lat>=10?N[m-1]:lat>-10?1.4:N[(m+5)%12];
}
// One day. s: yesterday's {f,p,d}; returns today's, with isi, bui and fwi
function fwiStep(s,t,rh,w,rain,lat,m){
  rh=Math.max(0,Math.min(100,rh));w=Math.max(0,w);rain=Math.max(0,rain);
  // Fine fuels
  var mo=147.2*(101-s.f)/(59.5+s.f);
  if(rain>0.5){
    var rf=rain-0.5,mr=mo+42.5*rf*Math.exp(-100/(251-mo))*(1-Math.exp(-6.93/rf));
    if(mo>150)mr+=0.0015*Math.pow(mo-150,2)*Math.sqrt(rf);
    mo=Math.min(250,mr);
  }
  var ed=0.942*Math.pow(rh,0.679)+11*Math.exp((rh-100)/10)+0.18*(21.1-t)*(1-Math.exp(-0.115*rh)),mm=mo;
  if(mo>ed){
    var ko=0.424*(1-Math.pow(rh/100,1.7))+0.0694*Math.sqrt(w)*(1-Math.pow(rh/100,8));
    mm=ed+(mo-ed)*Math.pow(10,-ko*0.581*Math.exp(0.0365*t));
  }else{
    var ew=0.618*Math.pow(rh,0.753)+10*Math.exp((rh-100)/10)+0.18*(21.1-t)*(1-Math.exp(-0.115*rh));
    if(mo<ew){
      var q=(100-rh)/100,kl=0.424*(1-Math.pow(q,1.7))+0.0694*Math.sqrt(w)*(1-Math.pow(q,8));
      mm=ew-(ew-mo)*Math.pow(10,-kl*0.581*Math.exp(0.0365*t));
    }
  }
  var f=Math.max(0,Math.min(101,59.5*(250-mm)/(147.2+mm)));
  // The layer under them
  var p=s.p;
  if(rain>1.5){
    var re=0.92*rain-1.27,mp=20+Math.exp(5.6348-p/43.43),b=p<=33?100/(0.5+0.3*p):p<=65?14-1.3*Math.log(p):6.2*Math.log(p)-17.2;
    p=Math.max(0,244.72-43.43*Math.log(mp+1000*re/(48.77+b*re)-20));
  }
  p+=t>-1.1?1.894*(t+1.1)*(100-rh)*fwiLe(lat,m)*1e-4:0;
  // Deep fuels
  var d=s.d;
  if(rain>2.8){var rd=0.83*rain-1.27;d=Math.max(0,400*Math.log(800/(800*Math.exp(-d/400)+3.937*rd)));}
  d+=Math.max(0,0.36*(Math.max(-2.8,t)+2.8)+fwiLf(lat,m))/2;
  // Spread, fuel available, and the index
  var mi=147.2*(101-f)/(59.5+f),isi=0.208*Math.exp(0.05039*w)*91.9*Math.exp(-0.1386*mi)*(1+Math.pow(mi,5.31)/4.93e7);
  var bui=p<=0?0:p<=0.4*d?0.8*p*d/(p+0.4*d):p-(1-0.8*d/(p+0.4*d))*(0.92+Math.pow(0.0114*p,1.7));bui=Math.max(0,bui);
  var B=0.1*isi*(bui<=80?0.626*Math.pow(bui,0.809)+2:1000/(25+108.64*Math.exp(-0.023*bui)));
  return{f:f,p:p,d:d,isi:isi,bui:bui,fwi:B>1?Math.exp(2.72*Math.pow(0.434*Math.log(B),0.647)):B};
}
// The index for every day in the forecast: {date:{fwi,isi,bui,…}}, kept until the forecast changes
var _fwi=null;
function fwiDays(fc){
  if(!fc||!fc.hourly||!fc.hourly.relative_humidity_2m)return{};
  if(_fwi&&_fwi.fc===fc)return _fwi.days;
  var H=fc.hourly,by={},ds=[],D=fc.daily||{},lat=fc.latitude!=null?fc.latitude:window._currentLat||45;
  for(var i=0;i<H.time.length;i++)if(H.time[i].slice(11,13)==="12"){
    var dt=H.time[i].slice(0,10),r=0,n=0;
    for(var k=Math.max(0,i-23);k<=i;k++)if(H.precipitation&&H.precipitation[k]!=null){r+=H.precipitation[k];n++;}
    if(!n){var di=(D.time||[]).indexOf(dt);r=di>=0&&(D.precipitation_sum||[])[di]||0;}
    if(H.temperature_2m[i]==null||H.relative_humidity_2m[i]==null||H.wind_speed_10m[i]==null)continue;
    ds.push([dt,H.temperature_2m[i],H.relative_humidity_2m[i],H.wind_speed_10m[i],r]);
  }
  var today=fireDateIn(fc.timezone,Date.now()),s={f:85,p:6,d:15},past=ds.filter(function(x){return x[0]<today;});
  function run(l,keep){l.forEach(function(x){s=fwiStep(s,x[1],x[2],x[3],x[4],lat,+x[0].slice(5,7));if(keep)by[x[0]]=s;});}
  if(past.length>=20)run(past,false);
  run(ds,true);
  _fwi={fc:fc,days:past.length>=20?by:{}};      // a backup forecast without the past weeks can't give one
  return _fwi.days;
}
// In a desert the weather alone scores high all year, though there may be little to burn
function fwiDesert(){var e=window._climCur;return!!(e&&e.koppen&&typeof koppenKey==="function"&&/^BW/.test(koppenKey(e.koppen)||""));}
function fwiPill(fc){
  var today=fireDateIn(fc.timezone,Date.now()),x=fwiDays(fc)[today],i=x&&fwiInfo(x.fwi);if(!i)return null;
  var al=x.fwi>=38&&!fwiDesert();
  return{alert:al,html:"<span class='ann ann-fire' style='color:"+i.tx+";border-color:"+i.col+";background:"+hzRgba(i.col,0.18)+"' onclick='showFwiPop(\""+today+"\",null)'>🔥 "+(al?"Fire danger: ":"")+i.label+"</span>"};
}
function fwiDayLine(fc,date,di){
  var x=fwiDays(fc)[date],i=x&&fwiInfo(x.fwi);
  return i?"<div style='color:"+i.tx+";cursor:pointer' onclick='showFwiPop(\""+date+"\","+di+")'>🔥 Fire danger: "+i.label+" ("+Math.round(x.fwi)+") ›</div>":"";
}
function showFwiPop(date,backDi){
  var fc=window._FC,x=fwiDays(fc)[date];if(!x)return;
  var i=fwiInfo(x.fwi),big=x.fwi>=38,pick=function(v,a){for(var k=0;k<a.length;k++)if(v<a[k][0])return a[k][1];};
  var dn=new Date(date+"T12:00:00Z").toLocaleDateString("en-AU",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"});
  hazardPop({title:"Fire danger",col:i?i.col:"#64BF30",tx:i?i.tx:"var(--fd-mod)",
    headline:"🔥 "+(i?i.label:"Low")+" fire danger · "+Math.round(x.fwi),
    sub:"Fire Weather Index estimate, "+dn,
    lead:i?i.lead:"Fires are unlikely to start easily or spread far.",
    advice:(big?"If you’re near bush, forest or dry grass, know how you’d leave and where you’d go, and keep up with local warnings. Avoid anything outdoors that makes a flame or sparks."
        :"Check local restrictions before lighting fires or using machinery outdoors.")
      +"<div class='fire-est'><div>💨 Spread: <b>"+pick(x.isi,[[3.2,"slow"],[7.5,"moderate"],[13.4,"fast"],[1e9,"very fast"]])+"</b>, from the wind and how dry the fine fuels are</div>"
      +"<div>🪵 Dry fuel to burn: <b>"+pick(x.bui,[[24.2,"little"],[40.7,"some"],[73.3,"a lot"],[1e9,"a great deal"]])+"</b>, from the past weeks’ rain and heat</div></div>"
      +(fwiDesert()?"<div style='margin-top:9px'>🏜️ This is a desert climate. The weather alone scores high here most of the year, but where there’s little to burn, the real danger is much lower.</div>":""),
    foot:"This isn’t an official rating. It’s the Canadian Fire Weather Index, worked out from this place’s forecast, with the danger classes used by the EU’s global fire monitoring system. It was designed for forests and looks only at the weather, so it can’t see what’s growing here or how steep the land is, and it can miss fast grass fires. Your country’s own rating may use another scale. Check with your local fire authority for official warnings and fire bans.",
    backDi:backDi});
}
