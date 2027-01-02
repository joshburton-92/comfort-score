// Comfort Score · forecast.js — forecast render, world check, forecast scroll, day narrative
// Loaded by index.html (classic script, deferred, in a fixed order). All names are global.
// ── Forecast + history ─────────────────────────────────────────────────────
function renderForecast(fc){
  window._FC=fc;
  if(typeof fireLoad==="function")fireLoad(fc);        // official fire danger ratings (fire.js)
  if(typeof warnLoad==="function")warnLoad(fc);        // official warnings (warnings.js)
  render7Day(fc);
  document.getElementById("forecast-wrap").style.display="block";
  if(typeof recPlaceStrip==="function")recPlaceStrip();
  if(typeof washBtn==="function")washBtn();             // says when to bring washing in (washing.js)
  if(typeof fcMapUpdate==="function")fcMapUpdate();   // the map under the tiles (fcmap.js)
}

function toEpoch(s,tzOff){var p=parseLocalTimeStr(s);return Date.UTC(p.yr,p.mo,p.dy,p.hr,p.mn,0)-tzOff*60000;}

// The world check costs ~198 API calls, so its raw conditions are kept for 15 minutes
// (Open-Meteo's "current" values only update every 15 min anyway). Scores are recalculated
// from the kept conditions each time, so changed comfort settings still apply.
var WORLD_TTL_MS=15*60*1000;
var _worldRaw=null,_worldRawAt=0;
function openWorldCheck(){
  document.getElementById("world-ov").classList.add("open");
  if(_worldRaw&&Date.now()-_worldRawAt<WORLD_TTL_MS){scoreWorld(_worldRaw);return;}
  document.getElementById("world-body").innerHTML="<div class='world-loading'>Checking "+WORLD_CITIES.length+" cities\u2026</div>";
  fetchWorldScores();
}
function closeWorld(){document.getElementById("world-ov").classList.remove("open");}
// Rows pass their WORLD_CITIES index rather than the name, so names carrying an
// apostrophe (Nuku'alofa, N'Djamena) can't break the onclick attribute.
function worldLoad(i){
  var c=WORLD_CITIES[i];
  if(!c)return;
  closeWorld();
  fetchWeather(c.lat,c.lon,c.name);
  pageScrollTo(0,true);
}

function fetchWorldScores(){
  var lats=WORLD_CITIES.map(function(c){return c.lat;}).join(",");
  var lons=WORLD_CITIES.map(function(c){return c.lon;}).join(",");
  var url="https://api.open-meteo.com/v1/forecast?latitude="+lats+"&longitude="+lons
    +"&current=temperature_2m,dew_point_2m,wind_speed_10m,precipitation"
    +"&wind_speed_unit=kmh&timezone=auto&forecast_days=1";
  fetch(url).then(function(r){if(!r.ok)throw apiError(r.status);return r.json();}).then(function(data){
    // data is array when multiple locations
    var results=Array.isArray(data)?data:[data];
    var raw=[];
    for(var i=0;i<results.length;i++){
      var d=results[i];
      // "current" rain is the total over the last interval (usually 15 min) — scale to mm per hour
      var cu=d&&d.current,rr=cu&&cu.precipitation!=null?cu.precipitation*3600/(cu.interval||900):null;
      raw.push(cu?{temp:cu.temperature_2m,dp:cu.dew_point_2m,wind:cu.wind_speed_10m,rain:rr}:null);
    }
    if(!raw.some(function(x){return x;}))throw new Error("No data returned");
    _worldRaw=raw;_worldRawAt=Date.now();
    scoreWorld(raw);
  }).catch(function(e){
    document.getElementById("world-body").innerHTML="<div class='world-loading'>"+(e.friendly?"":"Failed to load: ")+e.message+"</div>";
  });
}
function scoreWorld(raw){
  var scored=[];
  for(var i=0;i<raw.length&&i<WORLD_CITIES.length;i++){
    var c=raw[i];
    if(!c)continue;
    scored.push({
      idx:i,
      name:WORLD_CITIES[i].name,
      cc:WORLD_CITIES[i].cc,
      score:calc(c.temp,c.dp,c.wind,c.rain).score,
      rain:c.rain,
      temp:c.temp,
      dp:c.dp,
      wind:c.wind
    });
  }
  renderWorldResults(scored);
}

function renderWorldResults(scored){
  window._worldScored=scored;
  renderWorldBody();
}
function shuffleWorld(){renderWorldBody();}
function renderWorldBody(){
  var scored=window._worldScored;
  if(!scored)return;
  var sorted=scored.slice().sort(function(a,b){return b.score-a.score;});
  var topScore=sorted[0].score;
  var bottomScore=sorted[sorted.length-1].score;
  var topPool=sorted.filter(function(c){return c.score===topScore;});
  var bottomPool=sorted.filter(function(c){return c.score===bottomScore;});
  // Shuffle helper
  function pick5(arr){
    var a=arr.slice();
    for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;}
    return a.slice(0,5);
  }
  var top=topPool.length>5?pick5(topPool):topPool.slice(0,5);
  var bottom=bottomPool.length>5?pick5(bottomPool):bottomPool.length>=5?bottomPool.slice(0,5):sorted.slice(-5).reverse();
  // Pinned cities
  var pinned=[];
  for(var pi=0;pi<PINNED_CITIES.length;pi++){
    for(var si=0;si<scored.length;si++){
      if(scored[si].name===PINNED_CITIES[pi]){pinned.push(scored[si]);break;}
    }
  }
  function row(c){
    var nc=scoreTx(c.score);
    return "<div class='world-row' onclick='worldLoad("+c.idx+")'>"
      +"<div class='world-score' style='color:"+nc+"'>"+c.score+"</div>"
      +"<div class='world-name'>"+c.name+"</div>"
      +"<div class='world-cc'>"+c.cc+" \u00B7 "+(c.rain!=null&&c.rain>=RAIN_MIN?"\uD83C\uDF27\uFE0F ":"")+toDisp(c.temp).toFixed(1)+unitSym()+"</div></div>";
  }
  var shuffleBtn="<button onclick='shuffleWorld()' style='background:none;border:1px solid var(--card-border);border-radius:20px;padding:2px 10px;font-size:10px;font-weight:800;color:var(--text-sec);cursor:pointer;margin-left:6px;vertical-align:middle'>shuffle</button>";
  var html="";
  html+="<div class='world-section'>\uD83C\uDFC6 Top 5 right now"+(topPool.length>5?shuffleBtn:"")+"</div>";
  for(var i=0;i<top.length;i++)html+=row(top[i]);
  html+="<div class='world-section'>\uD83C\uDF0D World</div>";
  for(var i=0;i<pinned.length;i++)html+=row(pinned[i]);
  html+="<div class='world-section'>\uD83C\uDF21\uFE0F Bottom 5 right now"+(bottomPool.length>5?shuffleBtn:"")+"</div>";
  for(var i=0;i<bottom.length;i++)html+=row(bottom[i]);
  var agoMin=Math.floor((Date.now()-_worldRawAt)/60000);
  if(_worldRawAt&&agoMin>=1)html+="<div style='font-size:10px;font-weight:600;color:var(--text-muted);text-align:center;margin-top:10px'>Conditions checked "+agoMin+" min ago</div>";
  document.getElementById("world-body").innerHTML=html;
}

// ── Forecast scroll ────────────────────────────────────────────────────────
function fc7Scroll(dir){
  var strip=document.getElementById("forecast-strip-7");
  if(!strip)return;
  strip.scrollBy({left:dir*220,behavior:"smooth"});
}

