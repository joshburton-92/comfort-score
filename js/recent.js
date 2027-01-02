// Comfort Score · recent.js — recent days: the tiles left of Today, a day's hours, the last 30 days, and saving days at home
// Loaded by index.html after forecast.js and the Indoors files (classic script, deferred). All names are global.
//
// Past days come with every forecast (past_days=32), as weather-model estimates. When the place is a Weather Underground
// station, its own readings replace them, hour by hour. Min is the low the night after, as on the forecast tiles.
var REC_TILES=7,REC_MAX=30;
var _rec=null,_recWU={key:"",at:0,d:null},_recAsk=0,_recGo=null;
function recPlace(fc){return fc?(+fc.latitude).toFixed(2)+","+(+fc.longitude).toFixed(2):"";}
function recToday(fc){return new Intl.DateTimeFormat("en-CA",{timeZone:fc.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
function recFmt(d,o){return new Intl.DateTimeFormat("en-AU",Object.assign({timeZone:"UTC"},o)).format(new Date(d+"T12:00:00Z"));}
function recAdd(d,n){return new Date(Date.parse(d+"T12:00:00Z")+n*864e5).toISOString().slice(0,10);}
// The station this place is, if it is one
function recStation(){
  var h=airAtHome()?indHome():null;if(h&&h.wu&&h.wu.id&&h.wu.key)return h.wu;
  var w=window._currentWU;return w&&w.stationId&&w.apiKey?{id:w.stationId,key:w.apiKey}:null;
}
// A month of the station's readings, kept for an hour. Hourly for the whole month in one request; if Weather Underground
// won't give that, the last 7 days hourly, with its daily summaries for the rest.
// The tiles are redrawn several times as a page loads, so one request is shared. A failure is tried again after 2 minutes.
function recFetch(wu,today){
  var key=wu.id+"|"+today;
  if(_recWU.key===key&&Date.now()-_recWU.at<3600000)return Promise.resolve(_recWU.d);
  if(_recGo&&_recGo.key===key&&Date.now()-_recGo.at<120000)return _recGo.p;
  var go={key:key,at:Date.now(),p:recAsk(wu,today,key)};_recGo=go;
  return go.p;
}
function recAsk(wu,today,key){
  var base="https://api.weather.com/v2/pws/",q="?stationId="+encodeURIComponent(wu.id)+"&format=json&units=m&numericPrecision=decimal&apiKey="+encodeURIComponent(wu.key);
  var rng="&startDate="+recAdd(today,-REC_MAX).replace(/-/g,"")+"&endDate="+today.replace(/-/g,"");
  var j=function(u){var c=new AbortController(),t=setTimeout(function(){c.abort();},15000);return fetch(u,{signal:c.signal}).then(function(r){clearTimeout(t);if(!r.ok||r.status===204)throw new Error("HTTP "+r.status);return r.json();}).then(function(d){if(!d||!d.observations||!d.observations.length)throw new Error("no readings");return d.observations;});};
  var hourly=j(base+"history/hourly"+q+rng).catch(function(){return j(base+"observations/hourly/7day"+q);}).catch(function(){return[];});
  var daily=j(base+"history/daily"+q+rng).catch(function(){return j(base+"dailysummary/7day"+q).catch(function(){return[];});});
  return Promise.all([hourly,daily]).then(function(r){
    if(!r[0].length&&!r[1].length)throw new Error("no readings");
    var n=function(v){return typeof v==="number"&&isFinite(v)?v:null;},H={},D={},by={};
    r[1].concat([]).forEach(function(o){var d=String(o.obsTimeLocal||"").slice(0,10),m=o.metric||{};if(d.length===10&&n(m.tempHigh)!=null)D[d]={hi:n(m.tempHigh),lo:n(m.tempLow),rain:n(m.precipTotal),wind:n(m.windspeedHigh),gust:n(m.windgustHigh),dp:n(m.dewptAvg)};});
    r[0].forEach(function(o){var s=String(o.obsTimeLocal||""),m=o.metric||{};if(s.length<13||n(m.tempAvg)==null)return;
      var k=s.slice(0,10)+"T"+s.slice(11,13);H[k]={t:m.tempAvg,hi:n(m.tempHigh),lo:n(m.tempLow),dp:n(m.dewptAvg),w:n(m.windspeedAvg),wh:n(m.windspeedHigh),g:n(m.windgustHigh),p:n(m.precipTotal)};(by[s.slice(0,10)]=by[s.slice(0,10)]||[]).push(k);});
    // Hourly rain is the day's running total, so each hour is the step up from the one before
    Object.keys(by).forEach(function(d){var prev=0;by[d].sort().forEach(function(k){var p=H[k].p;if(p==null){H[k].mm=null;return;}H[k].mm=Math.max(0,Math.round((p-prev)*100)/100);prev=Math.max(prev,p);});by[d].n=by[d].length;by[d].tot=prev;});
    _recWU={key:key,at:Date.now(),d:{h:H,d:D,by:by}};_recGo=null;return _recWU.d;
  });
}
// Every past day, newest first, from the forecast's past hours with the station's in their place. wu: recFetch's answer or null
function recBuild(fc,wu){
  var H=fc.hourly,D=fc.daily,N=H.time.length,today=recToday(fc),i0=fcNowIdx(fc),c=function(a){return(a||[]).slice();};
  if(!D||!D.time||i0<0)return[];
  var t=c(H.temperature_2m),dp=c(H.dew_point_2m),w=c(H.wind_speed_10m),g=c(H.wind_gusts_10m),mm=c(H.precipitation),low=D.low_after||[],part=D.low_after_part||[],hiS=null,lowS=null;
  if(wu){
    var TL=t.slice(),TH=t.slice(),any=0;
    for(var i=0;i<=i0&&i<N;i++){
      var k=H.time[i].slice(0,13),b=wu.h[k],a=wu.h[indHourKey(H.time[i],-1)];
      var mid=function(f){return a&&b&&a[f]!=null&&b[f]!=null?(a[f]+b[f])/2:b&&b[f]!=null?b[f]:null;};       // on the hour is between the averages either side
      if(!b)continue;any++;
      var v=mid("t");if(v!=null)t[i]=v;v=mid("dp");if(v!=null)dp[i]=Math.min(v,t[i]);v=mid("w");if(v!=null)w[i]=v;if(b.g!=null)g[i]=b.g;if(b.mm!=null)mm[i]=b.mm;
      TL[i]=b.lo!=null?b.lo:b.t;TH[i]=b.hi!=null?b.hi:b.t;
    }
    if(any){
      var mk=function(T){var mx=D.time.map(function(d){var m=null;for(var z=H.time.indexOf(d+"T00:00"),q=0;z>=0&&q<24&&z+q<N;q++)if(T[z+q]!=null&&(m==null||T[z+q]>m))m=T[z+q];return m;}),o={daily:{time:D.time,temperature_2m_max:mx},hourly:{time:H.time,temperature_2m:T}};fcNightLows(o);return o.daily;};
      hiS=mk(TH).temperature_2m_max;lowS=mk(TL).low_after;
    }
  }
  var out=[],r1=function(v){return v==null?null:Math.round(v*10)/10;};
  for(var n=1;n<=REC_MAX;n++){
    var d=recAdd(today,-n),x=D.time.indexOf(d),s=H.time.indexOf(d+"T00:00");if(x<0||s<0)break;
    var at=function(k){var v=(D[k]||[])[x];return v==null?null:v;},o={d:d,n:n,s:s,src:0,hi:at("temperature_2m_max"),lo:low[x]!=null?low[x]:at("temperature_2m_min"),rain:at("precipitation_sum"),snow:at("snowfall_sum"),wind:at("wind_speed_10m_max"),gust:null,code:fcDayCode(fc,x),part:!!part[x]||n===1&&placeMinNow(fc)<600};
    var sh=wu&&wu.by[d]&&wu.by[d].n>=20&&hiS,sd=wu&&wu.d[d];
    if(sh||sd){
      var nx=wu.d[recAdd(d,1)],mx=function(f){return wu.by[d].reduce(function(m,k){var v=wu.h[k][f];return v!=null&&(m==null||v>m)?v:m;},null);};
      o.src=1;
      if(sh){o.hi=hiS[x];if(lowS[x]!=null)o.lo=lowS[x];o.wind=mx("wh")!=null?mx("wh"):o.wind;o.gust=mx("g");o.rain=sd&&sd.rain!=null?sd.rain:mx("p")!=null?wu.by[d].tot:o.rain;}
      else{o.hi=sd.hi;if(nx&&nx.lo!=null)o.lo=nx.lo;if(sd.rain!=null)o.rain=sd.rain;if(sd.wind!=null)o.wind=sd.wind;o.gust=sd.gust;}
      // The station knows whether it rained
      if(o.rain!=null&&!o.snow){if(o.rain<0.2&&o.code>=51)o.code=2;else if(o.rain>=0.2&&o.code!=null&&o.code<51)o.code=61;}
    }
    var best=null,worst=null,pool=[],sum=0,cnt=0;
    for(i=s;i<s+24&&i<N;i++){
      if(o.gust==null||!o.src){if(g[i]!=null&&(o.gust==null||g[i]>o.gust))o.gust=g[i];}
      if(t[i]==null||dp[i]==null||w[i]==null)continue;sum+=dp[i];cnt++;pool.push(i);
    }
    var wake=pool.filter(function(i){return!inSleep(fcMin(H.time[i]));});
    (wake.length?wake:pool).forEach(function(i){var v=calc(t[i],dp[i],w[i],mm[i]||0).score;if(!best||v>best.v)best={v:v,i:i};if(!worst||v<worst.v)worst={v:v,i:i};});
    if(o.hi==null||o.lo==null||!best)continue;
    o.dp=cnt?sum/cnt:null;o.best=best.v;o.worst=worst.v;o.bestAt=airHr(H.time[best.i]);
    ["hi","lo","rain","wind","gust","dp","snow"].forEach(function(f){o[f]=r1(o[f]);});
    out.push(o);
  }
  out.h={t:t,dp:dp,w:w,mm:mm};return out;
}
// ── The tiles ──────────────────────────────────────────────────────────────
function recTodayTile(){return document.querySelector("#forecast-row-7 > [onclick='show7DaySlot(0)']");}
function recOffset(){var s=document.getElementById("forecast-strip-7"),e=recTodayTile();return s&&e&&s.clientWidth?e.getBoundingClientRect().left-s.getBoundingClientRect().left:null;}
var _recPos=null,_recSeen="";
// Called before the tiles are redrawn: how far Today was from the left edge, to put it back there
function recKeep(fc){var p=recPlace(fc);if(p===_recSeen){var o=recOffset();if(o!=null)_recPos=o;}else{_recSeen=p;_recPos=null;}}
function recPlaceStrip(){var s=document.getElementById("forecast-strip-7"),o=recOffset();if(o==null)return false;s.scrollLeft+=Math.round(o-(_recPos==null?38:_recPos));return true;}
function recTileHtml(o){
  var st=wxStyle(o.code),f={daily:{time:[o.d],temperature_2m_max:[o.hi],low_after:[o.lo],precipitation_sum:[o.rain],snowfall_sum:[o.snow],wind_speed_10m_max:[o.wind]}};
  return"<div class='fc-slot-7 fc-past' style='"+(st.bg?"background:"+st.bg+";":"")+"' onclick='showRecDay("+o.n+")'><div class='fc-day'>"+(o.n===1?"Yesterday":recFmt(o.d,{weekday:"short"}))+(st.emoji?" "+st.emoji:"")+"</div>"+fcDateLine(o.d)
    +fcTileBody(f,o.d,o.best,scoreTx(o.best),o.bestAt,o.worst,scoreTx(o.worst))+"</div>";
}
function recDraw(fc){
  var row=document.getElementById("forecast-row-7"),line=document.getElementById("rec-line");if(!row)return;
  Array.prototype.slice.call(row.querySelectorAll(".fc-past,.fc-past-bar")).forEach(function(e){e.remove();});
  var L=_rec?_rec.days:[];
  if(L.length&&recTodayTile())row.insertAdjacentHTML("afterbegin",L.slice(0,REC_TILES).reverse().map(recTileHtml).join("")+"<div class='fc-past-bar'></div>");
  recPlaceStrip();
  if(line){line.innerHTML=L.length?"<span>"+recLine(L)+"</span> <button type='button' class='air-a' onclick='showRecMonth()'>Last "+Math.min(REC_MAX,L.length)+" days ›</button>":"";line.style.display=L.length?"":"none";}
}
// Called after the forecast tiles are drawn
function recRender(fc){
  var ask=++_recAsk,wu=recStation(),today=recToday(fc),go=function(d,err){try{_rec={days:recBuild(fc,d),fc:fc,wu:wu,err:err||""};}catch(e){console.warn("recent days",e);_rec=null;}recDraw(fc);};
  var kept=wu&&_recWU.key===wu.id+"|"+today?_recWU.d:null;
  go(kept);
  if(!wu){almSave(fc);return;}
  recFetch(wu,today).then(function(d){if(ask!==_recAsk||window._FC!==fc)return;if(d!==kept){recPosNow();go(d);}almSave(fc);})
    .catch(function(e){if(ask!==_recAsk||window._FC!==fc)return;if(_rec)_rec.err=e.message;almSave(fc);});
}
function recPosNow(){var o=recOffset();if(o!=null)_recPos=o;}
// The strip has no width until its card and tab are showing, so Today is lined up then
if(window.ResizeObserver)document.addEventListener("DOMContentLoaded",function(){
  var s=document.getElementById("forecast-strip-7"),w=0;if(!s)return;
  new ResizeObserver(function(){var n=s.clientWidth;if(n&&!w)recPlaceStrip();if(!n&&w)_recPos=null;w=n;}).observe(s);
});
// ── In words ───────────────────────────────────────────────────────────────
function recSpan(n){return n>=28?"a month":n>=14&&n%7===0?n/7+" weeks":n+" days";}
function recLine(L){
  var y=L[0],out=[],run=function(f){var n=1;while(n<L.length&&f(L[n]))n++;return n;},c=[];
  if(y&&y.n===1){
    c.push([run(function(o){return o.hi<y.hi;}),"warmest day"],[run(function(o){return o.hi>y.hi;}),"coolest day"]);
    if(!y.part)c.push([run(function(o){return o.lo>y.lo;}),"coldest night"],[run(function(o){return o.lo<y.lo;}),"warmest night"]);
    c.sort(function(a,b){return b[0]-a[0];});
    if(c[0][0]>=7)out.push((/night/.test(c[0][1])?"Last night was the ":"Yesterday was the ")+c[0][1]+" in "+recSpan(c[0][0])+".");
  }
  var wk=L.slice(0,7),wet=function(o){return(o.rain||0)>=0.2||(o.snow||0)>0;},mm=0,cm=0,last=null;
  wk.forEach(function(o){var r=fcRainSnow(o.rain,o.snow);mm+=r.rain||0;cm+=r.snow||0;});
  for(var i=0;i<L.length&&!last;i++)if(wet(L[i]))last=L[i];
  if(!last)out.push("No rain in the last "+L.length+" days.");
  else if(last.n>7)out.push("No rain for "+(last.n-1)+" days before today.");
  else out.push([mm>=0.2?(mm<9.95?mm.toFixed(1):Math.round(mm))+" mm of rain":"",cm?(cm<9.95?cm.toFixed(1):Math.round(cm))+" cm of snow":""].filter(Boolean).join(" and ")+" in the last 7 days"+(last.n>=3?", none since "+recFmt(last.d,{weekday:"long"}):"")+".");
  return out.join(" ");
}
function recNormal(fc,d){
  try{var e=findClimEntry(fc.latitude,fc.longitude,fc.elevation,CLIM_HAZARD_KM,true);return e&&e.monthly&&e.monthly.length>=12?anomNormal(e.monthly,d):null;}catch(e){return null;}
}
function recWet(o){var r=fcRainSnow(o.rain,o.snow),f=function(v){return v<9.95?v.toFixed(1):String(Math.round(v));},a=[];if(r.rain>=0.2)a.push(f(r.rain)+" mm");if(r.snow)a[r.mostlySnow?"unshift":"push"]("❄️ "+f(r.snow)+" cm");return a;}
function recT(c){return hzDeg(c);}
function recD(c){return hzDeg(c).replace(/[CF]$/,"");}
// ── One day ────────────────────────────────────────────────────────────────
function showRecDay(n,month){
  var R=_rec;if(!R)return;var L=R.days,ix=L.map(function(o){return o.n;}).indexOf(n),o=L[ix],fc=R.fc;if(!o)return;
  var wx=wxStyle(o.code),tx=wxFromCode(o.code),nm=recNormal(fc,o.d),wet=recWet(o),p="";
  if(nm){var dv=o.hi-nm.hi,a=Math.round(Math.abs(dv)*(useFahrenheit?1.8:1)),mo=recFmt(o.d,{month:"long"});p=a<1?"About normal for "+mo+" here.":a+"° "+(dv>0?"warmer":"cooler")+" than a normal "+mo+" day here.";}
  var sum="<div class='rec-box'>"+(tx&&tx.t?"<div><b>"+(wx.emoji?wx.emoji+" ":"")+airCap(tx.t.replace(/\s*[\u2600-\u27BF\uFE0F]|[\uD800-\uDBFF][\uDC00-\uDFFF]/g,"").trim().replace(/\b(rain|snow)ing\b/i,"$1").replace(/\bdrizzling\b/i,"drizzle"))+"</b></div>":"")
    +"<div>🌡️ High "+recT(o.hi)+", low that night "+recT(o.lo)+(o.part?" (so far)":"")+"</div>"+(p?"<div>📊 "+p+"</div>":"")
    +"<div>"+(wet.length?"🌧️ "+wet.join(" and "):"No rain")+"</div>"
    +(o.wind!=null?"<div>💨 Peak wind "+Math.round(o.wind)+" km/h"+(o.gust!=null&&o.gust>Math.max(GUST_SHOW,o.wind)?", gusts to "+Math.round(o.gust)+" km/h":"")+"</div>":"")
    +"<div>😊 Comfort <b style='color:"+scoreTx(o.best)+"'>"+o.best+"</b> at best ("+o.bestAt+"), <b style='color:"+scoreTx(o.worst)+"'>"+o.worst+"</b> at worst</div></div>";
  var H=fc.hourly,h=L.h,rows="";
  for(var i=o.s;i<o.s+24&&i<H.time.length;i+=2){
    if(h.t[i]==null||h.dp[i]==null||h.w[i]==null)continue;
    var sc=calc(h.t[i],h.dp[i],h.w[i],h.mm[i]||0,fcMin(H.time[i])).score,r=fcRainSnow((h.mm[i]||0)+(h.mm[i+1]||0),fcSnowCm(H,i)+(i+1<H.time.length?fcSnowCm(H,i+1):0));
    rows+="<tr style='background:"+SBANDS[bandForScore(sc)].col.replace("0.92","0.10")+"'><th scope='row'>"+airHr(H.time[i])+"</th><td>"+toDisp(h.t[i]).toFixed(1)+"°</td><td>"+toDisp(h.dp[i]).toFixed(1)+"°</td><td>"+Math.round(h.w[i])+"</td><td>"+([r.rain>=0.05?r.rain.toFixed(1):"",r.snow?"❄️"+r.snow.toFixed(1)+"cm":""].filter(Boolean).join(" ")||"—")+"</td><td><b style='color:"+scoreTx(sc)+"'>"+sc+"</b></td></tr>";
  }
  var lab=function(z){return z.n===1?"Yesterday":recFmt(z.d,{weekday:"short"});},old=L[ix+1],nw=L[ix-1],m=month?",1":"";
  var nav="<div class='rec-nav'>"+(old?"<button onclick='showRecDay("+old.n+m+")'>← "+lab(old)+"</button>":"<span></span>")
    +(month?"<button onclick='showRecMonth()'>Last "+L.length+" days</button>":"")
    +(nw?"<button onclick='showRecDay("+nw.n+m+")'>"+lab(nw)+" →</button>":month?"<span></span>":"<button onclick='show7DaySlot(0)'>Today →</button>")+"</div>";
  recPop(recFmt(o.d,{weekday:"long",day:"numeric",month:"long"}),sum+"<table class='rec-t'><thead><tr><th>Time</th><th>Temp</th><th>DP</th><th>km/h</th><th>mm</th><th>Score</th></tr></thead><tbody>"+rows+"</tbody></table><p class='rec-n'>"+recSource(o.src?"all":"none")+"</p>"+nav);
}
function recPop(t,h){closePop();document.getElementById("pop-ttl").textContent=t;var b=document.getElementById("pop-body");b.innerHTML="<div class='washing-reason rec'>"+h+"</div>";b.scrollTop=0;document.getElementById("pop-ov").classList.add("open");}
function recSource(k){
  return k==="all"?"From your weather station.":k==="some"?"From your weather station. Days marked ≈ are weather-model estimates, as the station had too few readings."
    :_rec&&_rec.wu?"Weather-model estimates, as your station’s past readings "+(_rec.err?"couldn’t be loaded.":"weren’t available for this day.")
    :"Weather-model estimates for this spot, not readings from a weather station.";
}
// ── The last 30 days ───────────────────────────────────────────────────────
function showRecMonth(){
  var R=_rec;if(!R||!R.days.length)return;
  var L=R.days,pk=function(f,s){return L.reduce(function(a,o){return o[f]!=null&&(a==null||s*o[f]>s*a[f])?o:a;},null);},hot=pk("hi",1),cold=pk("lo",-1),windy=pk("wind",1),mm=0,cm=0,wetN=0,hi=0,lo=0;
  L.forEach(function(o){var r=fcRainSnow(o.rain,o.snow);mm+=r.rain||0;cm+=r.snow||0;if((o.rain||0)>=0.2||o.snow)wetN++;hi+=o.hi;lo+=o.lo;});
  var wettest=pk("rain",1),sn=L.some(function(o){return o.snow>0;}),st=L.filter(function(o){return o.src;}).length,mix=st&&st<L.length,day=function(o){return recFmt(o.d,{weekday:"short",day:"numeric",month:"short"});};
  var box="<div class='rec-box'><div>🌡️ Average high "+recT(hi/L.length)+", average low "+recT(lo/L.length)+"</div>"
    +"<div>🔺 Warmest "+recT(hot.hi)+" on "+day(hot)+"</div><div>🔻 Coldest night "+recT(cold.lo)+" after "+day(cold)+"</div>"
    +"<div>🌧️ "+(wetN?[mm>=0.2?Math.round(mm*10)/10+" mm of rain":"",cm?Math.round(cm*10)/10+" cm of snow":""].filter(Boolean).join(" and ")+" over "+wetN+" day"+(wetN>1?"s":""):"No rain")+"</div></div>";
  var rows=L.map(function(o){var w=recWet(o);return"<tr onclick='showRecDay("+o.n+",1)'><th scope='row'>"+day(o)+(mix&&!o.src?" ≈":"")+"</th><td"+(o===hot?" class='rec-hi'":"")+">"+recD(o.hi)+"</td><td"+(o===cold?" class='rec-lo'":"")+">"+recD(o.lo)+"</td><td"+(wetN&&o===wettest?" class='rec-wet'":"")+">"+(w.join("<br>")||"—")+"</td><td>"+(o.wind==null?"—":Math.round(o.wind))+"</td></tr>";}).join("");
  var n=almCount();
  recPop("Last "+L.length+" days",box+"<table class='rec-t rec-m'><thead><tr><th>Day</th><th>Max</th><th>Min</th><th>"+(sn?"Rain / snow":"Rain")+"</th><th>Wind km/h</th></tr></thead><tbody>"+rows+"</tbody></table>"
    +"<p class='rec-n'>Min is the low the night after, the same as in the forecast. Wind is the day’s peak. Tap a day for its hours. "+recSource(!st?"none":mix?"some":"all")+(n?" "+n+" day"+(n>1?"s":"")+" saved for your almanac so far.":"")+"</p>");
}
// ── Saving days for the almanac ────────────────────────────────────────────
// One line a day for the saved home, synced: {v, p:{place:{d:{"2027-01-01":[hi, lo, rain mm, snow cm, peak wind, gust, mean dew
// point, best comfort, worst comfort, 1 if from the station]}}}}. A day settles once it's 3 days old; only the station's own
// readings replace an estimate after that.
function almRead(){try{var o=JSON.parse(localStorage.getItem("almanac")||"null");if(o&&o.p)return o;}catch(e){}return{v:1,p:{}};}
function almKey(){var h=airAtHome()?indHome():null;return!h?"":h.wu&&h.wu.id?"wu:"+h.wu.id:(+h.lat).toFixed(2)+","+(+h.lon).toFixed(2);}
function almCount(){var k=almKey(),p=k&&almRead().p[k];return p?Object.keys(p.d).length:0;}
function almSave(fc){
  var k=almKey();if(!k||!_rec||_rec.fc!==fc||fc._src==="met"||fc._src==="stored")return;
  var A=almRead(),P=A.p[k]=A.p[k]||{d:{}},ch=false;
  _rec.days.forEach(function(o){
    if(o.part||o.n===1&&placeMinNow(fc)<720)return;                       // last night's low isn't settled until midday
    var was=P.d[o.d],v=[o.hi,o.lo,o.rain||0,o.snow||0,o.wind,o.gust,o.dp,o.best,o.worst,o.src];
    if(was&&(was[9]>o.src||was[9]===o.src&&o.n>3))return;
    if(JSON.stringify(was)!==JSON.stringify(v)){P.d[o.d]=v;ch=true;}
  });
  if(!ch)return;
  try{localStorage.setItem("almanac",almText(A));}catch(e){console.warn("almanac",e);}
}