// Tile body: high/low temperature, comfort range with the best hour, rain and peak wind.
// Daily figures are located by date, never by a fixed offset.
// Score colours for text: darker on light backgrounds and brighter on dark ones (set in app.css), so yellow stays readable
function scoreTx(v){return"var(--sc"+bandForScore(v)+")";}
// The day's weather for its icon. The forecast's daily code is the worst of the whole 24 hours, so an overcast night put a
// cloud on a sunny day. On a dry day, go by what most of 8am to 6pm looks like instead.
function fcDayCode(fc,i){
  var D=fc.daily,c=D.weather_code[i],H=fc.hourly,n=0,grey=0,part=0;
  if(c==null)return null;if(c>3||!H||!H.weather_code)return c;
  for(var k=H.time.indexOf(D.time[i]+"T08:00"),j=0;k>=0&&j<11;j++){var h=H.weather_code[k+j];if(h==null)continue;n++;if(h>=3)grey++;else if(h===2)part++;}
  return!n?c:grey>n/2?3:grey+part>n/2?2:Math.min(c,1);
}
function fcTileBody(fc,dateStr,hi,hiCol,hiTime,lo,loCol){
  var d=fc.daily||{},i=d.time?d.time.indexOf(dateStr):-1;
  var g=function(a){return(i>=0&&a&&a[i]!=null)?a[i]:null;};
  var tx=g(d.temperature_2m_max),tn=g(d.low_after)!=null?g(d.low_after):g(d.temperature_2m_min),rn=g(d.precipitation_sum),sn=g(d.snowfall_sum),wx=g(d.wind_speed_10m_max);
  var t=function(c){return String(Math.round(toDisp(c))).replace("-","\u2212")+"\u00B0";};
  // Rain and snow each get a line on a mixed day, the bigger one first
  var rs=fcRainSnow(rn,sn),wet=[];
  if(rs.rain>=0.2)wet.push("\uD83C\uDF27\uFE0F "+(rs.rain<9.95?rs.rain.toFixed(1):Math.round(rs.rain))+"mm");
  if(rs.snow)wet[rs.mostlySnow?"unshift":"push"]("\u2744\uFE0F "+(rs.snow<9.95?rs.snow.toFixed(1):Math.round(rs.snow))+"cm");
  if(!wet.length)wet.push("No rain");
  return(tx!=null&&tn!=null?"<div class='fc-temps'><span class='fc-tmax'>"+t(tx)+"</span><span class='fc-tmin'>"+t(tn)+"</span></div>":"")
    +"<div class='fc-scores'><span style='color:"+hiCol+"'>\u2191"+hi+"</span><span style='color:"+loCol+"'>\u2193"+lo+"</span></div>"
    +"<div class='fc-hitime'>best "+hiTime+"</div>"
    +wet.map(function(x){return"<div class='fc-meta'>"+x+"</div>";}).join("")
    +(wx!=null?"<div class='fc-meta'>\uD83D\uDCA8 "+Math.round(wx)+" km/h</div>":"");
}
// "2 Jan", under the day's name on its tile
function fcDateLine(d){return"<div class='fc-date'>"+new Intl.DateTimeFormat("en-AU",{timeZone:"UTC",day:"numeric",month:"short"}).format(new Date(d+"T12:00:00Z"))+"</div>";}
function render7Day(fc){
  var times=fc.hourly.time,temps=fc.hourly.temperature_2m,dps=fc.hourly.dew_point_2m,winds=fc.hourly.wind_speed_10m,uvs=fc.hourly.uv_index||[],precips=fc.hourly.precipitation||[];
  var tz=fc.timezone,tzOff=getTZOffsetMin(tz);
  var days={};
  for(var i=0;i<times.length;i++){
    try{
      var p=parseLocalTimeStr(times[i]);
      var utcMs=Date.UTC(p.yr,p.mo,p.dy,p.hr,p.mn,0)-tzOff*60000;
      var dateStr=new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(utcMs));
      if(!days[dateStr])days[dateStr]=[];
      days[dateStr].push({idx:i,utcMs:utcMs,temp:temps[i],dp:dps[i],wind:winds[i],rain:precips[i]||0});
    }catch(e){}
  }
  var todayStr=new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  var todayDayIdx=fc.daily&&fc.daily.time?fc.daily.time.indexOf(todayStr):0;
  if(todayDayIdx<0)todayDayIdx=0;
  // Today tile — score from remaining future hours, all hours stored for popup
  var todayHtml="";
  if(days[todayStr]){
    var nowMs=Date.now();
    var todayAll=days[todayStr].filter(function(s){return s.temp!==null&&s.dp!==null&&s.wind!==null;});
    var todayFuture=todayAll.filter(function(s){return s.utcMs>nowMs;});
    var useSlots=todayFuture.length?todayFuture:todayAll;
    // With sleep comfort on, a tile's best and worst come from your waking hours
    var awake=useSlots.filter(function(s){return !inSleep(fcMin(fc.hourly.time[s.idx]));});
    if(awake.length)useSlots=awake;
    if(useSlots.length){
      var tmx=-1,tmn=999,tmxS=null,tmnS=null;
      for(var ti=0;ti<useSlots.length;ti++){var ts=useSlots[ti],tr=calc(ts.temp,ts.dp,ts.wind,ts.rain);if(tr.score>tmx){tmx=tr.score;tmxS=ts;}if(tr.score<tmn){tmn=tr.score;tmnS=ts;}}
      var tmxNc=scoreTx(tmx);
      var tmnNc=scoreTx(tmn);
      var tmxTime=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(tmxS.utcMs)).toLowerCase().replace(" ","");
      var tmnTime=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(tmnS.utcMs)).toLowerCase().replace(" ","");
      var tWxCode=(fc.daily&&fc.daily.weather_code)?fcDayCode(fc,todayDayIdx):null;
      if(tWxCode===undefined)tWxCode=null;
      var tWst=wxStyle(tWxCode);
      todayHtml="<div class='fc-slot-7' style='"+(tWst.bg?"background:"+tWst.bg+";":"")+"' onclick='show7DaySlot(0)'>"
        +"<div class='fc-day'>Today"+(tWst.emoji?" "+tWst.emoji:"")+"</div>"+fcDateLine(todayStr)
        +fcTileBody(fc,todayStr,tmx,tmxNc,tmxTime,tmn,tmnNc)
        +waveTileTags(fc,todayStr)+wbTileTag(useSlots,true)+wcTileTag(useSlots,true)+hypoTileTag(useSlots,fc.hourly.weather_code,true)+stormTileTag(fc,useSlots,true)+windTileTag(fc,useSlots,true)+"</div>"
        +"<div style='width:2px;background:var(--card-border);border-radius:2px;margin:4px 6px;align-self:stretch'></div>";
    }
  }
  var dateKeys=Object.keys(days).sort().filter(function(d){return d>todayStr;}).slice(0,7);
  var html=todayHtml;
  for(var di=0;di<dateKeys.length;di++){
    var key=dateKeys[di];
    var slots=days[key].filter(function(s){return s.temp!==null&&s.dp!==null&&s.wind!==null;});
    if(!slots.length)continue;
    var awakeD=slots.filter(function(s){return !inSleep(fcMin(fc.hourly.time[s.idx]));});
    var tileSlots=awakeD.length?awakeD:slots;
    var maxScore=-1,minScore=999,maxSlot=null,minSlot=null;
    for(var si=0;si<tileSlots.length;si++){var s=tileSlots[si],r=calc(s.temp,s.dp,s.wind,s.rain);if(r.score>maxScore){maxScore=r.score;maxSlot=s;}if(r.score<minScore){minScore=r.score;minSlot=s;}}
    var maxNc=scoreTx(maxScore);
    var minNc=scoreTx(minScore);
    var dayLabel=new Intl.DateTimeFormat("en-AU",{timeZone:tz,weekday:"short"}).format(new Date(slots[0].utcMs));
    var maxTime=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(maxSlot.utcMs)).toLowerCase().replace(" ","");
    var minTime=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(minSlot.utcMs)).toLowerCase().replace(" ","");
    var dWxCode=(fc.daily&&fc.daily.weather_code)?fcDayCode(fc,todayDayIdx+di+1):null;
    if(dWxCode===undefined)dWxCode=null;
    var dWst=wxStyle(dWxCode);
    html+="<div class='fc-slot-7' style='"+(dWst.bg?"background:"+dWst.bg+";":"")+"' onclick='show7DaySlot("+(di+1)+")'>"
      +"<div class='fc-day'>"+dayLabel+(dWst.emoji?" "+dWst.emoji:"")+"</div>"+fcDateLine(key)
      +fcTileBody(fc,key,maxScore,maxNc,maxTime,minScore,minNc)
      +waveTileTags(fc,key)+wbTileTag(slots,false)+wcTileTag(slots,false)+hypoTileTag(slots,fc.hourly.weather_code,false)+stormTileTag(fc,slots,false)+windTileTag(fc,slots,false)+"</div>";
  }
  if(typeof recKeep==="function")recKeep(fc);
  document.getElementById("forecast-row-7").innerHTML=html;
  window._7dayData=days;
  window._7dayKeys=[todayStr].concat(dateKeys);
  window._7dayTZ=tz;
  if(typeof recRender==="function")recRender(fc);       // the days before today (recent.js)
  if(window._LW){var lw=window._LW;renderChips(lw.temp,lw.effDP,lw.rh,lw.wind,fc);}
}

// "Tonight" in a day popup: sleep comfort over that night's sleep hours (starting on this
// day's evening), with the hardest hour to sleep through. Only with sleep comfort on.
function sleepTonightLine(fc,dateKey,di){
  if(!SLEEP_ON||!fc||!fc.hourly||!fc.hourly.time)return"";
  var H=fc.hourly,T=H.time,wraps=SLEEP_FROM>SLEEP_TO,next=null,p=dateKey.split("-");
  if(wraps)next=new Date(Date.UTC(+p[0],+p[1]-1,+p[2]+1)).toISOString().slice(0,10);
  var n=0,sum=0,worst=null,tHi=-99,tLo=99;
  for(var i=0;i<T.length;i++){
    var d=T[i].slice(0,10),m=fcMin(T[i]);
    var inNight=wraps?((d===dateKey&&m>=SLEEP_FROM)||(d===next&&m<SLEEP_TO)):(d===dateKey&&m>=SLEEP_FROM&&m<SLEEP_TO);
    if(!inNight)continue;
    var t=H.temperature_2m[i],dp=H.dew_point_2m[i],w=H.wind_speed_10m[i];
    if(t==null||dp==null||w==null)continue;
    var r=calc(t,dp,w,0,m);
    n++;sum+=r.score;if(t>tHi)tHi=t;if(t<tLo)tLo=t;
    if(!worst||r.score<worst.s)worst={s:r.score,i:i,m:m};
  }
  if(n<2)return"";
  var avg=Math.round(sum/n),col=SBANDS[bandForScore(avg)].col.replace("0.92","1");
  var deg=function(c){return Math.round(toDisp(c))+"\u00B0";};
  var wl=sleepFmt(worst.m).replace(" ","");
  return"<div onclick='show7DayHourSlot("+worst.i+","+di+",\""+wl+"\")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
    +col.replace("1)","0.12)")+";border:1px solid "+col.replace("1)","0.4)")+"'>"
    +"<div style='font-size:13.5px;font-weight:800;color:"+scoreTx(avg)+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
    +"<span>\uD83C\uDF19 Tonight: sleep comfort "+avg+" \u2014 "+scoreInfo(avg).label+"</span><span style='white-space:nowrap'>\u203A</span></div>"
    +"<div style='font-size:11.5px;font-weight:700;color:var(--text-muted);margin-top:2px'>"+sleepFmt(SLEEP_FROM)+" \u2013 "+sleepFmt(SLEEP_TO)+" \u00B7 "+deg(tHi)+" falling to "+deg(tLo)
    +(worst.s<avg-5?" \u00B7 hardest at "+sleepFmt(worst.m)+" ("+worst.s+")":"")+"</div></div>";
}
// Reopens the hour popup a hazard or UV popup was opened from
function hourBack(){var h=window._hourBack;if(h)show7DayHourSlot(h.idx,h.di,h.t);}
function show7DayHourSlot(idx,di,timeStr){
  if(!window._FC)return;
  window._hourBack={idx:idx,di:di,t:timeStr};
  var fc=window._FC,tz=fc.timezone;
  var t=fc.hourly.temperature_2m[idx],dp=fc.hourly.dew_point_2m[idx],w=fc.hourly.wind_speed_10m[idx];
    var precips=fc.hourly.precipitation||[];
  var rain2h=(precips[idx]||0)+(precips[idx+1]||0);
  var uvVal=(fc.hourly.uv_index||[])[idx]||0;
    var uvSun=uvVal>=3?(uvVal<6?"UV "+Math.round(uvVal)+" \u2014 Sun protection recommended \uD83D\uDD76\uFE0F":uvVal<8?"UV "+Math.round(uvVal)+" \u2014 Sunscreen + hat recommended \uD83E\uDDF4":uvVal<11?"UV "+Math.round(uvVal)+" \u2014 Sunscreen, hat & shade essential \uD83E\uDDF4":"UV "+Math.round(uvVal)+" \u2014 Avoid direct sun \u2620\uFE0F"):null;
  var r=calc(t,dp,w,precips[idx],fcMin(fc.hourly.time[idx])),si=scoreInfo(r.score),s=r.sleep?gsSleep():gs();
  var wxCode=(fc.hourly.weather_code||[])[idx];
  if(wxCode===undefined)wxCode=null;
  var nc=scoreTx(r.score);
  var anns=getAnnotations(t,dp,w,r.score,s,r.iP,r.wP,wxCode);
  var gustExtra=withGust(anns,(fc.hourly.wind_gusts_10m||[])[idx],!!windHourPill(fc,idx));
  var annHtml="";
  for(var i=0;i<anns.length;i++){annHtml+="<span class='ann "+anns[i].c+"'"+(AIR_PILL.test(anns[i].c)?" role='button' tabindex='0' style='cursor:pointer' onclick='showAirPop("+t+","+dp+","+w+",\"h\","+idx+")'":"")+">"+anns[i].t.replace(" \u2139\uFE0F","")+"</span> ";}
  annHtml+=wetBulbPill(t,dp,"h");
  annHtml+=gustExtra;
  annHtml+=coldPill(t,w,"h");
  annHtml+=hypoPill(t,w,wxCode,precips[idx],"h");
  annHtml+=stormHourPill(fc,idx);
  annHtml+=windHourPill(fc,idx);
  var rs3=fcRainSnow(rain2h,fcSnowCm(fc.hourly,idx)+(idx+1<fc.hourly.time.length?fcSnowCm(fc.hourly,idx+1):0)),wet3=[];
  if(rs3.rain>=0.05)wet3.push(rs3.rain.toFixed(1)+"mm");
  if(rs3.snow)wet3.push("\u2744\uFE0F "+rs3.snow.toFixed(1)+"cm");
  var rainStr=wet3.join(" + ")||"—";
  var body="<div class='washing-reason'>"
    +"<div style='font-size:15px;font-weight:800;color:"+nc+";margin-bottom:6px'>"+r.score+" \u2014 "+si.label+(r.sleep?" <span style='font-size:12px;color:var(--text-muted)'>\uD83C\uDF19 sleep comfort</span>":"")+"</div>"
    +"<div style='margin-bottom:8px'>\uD83C\uDF21\uFE0F "+toDisp(t).toFixed(1)+unitSym()+" &nbsp;\u00B7&nbsp; \uD83D\uDCA7 DP "+toDisp(dp).toFixed(1)+unitSym()+" &nbsp;\u00B7&nbsp; \uD83D\uDCA8 "+Math.round(w)+" km/h &nbsp;\u00B7&nbsp; "+(rs3.snow&&rs3.rain<0.05?"":"\uD83C\uDF27\uFE0F ")+rainStr+"</div>"
    +(annHtml?"<div style='margin-bottom:10px'>"+annHtml+"</div>":"")
    +wearHourBox(idx)
    +(uvSun?"<div onclick='showUVPop(\""+fc.hourly.time[idx].slice(0,10)+"\","+uvVal+",\"h\")' style='cursor:pointer;font-size:12px;font-weight:700;color:var(--text-muted);margin-top:8px;padding-top:8px;border-top:1px solid var(--divider)'>\u2600\uFE0F "+uvSun+" \u203A</div>":"")
    +"<div style='margin-top:12px;padding-top:10px;border-top:1px solid var(--divider);text-align:center;font-size:12px;font-weight:700;color:var(--text-muted);cursor:pointer' onclick='show7DaySlot("+di+")'>← Back</div>"
    +"</div>";
  document.getElementById("pop-ttl").textContent=timeStr||"";
  document.getElementById("pop-body").innerHTML=body;
  document.getElementById("pop-ov").classList.add("open");
}
// ── Personalised day narrative ─────────────────────────────────────────────
var NARR_WORDS=[{min:95,w:"glorious"},{min:91,w:"beautiful"},{min:81,w:"comfortable"},{min:76,w:"pleasant"},{min:66,w:"reasonable"},{min:56,w:"middling"},{min:46,w:"uncomfortable"},{min:36,w:"unpleasant"},{min:-1,w:"brutal"}];
function narrCap(t){return t.charAt(0).toUpperCase()+t.slice(1);}
function narrArticle(w){return /^[aeiou]/i.test(w)?"an":"a";}
function narrLabelList(a){return a.length>1?a.slice(0,-1).join(", ")+" and "+a[a.length-1]:a[0];}
// Everything below goes by what the hours actually hold (how much rain and snow, for how long, how the temperature,
// humidity and wind change), not just the forecast's label for the weather.
// Only a fresh breeze (29 km/h) or more is worth a mention, or strong gusts in a lighter wind; the rest is left to the pills.
function narrWindWord(mx,gust){
  if(mx!=null&&mx>=29)return windPhrase(mx);
  return gust!=null&&gust>=50?"strong gusts":"";
}
// How the sky looks when it's dry. r: how grey or wet, for choosing "clearing", "easing" or "turning"
function narrSky(code){
  if(code===3)return{r:3,adj:"overcast",nadj:"overcast"};
  if(code===1)return{r:1,adj:"mostly sunny",nadj:"mostly clear"};
  if(code===0)return{r:0,adj:"sunny",nadj:"clear"};
  return{r:2,adj:"partly cloudy",nadj:"partly cloudy"};
}
// One part of the day in a word or two. q: {n hours, rain mm, snow cm, wet hours, peak mm/h, storm, fog, ice, shower
// and drizzle hours, sky code, wind}. notes: smaller things worth a "with …"
function narrWeather(q){
  var melt=q.snow/0.7,tot=q.rain+melt,share=tot>0?melt/tot:0,w=null,notes=[],W=function(r,a){return{r:r,adj:a,nadj:a,p:true};};
  if(q.storm>=2||q.storm&&tot>=1)w=W(9,"stormy");
  else if(q.storm)notes.push("a possible storm");
  if(!w&&tot>=0.2){
    if(q.ice>=2||q.ice&&q.ice>=q.wet/2)w=W(8,"icy");
    else if(share>=0.75)w=q.snow>=0.5&&q.wind>=50?W(8.5,"blizzardy"):q.snow>=5?W(8,"very snowy"):q.snow>=0.5?W(7,"snowy"):W(5.5,"lightly snowy");
    else if(share>=0.25)w=W(7,"sleety");
    else if(tot>=20)w=W(8,"soaking wet");
    else if(tot>=12||tot>=6&&q.peak>=3||q.peak>=6)w=W(7,"very wet");
    else if(tot<0.5&&q.wet<=1){notes.push("the odd spot of rain");}
    else if(tot<1.5&&q.peak<0.7&&q.shower<q.wet/2)w=W(4.5,"drizzly");
    else if(q.shower>=q.wet/2||q.wet<=q.n/2)w=W(5.5,"showery");
    else w=W(6,"rainy");
  }
  if(w&&share<0.25&&q.snow>=0.05)notes.push("a little snow");
  if(!w)w=q.fog>=q.n/2?{r:4,adj:"foggy",nadj:"foggy"}:narrSky(q.sky);
  if(w.adj!=="foggy"&&q.fog>=1&&q.fogEarly)notes.push("early fog");
  return{r:w.r,adj:w.adj,nadj:w.nadj,p:!!w.p,notes:notes};
}
function narrHours(slots,tz,fc,onlyFuture){
  var H=fc.hourly,now=Date.now(),f=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"2-digit",hour12:false}),out=[];
  slots.forEach(function(sl){
    if(sl.temp===null||sl.dp===null||sl.wind===null||onlyFuture&&sl.utcMs<now-1800000)return;
    var h=parseInt(f.format(new Date(sl.utcMs)),10)%24,mm=(H.precipitation||[])[sl.idx]||0,rs=fcRainSnow(mm,fcSnowCm(H,sl.idx));
    out.push({h:h,t:sl.temp,d:sl.dp,w:sl.wind,g:(H.wind_gusts_10m||[])[sl.idx],mm:mm,rain:rs.rain,snow:fcSnowCm(H,sl.idx),c:(H.weather_code||[])[sl.idx],score:calc(sl.temp,sl.dp,sl.wind,sl.rain).score});
  });
  return out;
}
function narrPeriods(hrs){
  var out=[];
  [{lo:6,hi:11,label:"morning"},{lo:12,hi:17,label:"afternoon"},{lo:18,hi:22,label:"evening",night:true}].forEach(function(d){
    var a=hrs.filter(function(x){return x.h>=d.lo&&x.h<=d.hi;}),n=a.length;if(n<2)return;
    var sum=function(k){return a.reduce(function(s,x){return s+x[k];},0);},cnt=function(f){return a.filter(f).length;},mx=function(k){return a.reduce(function(m,x){return x[k]!=null&&x[k]>m?x[k]:m;},-99);};
    var sky={},best=null;a.forEach(function(x){if(x.c!=null&&x.c<=3){sky[x.c]=(sky[x.c]||0)+1;if(best===null||sky[x.c]>sky[best])best=x.c;}});
    var snow=sum("snow"),mm=sum("mm"),fog=a.filter(function(x){return x.c>=45&&x.c<=48;});
    var q={n:n,rain:Math.max(0,mm-snow/0.7),snow:snow,wet:cnt(function(x){return x.mm>=0.1;}),peak:mx("mm"),storm:cnt(function(x){return x.c>=95;}),
      fog:fog.length,fogEarly:fog.length&&fog[0].h<=8,ice:cnt(function(x){return x.mm>=0.1&&(x.c===56||x.c===57||x.c===66||x.c===67);}),
      shower:cnt(function(x){return x.c>=80&&x.c<=86;}),sky:best===null?(mm>0?3:2):best,wind:mx("w")};
    var wx=narrWeather(q),wind=narrWindWord(mx("w"),mx("g"));if(wind)wx.notes.push(wind);
    out.push({label:d.label,night:!!d.night,t:sum("t")/n,tx:mx("t"),dp:sum("d")/n,score:Math.round(sum("score")/n),mm:mm,cls:wx,n:n});
  });
  return out;
}
var NARR_TEMPS=["bitterly cold","freezing","cold","chilly","cool","mild","warm","hot","sweltering"];
function narrTemp(t,s){return t>=s.thi+16?8:t>=s.thi+10?7:t>=s.thi+2?6:t>=s.tlo?5:t>=s.tlo-5?4:t>=Math.max(1,s.tlo-12)?3:t>=0?2:t>=-8?1:0;}
function narrHumid(t,d,s){
  var gap=t-d;
  if(d>=24)return"oppressive";if(d>=20)return"muggy";
  if(d>=s.dp+3)return t<s.tlo&&gap<4?"damp":"humid";
  if(t<s.tlo&&gap<3)return"damp";
  return t<=1?"":d<=0?"very dry":d<=5?"dry":"";
}
function narrHr(h){h=(h+24)%24;return h===0?"midnight":h===12?"midday":(h%12)+(h<12?"am":"pm");}
// Temperature and humidity, and how they change through the day
function narrFeel(ps,hrs,s){
  var pk=ps[0],n=0,mt=0,md=0;ps.forEach(function(p){if(p.t>pk.t)pk=p;mt+=p.t*p.n;md+=p.dp*p.n;n+=p.n;});mt/=n;md/=n;
  var first=ps[0],last=ps[ps.length-1],K=function(p){return narrTemp(p.t,s);},W=function(k){return NARR_TEMPS[k];},hum=narrHumid(mt,md,s),txt;
  // A cool change: at least 7 degrees in three hours, most of it at once. An ordinary evening cools steadily.
  var chg=null;hrs.forEach(function(x,i){var y=hrs[i+3];if(!y||y.h-x.h!==3||x.h<9||x.h>17)return;var dr=x.t-y.t;if(dr>=7&&(!chg||dr>chg.d)){
    var at=i,st=0;for(var j=i;j<i+3;j++)if(hrs[j].t-hrs[j+1].t>st){st=hrs[j].t-hrs[j+1].t;at=j+1;}if(st>=3.5)chg={d:dr,h:hrs[at].h,t:x.t};}});
  if(ps.length>1&&K(pk)-K(first)>=2)txt=W(K(first))+(first.label==="morning"?" at first, ":" in the "+first.label+", ")+W(K(pk))+" by the "+pk.label;
  else if(ps.length>1&&!chg&&K(pk)-K(last)>=2)txt=W(K(pk))+", turning "+W(K(last))+" by the "+last.label;
  else txt=W(narrTemp(pk.t>=s.thi?pk.t:mt,s));
  // Humidity that arrives or leaves says more than the day's average
  var sticky=function(p){return/oppressive|muggy|humid/.test(narrHumid(p.t,p.dp,s));},hf=narrHumid(first.t,first.dp,s),hl=narrHumid(last.t,last.dp,s);
  var tail=ps.length>1&&sticky(first)&&!sticky(last)&&first.dp-last.dp>=4?hf+" early, then drier":ps.length>1&&!sticky(first)&&sticky(last)&&last.dp-first.dp>=4?"turning "+hl+" by the "+last.label:"";
  if(tail)txt+=/,/.test(txt)?". "+narrCap(tail):", "+tail;
  else if(hum)txt+=/,/.test(txt)?", and "+hum:" and "+hum;
  txt=narrCap(txt)+".";
  if(chg){var by=Math.round(useFahrenheit?chg.d*1.8:chg.d)+"° in three hours.";txt+=chg.t>=s.tlo?" A cool change around "+narrHr(chg.h)+" drops it "+by:" Turning sharply colder around "+narrHr(chg.h)+", down "+by;}
  return txt;
}
// When it's wet, if that's only part of the day, and when it's heaviest
function narrTiming(hrs){
  var a=hrs.filter(function(x){return x.h>=6&&x.h<=22;}),wet=[],mm=0,melt=0,pk=null;
  a.forEach(function(x,i){if(x.mm>=0.2){wet.push(i);}mm+=x.mm;melt+=x.snow/0.7;if(!pk||x.mm>pk.mm)pk=x;});
  if(mm<1||!wet.length||a.length<4)return"";
  var f=wet[0],l=wet[wet.length-1],span=l-f+1,share=melt/mm,gappy=wet.length/span<0.7||share<0.25&&wet.filter(function(i){return a[i].c>=80&&a[i].c<=82;}).length>wet.length/2;
  var what=share>=0.75?(gappy?"Snow at times":"Snow"):share>=0.25?"Rain and snow":gappy?"Showers":"Rain",from=f>0,to=l<a.length-1,txt="";
  if(span<=1)txt=(share>=0.25?what:a[f].c>=95?"Rain":"A shower")+" around "+narrHr(a[f].h);
  else if(from&&to)txt=what+" from about "+narrHr(a[f].h)+" to "+narrHr(a[l].h+1);
  else if(from)txt=what+" from about "+narrHr(a[f].h);
  else if(to)txt=what+" until about "+narrHr(a[l].h+1);
  if(span>=4&&pk.mm>=2&&pk.mm>=1.6*mm/wet.length)txt=(txt?txt+", heaviest":share>=0.75?"Heaviest snow":"Heaviest")+" around "+narrHr(pk.h);
  return txt?" "+txt+".":"";
}
function dayNarrative(slots,tz,fc,isToday){
  var hrs=narrHours(slots,tz,fc,!!isToday),ps=narrPeriods(hrs);
  if(!ps.length)return null;
  var s=gs(),i,tot=0,tn=0,mn=999,mx=-1,bestP=ps[0],wetTot=0;
  // 1 — comfort verdict
  ps.forEach(function(p){tot+=p.score*p.n;tn+=p.n;wetTot+=p.mm;if(p.score<mn)mn=p.score;if(p.score>mx){mx=p.score;bestP=p;}});
  var mean=Math.round(tot/Math.max(1,tn)),wi=0;while(wi<NARR_WORDS.length-1&&mean<NARR_WORDS[wi].min)wi++;
  if(wetTot>=8)wi=Math.max(wi,5);else if(wetTot>=2)wi=Math.max(wi,2);
  var word=NARR_WORDS[wi].w,spanN=ps.length>=3?"day":ps.map(function(p){return p.label;}).join(" and ");
  var s1=narrCap(narrArticle(word)+" "+word+" "+spanN)+".";
  if(ps.length>1&&(mx-mn)>=20)s1+=" Best in the "+bestP.label+".";
  // 2 — temperature and humidity
  var s2=narrFeel(ps,hrs,s);
  // 3 — how the weather moves through the day, with wind and smaller things folded in
  var runs=[];
  ps.forEach(function(p,k){
    var last=runs[runs.length-1];
    if(last&&last.cls.adj===p.cls.adj){last.labels.push(p.label);last.idx.push(k);if(!p.night)last.allNight=false;}
    else runs.push({cls:p.cls,labels:[p.label],idx:[k],allNight:p.night,notes:[]});
  });
  var groups=[],map={};
  ps.forEach(function(p,k){p.cls.notes.forEach(function(w){if(!map[w]){map[w]={word:w,labels:[],idx:[]};groups.push(map[w]);}map[w].labels.push(p.label);map[w].idx.push(k);});});
  // One that covers exactly the same part of the day as the weather joins it; anything else gets its own clause at the end
  var clauses=[];
  groups.forEach(function(g){
    var hit=runs.filter(function(r){return r.idx.join()===g.idx.join();})[0];
    if(hit)hit.notes.push(g.word);
    else clauses.push(g.word+(g.idx.length>1&&g.idx[g.idx.length-1]-g.idx[0]===g.idx.length-1?" through the ":" in the ")+narrLabelList(g.labels));
  });
  var A=function(r){return r.allNight?r.cls.nadj:r.cls.adj;},N=function(r){return r.notes.length?" with "+narrLabelList(r.notes):"";},L=function(r){return narrLabelList(r.labels);},s3;
  var head=function(r){return narrCap(narrArticle(A(r))+" "+A(r)+" "+L(r))+N(r);};
  if(runs.length===1)s3=ps.length>=3?narrCap(A(runs[0]))+N(runs[0])+" all day.":narrCap(A(runs[0]))+" through the "+L(runs[0])+N(runs[0])+".";
  else if(runs.length===2){
    var a=runs[0],b=runs[1],c=N(a)?",":"";
    s3=head(a)+c+(b.cls.r<a.cls.r&&b.cls.r<7&&!/clear$/.test(A(b))?(b.cls.p?" easing to ":" clearing to ")+narrArticle(A(b))+" "+A(b)+" "+L(b):" turning "+A(b)+" in the "+L(b))+N(b)+".";
  }else s3=head(runs[0])+", "+A(runs[1])+" by the "+L(runs[1])+N(runs[1])+", then "+A(runs[2])+(runs[2].cls.adj===runs[0].cls.adj?" again":"")+" for the "+L(runs[2])+N(runs[2])+".";
  if(clauses.length){
    var wj=clauses.join(" and ");
    if(clauses.length>1&&clauses.some(function(x){return x.indexOf(" and ")>-1;}))wj=clauses.slice(0,-1).join(", ")+", and "+clauses[clauses.length-1];
    s3=s3.replace(/\.$/,"")+", with "+wj+".";
  }
  // 4 — when it's wet
  s3+=narrTiming(hrs);
  return{s1:s1,s2:s2,s3:s3,mean:mean,wordScore:Math.min(mean,NARR_WORDS[wi].min)};
}
function show7DaySlot(di){
  if(!window._7dayData||!window._7dayKeys)return;
  var dateKey=window._7dayKeys[di];
  if(!dateKey||!window._7dayData[dateKey])return;
  var slots=window._7dayData[dateKey];
  var tz=window._7dayTZ;
  var fc=window._FC;
  var dayLabel=new Intl.DateTimeFormat("en-AU",{timeZone:tz,weekday:"long",month:"short",day:"numeric"}).format(new Date(slots[0].utcMs));
    var hourlyPrecip=fc&&fc.hourly&&fc.hourly.precipitation?fc.hourly.precipitation:[];
  var hcodes=fc&&fc.hourly&&fc.hourly.weather_code?fc.hourly.weather_code:[];
  // Daily summary from API
  var dailySummary="";
  if(fc&&fc.daily){
    var dIdx=window._7dayKeys.indexOf(dateKey);
    var dCodes=fc.daily.weather_code||[];
    var dRain=fc.daily.precipitation_sum||[];
    var dRainHrs=fc.daily.precipitation_hours||[];
    var dSnow=fc.daily.snowfall_sum||[];
    var dWindMax=fc.daily.wind_speed_10m_max||[];
    var dTmax=fc.daily.temperature_2m_max||[];
    var dTmin=fc.daily.low_after||fc.daily.temperature_2m_min||[],dTpart=fc.daily.low_after_part||[];
    var tz7=fc.timezone;
    var todayStr7=new Intl.DateTimeFormat("en-CA",{timeZone:tz7,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    var todayDayIdx7=fc.daily.time?fc.daily.time.indexOf(todayStr7):0;
    if(todayDayIdx7<0)todayDayIdx7=0;
        var dOff=todayDayIdx7+dIdx;
    var wxDay=dCodes[dOff]!==undefined?fcDayCode(fc,dOff):null;
    var wxInfo=wxDay!==null?wxStyle(wxDay):null;
    var rainSum=dRain[dOff]!=null?dRain[dOff]:null;
    var rainHrs=dRainHrs[dOff]!=null?Math.round(dRainHrs[dOff]):null;
    var snowSum=dSnow[dOff]!=null?dSnow[dOff]:null;
    var windMax=dWindMax[dOff]!=null?Math.round(dWindMax[dOff]):null;
    var tMax=dTmax[dOff]!=null?toDisp(dTmax[dOff]).toFixed(1):null;
    var tMin=dTmin[dOff]!=null?toDisp(dTmin[dOff]).toFixed(1):null;
        var narr=dayNarrative(slots,tz,fc,di===0);
    var condLine;
    if(narr){
      var nCol=scoreTx(narr.wordScore);
      condLine="<div style='font-size:13px;color:var(--text);font-weight:700;line-height:1.45;margin-bottom:4px'>"
        +(wxInfo&&wxInfo.emoji?wxInfo.emoji+" ":"")
        +"<span style='font-weight:800;color:"+nCol+"'>"+narr.s1+"</span> "
                                +narr.s2+" "+narr.s3+"</div>";
    }else{
      var cl0=(wxInfo?wxInfo.emoji+" ":"")+(wxDay!==null?(wxFromCode(wxDay)||{t:""}).t:"");
      condLine=cl0?"<div style='font-size:13px;color:var(--text)'>"+cl0+"</div>":"";
    }
    var rainLine;
    var rs=fcRainSnow(rainSum,snowSum);
    if(rs.snow){
      var snTxt=rs.snow.toFixed(1)+"cm snow",rnTxt=rs.rain.toFixed(1)+"mm rain";
      rainLine=(!rs.rain?"❄️ "+snTxt:rs.mostlySnow?"❄️ "+snTxt+" + "+rnTxt:"🌧️ "+rnTxt+" + "+snTxt)+(rainHrs?" over "+rainHrs+"h":"");
    }else if(rainSum!=null&&rainSum>0){
      rainLine="🌧️ "+rainSum.toFixed(1)+"mm over "+rainHrs+"h";
    }else{
      rainLine="No rain expected";
    }
    // High, then the low the night after it
    var rangeLine=(tMax!==null&&tMin!==null)?("High "+tMax+unitSym()+", low that night "+tMin+unitSym()+(dTpart[dOff]?" (so far)":"")):"";
    var dayGust=null,gArr=fc.hourly&&fc.hourly.wind_gusts_10m?fc.hourly.wind_gusts_10m:[];
    for(var gi=0;gi<slots.length;gi++){var gv=gArr[slots[gi].idx];if(gv!=null&&(dayGust===null||gv>dayGust))dayGust=gv;}
    var windLine=windMax!==null?("Peak wind "+windMax+" km/h ("+beaufort(windMax).n+")"+(dayGust!==null&&dayGust>GUST_SHOW?", gusts to "+Math.round(dayGust)+" km/h":"")):"";
    var fireLine=fireDayLine(fc,dateKey,di);
    var uvHrs2=fc.hourly&&fc.hourly.uv_index?fc.hourly.uv_index:[];
    var dayMaxUV=0;
    for(var ui=0;ui<slots.length;ui++){
      var usl=slots[ui];
      var ulh=parseInt(new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"2-digit",hour12:false}).format(new Date(usl.utcMs)));
      if(ulh>=9&&ulh<=17){var uvv=uvHrs2[usl.idx]||0;if(uvv>dayMaxUV)dayMaxUV=uvv;}
    }
    // Heatwave line — sits at the top of the summary card, not above it
    var hwLine="";
    if(!window._HWDAYS&&fc&&typeof findClimEntry==="function"){
      var heE=findClimEntry(fc.latitude,fc.longitude,fc.elevation,CLIM_HAZARD_KM,true),heC=heE?hwClimatology(heE):null;
      if(heC)window._HWDAYS=heatwaveDays(fc,heC);
    }
    var hwDay=window._HWDAYS?hwForDate(window._HWDAYS,dateKey):null;
    if(hwDay){
      hwLine="<div onclick='showHeatwavePop(\""+dateKey+"\","+di+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +hwDay.col.replace("1)","0.14)")+";border:1px solid "+hwDay.col.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+hwDay.col+";display:flex;justify-content:space-between;align-items:center'>"
        +"<span>\uD83C\uDF21\uFE0F "+hwDay.label+"</span><span>"+hwDay.scale+"/10 \u203A</span></div></div>";
    }
    // Heat-stress line — the day's peak wet bulb, if dangerous (Today: remaining hours only)
    var wbLine="";
    var wbPk=dayPeakWetBulb(slots,di===0);
    if(wbPk&&wbPk.w>=WB_DANGER){
      var wbExt=wbPk.w>=WB_EXTREME,wbCol=wbExt?"rgba(220,30,80,1)":"rgba(230,105,0,1)";
      var wbHr=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(wbPk.slot.utcMs)).toLowerCase().replace(" ","");
      wbLine="<div onclick='showWetBulbPop("+wbPk.slot.temp+","+wbPk.slot.dp+","+di+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +wbCol.replace("1)","0.14)")+";border:1px solid "+wbCol.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+wbCol+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
        +"<span>"+(wbExt?"\uD83D\uDEA8 Extremely dangerous heat":"\uD83E\uDD75 Dangerously hot")+" around "+wbHr+"</span>"
        +"<span style='white-space:nowrap'>"+toDisp(wbPk.w).toFixed(1)+unitSym()+" WB \u203A</span></div></div>";
    }
    // Dangerous-cold line — the day's lowest wind chill, if dangerous (Today: remaining hours only)
    var wcLine="";
    var wcPk=dayMinWindChill(slots,di===0);
    if(wcPk&&wcPk.wc<=WC_DANGER){
      var wcExt=wcPk.wc<=WC_EXTREME,wcCol=wcExt?"rgba(110,80,230,1)":"rgba(20,130,210,1)";
      var wcHr=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(wcPk.slot.utcMs)).toLowerCase().replace(" ","");
      wcLine="<div onclick='showColdPop("+wcPk.slot.temp+","+(wcPk.slot.wind||0)+","+di+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +wcCol.replace("1)","0.14)")+";border:1px solid "+wcCol.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+wcCol+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
        +"<span>"+(wcExt?"\uD83D\uDEA8 Extremely dangerous cold":"\uD83E\uDD76 Dangerously cold")+" around "+wcHr+"</span>"
        +"<span style='white-space:nowrap'>"+String(Math.round(toDisp(wcPk.wc))).replace("-","\u2212")+unitSym()+" WC \u203A</span></div></div>";
    }
    // Hypothermia line — at least HYPO_HOURS cold, wet, windy hours (Today: remaining hours only)
    var hypoLine="";
    var hy=dayHypo(slots,hcodes,di===0);
    if(hy){
      var hyCol="rgba(40,120,150,1)";
      var hyHr=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(hy.first.utcMs)).toLowerCase().replace(" ","");
      hypoLine="<div onclick='showHypoPop("+hy.worst.temp+","+hy.worst.wind+","+di+","+hy.n+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +hyCol.replace("1)","0.14)")+";border:1px solid "+hyCol.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+hyCol+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
        +"<span>\uD83C\uDF27\uFE0F Hypothermia risk from "+hyHr+"</span>"
        +"<span style='white-space:nowrap'>"+hy.n+" hr"+(hy.n>1?"s":"")+" \u203A</span></div></div>";
    }
    // Storm line — the day's worst storm rating (Today: remaining hours only)
    var stormLine="";
    var stIdx=[];for(var si2=0;si2<slots.length;si2++){if(di===0&&slots[si2].utcMs<Date.now()-3600000)continue;stIdx.push(slots[si2].idx);}
    var St=fc?stormOver(fc,stIdx):{lvl:0};
    if(St.lvl){
      var stCol=STORM_COL[St.lvl];
      stormLine="<div onclick='showStormPop("+stIdx[0]+","+stIdx[stIdx.length-1]+","+di+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +stCol.replace("1)","0.14)")+";border:1px solid "+stCol.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+stCol+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
        +"<span>\u26C8\uFE0F "+STORM_LBL[St.lvl]+" from "+fcHourLabel(fc,St.first)+"</span>"
        +"<span style='white-space:nowrap'>\u203A</span></div></div>";
    }
    // Damaging-wind line (cyclone winds when a cyclone's wind zone covers the place)
    var windLineHz="";
    var Wd=fc?windOver(fc,stIdx):{lvl:0};
    if(Wd.lvl){
      var tcW=tcActive(),wCol=tcW?"rgba(200,30,50,1)":WIND_COL[Wd.lvl];
      windLineHz="<div onclick='"+(tcW?"showTCPop("+di+")":"showWindPop("+stIdx[0]+","+stIdx[stIdx.length-1]+","+di+")")+"' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +wCol.replace("1)","0.14)")+";border:1px solid "+wCol.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+wCol+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
        +"<span>"+(tcW?"\uD83C\uDF00 Cyclone winds":"\uD83D\uDCA8 "+windName(Wd.lvl))+" from "+fcHourLabel(fc,Wd.first)+"</span>"
        +"<span style='white-space:nowrap'>"+Math.round(Wd.gust)+" km/h \u203A</span></div></div>";
    }
    // Coldwave line — mirrors the heatwave line
    var cwLine="";
    if(!window._CWDAYS&&fc&&typeof findClimEntry==="function"){
      var ceE=findClimEntry(fc.latitude,fc.longitude,fc.elevation,CLIM_HAZARD_KM,true),ceC=ceE?cwClimatology(ceE):null;
      if(ceC)window._CWDAYS=coldwaveDays(fc,ceC);
    }
    var cwDay=window._CWDAYS?hwForDate(window._CWDAYS,dateKey):null;
    if(cwDay){
      cwLine="<div onclick='showColdwavePop(\""+dateKey+"\","+di+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +cwDay.col.replace("1)","0.14)")+";border:1px solid "+cwDay.col.replace("1)","0.45)")+"'>"
        +"<div style='font-size:14px;font-weight:800;color:"+cwDay.col+";display:flex;justify-content:space-between;align-items:center'>"
        +"<span>"+(cwDay.cooler?"\uD83C\uDF43 ":"\u2744\uFE0F ")+cwDay.label+"</span><span>"+cwDay.scale+"/10 \u203A</span></div></div>";
    }
    // Warmer/cooler than usual — only on days with no heatwave or coldwave
    var anLine="",anD=(!hwDay&&!cwDay)?anomFor(fc,dateKey):null;
    if(anD){
      var anCol=anD.warm?"rgba(215,110,30,1)":"rgba(30,135,165,1)";
      var anHi=Math.abs(anD.zH)>=Math.abs(anD.zL),anDv=Math.round((anHi?anD.hi-anD.n.hi:anD.lo-anD.n.lo)*(useFahrenheit?1.8:1));
      anLine="<div onclick='showAnomPop(\""+dateKey+"\","+di+")' style='cursor:pointer;margin:-2px -4px 6px;padding:7px 9px;border-radius:8px;background:"
        +anCol.replace("1)","0.1)")+";border:1px solid "+anCol.replace("1)","0.35)")+"'>"
        +"<div style='font-size:13.5px;font-weight:800;color:"+anCol+";display:flex;justify-content:space-between;align-items:center;gap:8px;line-height:1.3'>"
        +"<span>"+(anD.warm?"\u2197\uFE0F ":"\u2198\uFE0F ")+anD.label+"</span>"
        +"<span style='white-space:nowrap'>"+(anDv>0?"+":"\u2212")+Math.abs(anDv)+"\u00B0 "+(anHi?"high":"low")+" \u203A</span></div></div>";
    }
    var uvDayLine=dayMaxUV>=3?(dayMaxUV<6?"UV "+Math.round(dayMaxUV)+" \u2014 Sun protection recommended \uD83D\uDD76\uFE0F":dayMaxUV<8?"UV "+Math.round(dayMaxUV)+" \u2014 Sunscreen + hat recommended \uD83E\uDDF4":dayMaxUV<11?"UV "+Math.round(dayMaxUV)+" \u2014 Sunscreen, hat & shade essential \uD83E\uDDF4":"UV "+Math.round(dayMaxUV)+" \u2014 Avoid direct sun \u2620\uFE0F"):"";
    dailySummary="<div style='background:var(--card-inner);border:1px solid var(--card-inner-border);border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700;color:var(--text-muted);line-height:1.9'>"
      +hwLine
      +cwLine
      +anLine
      +sleepTonightLine(fc,dateKey,di)
      +wbLine
      +wcLine
      +hypoLine
      +stormLine
      +windLineHz
      +condLine
      +(rangeLine?"<div>🌡️ "+rangeLine+"</div>":"")
      +"<div>"+rainLine+"</div>"
      +(windLine?"<div>💨 "+windLine+"</div>":"")
      +fireLine
      +(uvDayLine?"<div style='cursor:pointer' onclick='showUVPop(\""+dateKey+"\",null,"+di+")'>\u2600\uFE0F "+uvDayLine+" \u203A</div>":"")
      +"</div>";
  }
  // 2-hourly table — even local hours only
  var tblRows="";
  for(var i=0;i<slots.length;i++){
    var sl=slots[i];
    if(sl.temp===null||sl.dp===null||sl.wind===null)continue;
    var localHr=parseInt(new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"2-digit",hour12:false}).format(new Date(sl.utcMs)));
    if(localHr%2!==0)continue;
    var timeStr=new Intl.DateTimeFormat("en-AU",{timeZone:tz,hour:"numeric",hour12:true}).format(new Date(sl.utcMs)).toLowerCase().replace(" ","");
    var r=calc(sl.temp,sl.dp,sl.wind,sl.rain,fcMin(fc.hourly.time[sl.idx]));
        var scoreCol=scoreTx(r.score);
    var rowBg=SBANDS[bandForScore(r.score)].col.replace("0.92","0.10");
    var rain2h=(hourlyPrecip[sl.idx]||0)+(hourlyPrecip[sl.idx+1]||0);
    var rs2=fcRainSnow(rain2h,fcSnowCm(fc.hourly,sl.idx)+(sl.idx+1<fc.hourly.time.length?fcSnowCm(fc.hourly,sl.idx+1):0));
    var snStr=rs2.snow?"<span style='white-space:nowrap;font-size:10.5px;letter-spacing:-0.2px'>\u2744\uFE0F"+rs2.snow.toFixed(1)+"cm</span>":"",rnStr=rs2.rain>=0.05?rs2.rain.toFixed(1):"";
    var rainStr=snStr&&rnStr?rnStr+"<br>"+snStr:snStr||rnStr||"—";
        tblRows+="<tr style='border-top:1px solid var(--divider);background:"+rowBg+";cursor:pointer' onclick='show7DayHourSlot("+sl.idx+","+di+",\""+timeStr+"\")'>"
            +"<td style='padding:5px 6px 5px 6px;font-weight:800;color:var(--text);white-space:nowrap;border-right:1px solid var(--divider);border-left:2px solid var(--divider)'>"+timeStr+(r.sleep?"<span style='font-size:10px;margin-left:2px'>\uD83C\uDF19</span>":"")+"</td>"
      +"<td style='padding:5px 3px'>"+toDisp(sl.temp).toFixed(1)+"\u00B0</td>"
      +"<td style='padding:5px 3px;color:var(--text-muted)'>"+toDisp(sl.dp).toFixed(1)+"\u00B0</td>"
      +"<td style='padding:5px 2px;color:var(--text-muted)'>"+Math.round(sl.wind)+"</td>"
      +"<td style='padding:5px 2px 5px 0;color:var(--text-muted)'>"+rainStr+"</td>"
                  +"<td style='padding:5px 5px 5px 4px;text-align:right;border-left:2px solid var(--divider);border-right:2px solid var(--divider)'>"
      +"<span style='font-size:14px;font-weight:800;color:"+scoreCol+"'>"+r.score+"</span></td>"
      +"</tr>";
  }
    var tbl="<div style='background:var(--card-inner);border:1px solid var(--card-inner-border);border-radius:10px;padding:8px 6px;margin-bottom:10px'><table style='width:100%;border-collapse:collapse;font-size:12px;font-weight:700'>"
    +"<thead><tr>"
        +"<th style='text-align:left;font-size:10px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px;padding-left:6px;border-left:2px solid var(--divider)'>Time</th>"
    +"<th style='text-align:left;font-size:10px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px'>Temp</th>"
    +"<th style='text-align:left;font-size:10px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px'>DP</th>"
    +"<th style='text-align:left;font-size:10px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px;padding-right:4px'>km/h</th>"
    +"<th style='text-align:left;font-size:10px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px'>mm</th>"
        +"<th style='text-align:right;font-size:10px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px;padding-left:4px;padding-right:5px;border-left:2px solid var(--divider);border-right:2px solid var(--divider)'>Score</th>"
    +"</tr></thead>"
        +"<tbody>"+tblRows+"</tbody>"
    +"</table></div>";
  var wearSection=wearDayBox(slots,di);
  var totalDays=window._7dayKeys.length;
    var prevLabel=di>0?(di===1?"Today":new Intl.DateTimeFormat("en-AU",{timeZone:tz,weekday:"short"}).format(new Date(window._7dayData[window._7dayKeys[di-1]][0].utcMs))):"";
  var nextLabel=di<totalDays-1?new Intl.DateTimeFormat("en-AU",{timeZone:tz,weekday:"short"}).format(new Date(window._7dayData[window._7dayKeys[di+1]][0].utcMs)):"";
  var navHtml="<div style='display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid var(--divider)'>"
    +(di>0?"<span style='font-size:13px;font-weight:800;color:var(--text-sec);cursor:pointer;padding:4px 8px' onclick='show7DaySlot("+(di-1)+")'>← "+prevLabel+"</span>":typeof _rec==="object"&&_rec&&_rec.days[0]&&_rec.days[0].n===1?"<span style='font-size:13px;font-weight:800;color:var(--text-sec);cursor:pointer;padding:4px 8px' onclick='showRecDay(1)'>← Yesterday</span>":"<span></span>")
    +(di<totalDays-1?"<span style='font-size:13px;font-weight:800;color:var(--text-sec);cursor:pointer;padding:4px 8px' onclick='show7DaySlot("+(di+1)+")'>"+nextLabel+" →</span>":"<span></span>")
    +"</div>";
    var body="<div class='washing-reason'>"+dailySummary+wearSection+tbl+navHtml+"</div>";
  document.getElementById("pop-ttl").textContent=dayLabel;
  document.getElementById("pop-body").innerHTML=body;
  document.getElementById("pop-ov").classList.add("open");
}

