// Comfort Score · indoors.js — Indoors: room temperature forecasts and heating/cooling advice
// Loaded by index.html (classic script, deferred, before init.js). All names are global.
//
// Each room learns how it follows the weather from readings typed in by hand. A closed-up room
// is modelled as a first-order lag behind the outside air: it drifts towards a + b × outside
// temperature, with a time constant of tau hours. a, b and tau are fitted from readings taken with
// the room closed (b is pulled towards a typical value until there are enough readings to trust).
// With a window open (however far you usually open it) it follows outside faster (tauW hours), offset by c.
// The advice simulates the next 36 hours hour by hour: windows open whenever that brings the room
// closer to the range it should be in, and weather allows; then cooling or heating covers what's left.
// How fast each heater and the aircon change the room, and how it drifts back once they're off, is
// worked out from consecutive readings (indTherm).
// Windows, aircon, heating and fans are switched in "Right now" and kept with their times (room.events),
// so the plan starts from what's really on, and learning uses the real start and stop times.

// ── Rooms and storage ──────────────────────────────────────────────────────
var IND_KEY="indoor_rooms",IND_SEL="indoor_sel",IND_MAX=200;
var IND_TAUS=[2,3,4,6,9,12,18],IND_TAUW=[1,2,3];
var IND_DEF={tau:6,b:0.35,eq20:21.5,tauW:1.5,c:1.0};   // typical house: 21.5°C closed up with 20°C outside
var IND_EQ={
  rcac:{n:"Reverse-cycle air conditioner",cool:1,heat:1,lead:0.5,e:"❄️"},
  portable:{n:"Portable air conditioner",cool:1,lead:0.5,e:"❄️"},
  portableHeat:{n:"Portable unit also heats (reverse cycle)",heat:1,lead:0.5,e:"🔥",sub:"portable"},
  evap:{n:"Evaporative cooler",cool:1,lead:0,e:"💧"},
  fan:{n:"Ceiling or pedestal fan",fan:1,lead:0,e:"🌀"},
  fanFirst:{n:"Use the fan first when it’s only a little warm",sub:"fan",pref:1},
  heater:{n:"Electric or gas heater",heat:1,lead:0.5,e:"🔥"},
  wood:{n:"Wood (combustion) heater",heat:1,lead:1.5,e:"🪵"},
  woodFan:{n:"Wood heater has a fan",lead:0,sub:"wood"},
  fire:{n:"Open fireplace",heat:1,lead:1,e:"🔥"},
  dehum:{n:"Dehumidifier",lead:0,e:"💦"}
};
var IND_TYPES={bedroom:"Bedroom",living:"Living area",study:"Study or office",other:"Other room"};
function indLoad(){try{var r=JSON.parse(localStorage.getItem(IND_KEY)||"[]");return Array.isArray(r)?r:[];}catch(e){return[];}}
function indSave(rooms){try{localStorage.setItem(IND_KEY,JSON.stringify(rooms));}catch(e){showToast("Couldn’t save — storage is full or blocked");}}
function indRoom(id){var r=indLoad();for(var i=0;i<r.length;i++)if(r[i].id===id)return r[i];return null;}
function indPut(room){var r=indLoad(),f=false;for(var i=0;i<r.length;i++)if(r[i].id===room.id){r[i]=room;f=true;}if(!f)r.push(room);indSave(r);}
function indSelId(){var id=null;try{id=localStorage.getItem(IND_SEL);}catch(e){}var r=indLoad();if(id&&indRoom(id))return id;return r.length?r[0].id:null;}
function indSetSel(id){try{localStorage.setItem(IND_SEL,id);}catch(e){}}
// Day limits start from Preferences (kept to sensible indoor values); sleep limits from Sleep comfort
// WHO Housing and health guidelines: no known health risk for healthy adults between 18° and 24°;
// at least 18° in cold weather; under 24° at night in hot weather.
var IND_WHO={lo:18,hi:24};
function indNewRoom(type){
  return{id:"r"+Date.now().toString(36),name:IND_TYPES[type]||"Room",type:type,win:true,eq:{},
    day:{on:type!=="bedroom",lo:IND_WHO.lo,hi:IND_WHO.hi},
    sleep:{on:type==="bedroom",lo:IND_WHO.lo,hi:IND_WHO.hi},
    nights:{on:false,from:480,to:900},readings:[]};
}
// Asleep in this room: your sleep hours, or the day-sleep hours when you're on nights
function indInWin(mn,f,t){return mn!=null&&f!==t&&(f<t?(mn>=f&&mn<t):(mn>=f||mn<t));}
function indNights(room){return room.nights&&room.nights.on&&room.sleep&&room.sleep.on?room.nights:null;}
function indAsleep(room,timeStr){
  var mn=fcMin(timeStr),n=indNights(room);
  return inSleep(mn)||(!!n&&indInWin(mn,n.from,n.to));
}

// ── Switches: when windows, aircon, heating and fans went on and off ─────────
// room.events: {id, k:kind, on, t:when, m:when saved, g:group}, with set (temperature), dev (which heater),
// tm (a timer, in the future when it was set), u (the time isn't known) and del (removed; kept a while so
// that syncing removes it on the other device too). sync.js merges them by id, the newest m winning.
var IND_EVMAX=250,IND_KIND={
  window:{n:"Window",e:"🪟",on:"Open",off:"Shut",stale:24},
  cool:{n:"Aircon",e:"❄️",on:"On",off:"Off",stale:12},
  heat:{n:"Heating",e:"🔥",on:"On",off:"Off",stale:12},
  evap:{n:"Evap cooler",e:"💧",on:"On",off:"Off",stale:12},
  fan:{n:"Fan",e:"🌀",on:"On",off:"Off",stale:12},
  dehum:{n:"Dehumidifier",e:"💦",on:"On",off:"Off",stale:24},
  wash:{n:"Washing",e:"🧺",on:"Drying",off:"Put away",stale:36}};
function indKinds(room){return Object.keys(IND_KIND).filter(function(k){
  return k==="window"?room.win:k==="wash"?washIsRoom(room):k==="cool"?indCanCool(room):k==="heat"?indHeaters(room).length>0:indHas(room,k);});}
function indEvents(room){return(room.events||[]).filter(function(e){return!e.del;}).sort(function(a,b){return a.t-b.t||a.m-b.m;});}
// Times are known from the first switch recorded; before that, readings say what was on
function indTracked(room){var e=indEvents(room);return e.length?e[0].t:null;}
// What each thing was doing at a time: {window:{on,since,seen,ev}, …}. since: when it went on or off; seen: last confirmed
function indStateAt(evs,t){
  var o={};
  for(var i=0;i<evs.length&&evs[i].t<=t;i++){var e=evs[i],p=o[e.k];
    o[e.k]={on:e.on,since:p&&p.on===e.on?p.since:e.t,seen:e.t,ev:e};}
  return o;
}
// Left on so long without a word that it may have been forgotten: that stretch isn't learned from
function indUnsure(evs,k,st,t){
  // A fire is only good for as long as its wood, give or take
  var hrs=k==="heat"&&st&&st.ev&&indBurns(st.ev.dev)&&evs.some(function(e){return e.load;})?(st.ev.load==="big"?14:7):IND_KIND[k].stale;
  if(!st||!st.on||t<=st.seen+hrs*3600000)return false;
  for(var i=0;i<evs.length;i++)if(evs[i].k===k&&evs[i].t>t&&evs[i].t<=Date.now())return!!evs[i].u;
  return true;
}
function indMain(st){return st.cool&&st.cool.on?"cool":st.heat&&st.heat.on?"heat":st.evap&&st.evap.on?"evap":st.window&&st.window.on?"window":"closed";}
// The stretches between two times, in hours from the first: {a,b,st,set,dev,since (hours already on)}.
// null if switches weren't being recorded yet; .unsure if part of it may be wrong.
function indSegs(room,t0,t1){
  var evs=indEvents(room);if(!evs.length||t0<evs[0].t||t1<t0)return null;
  var cuts=[t0];evs.forEach(function(e){if(e.t>t0&&e.t<t1)cuts.push(e.t);});cuts.push(t1);
  var out=[],fuel=evs.some(function(e){return e.load;});      // loads only count once you've started logging them
  for(var i=1;i<cuts.length;i++){
    var a=cuts[i-1],b=cuts[i];if(b<=a&&cuts.length>2)continue;
    var st=indStateAt(evs,a),k=indMain(st),x=st[k],p=out[out.length-1],ev=x&&x.ev;
    ["window","cool","heat","evap"].forEach(function(q){if(indUnsure(evs,q,st[q],b))out.unsure=true;});
    if(p&&p.st===k&&p.set===(ev&&ev.set)&&p.dev===(ev&&ev.dev)){p.b=(b-t0)/3600000;if(p.loads)p.loads=indLoads(evs,b-1,t0);continue;}
    out.push({a:(a-t0)/3600000,b:(b-t0)/3600000,st:k,set:ev?ev.set:undefined,dev:ev?ev.dev:undefined,since:x?(a-x.since)/3600000:0});
    if(fuel&&k==="heat"&&ev&&indBurns(ev.dev))out[out.length-1].loads=indLoads(evs,b-1,t0);
  }
  return out;
}
// Readings with what the room was really doing, once switches are recorded. dur: hours it had been like
// that; calm: hours since a window, aircon or heater last changed the room (when closed up).
function indReads(room){
  var evs=indEvents(room),from=evs.length?evs[0].t:Infinity;
  return(room.readings||[]).slice().sort(function(a,b){return a.t-b.t;}).map(function(x){
    if(x.t<from)return x;
    var st=indStateAt(evs,x.t),k=indMain(st),o={};for(var q in x)o[q]=x[q];
    if(["window","cool","heat","evap"].some(function(w){return indUnsure(evs,w,st[w],x.t);}))k="unsure";
    o.dh=!!(st.dehum&&st.dehum.on&&x.t-st.dehum.since>3600000);      // a dehumidifier warms the room a little
    var ev=st[k]&&st[k].ev;o.st=k;o.trk=true;o.set=ev?ev.set:undefined;o.dev=ev?ev.dev:undefined;
    if(ev)o.dur=(x.t-st[k].since)/3600000;
    var last=from-1e9,kind=null;
    ["window","cool","heat","evap"].forEach(function(w){var z=st[w];if(z&&!z.on&&z.since>last){for(var i=0;i<evs.length;i++)if(evs[i].k===w&&evs[i].on&&evs[i].t<z.since){last=z.since;kind=evs[i].dev||w;}}});
    o.calm=k==="closed"?(kind?(x.t-last)/3600000:99):0;o.calmOf=kind;
    return o;
  });
}
// What to show as on right now. Before any switch is recorded, a reading from the last 3 hours says.
function indNow(room){
  var evs=indEvents(room),now=Date.now(),o={},st=indStateAt(evs,now),last=(room.readings||[]).slice(-1)[0];
  indKinds(room).forEach(function(k){
    var x=st[k]||{on:false,since:null};
    if(!evs.length&&last&&now-last.t<3*3600000&&last.st===k)x={on:true,since:null,ev:{set:last.set,dev:last.dev}};
    var nx=null;for(var i=0;i<evs.length&&!nx;i++)if(evs[i].k===k&&evs[i].t>now&&evs[i].on!==x.on)nx=evs[i];
    o[k]={on:x.on,since:x.since,ev:x.ev,ask:indUnsure(evs,k,st[k],now),next:nx};
  });
  return o;
}

// ── Home forecast ──────────────────────────────────────────────────────────
// Rooms are at home: the default location (⌂) if one is set, else the place on screen.
// When home is a Weather Underground station, outside temperatures come from the station:
// its last 7 days of hourly readings replace the model's past hours, and the forecast ahead is
// shifted by how the station has differed from the model at each hour of the day (so a frost
// hollow's colder nights carry into the forecast), easing the current error out over 3 hours.
var _indFC=null,_indFCAt=0,_indFCKey="",_indWU=null,_indWUAt=0,_indWUKey="";
function indHome(){
  try{var d=JSON.parse(localStorage.getItem("default_loc")||"null");
    if(d&&d.lat!=null){
      var h={lat:+d.lat,lon:+d.lon,label:(d.label||"Home").split(",")[0],home:true};
      if(d.type==="wunderground"&&d.stationId)h.wu={id:d.stationId,key:d.apiKey||localStorage.getItem("wu_api_key")||""};
      return h;
    }}catch(e){}
  if(window._currentWU&&window._currentLat!=null)return{lat:window._currentLat,lon:window._currentLon,label:window._currentWU.label,home:false,wu:{id:window._currentWU.stationId,key:window._currentWU.apiKey}};
  if(window._currentLat!=null)return{lat:window._currentLat,lon:window._currentLon,label:(window._currentLabel||"this place").split(",")[0],home:false};
  return null;
}
function indModelFC(h){
  var fc=window._FC;
  if(fc&&window._currentLat!=null&&haversineKm(h.lat,h.lon,window._currentLat,window._currentLon)<5)return Promise.resolve({fc:fc,aq:window._AQ});
  var key=h.lat.toFixed(2)+","+h.lon.toFixed(2);
  if(_indFC&&_indFCKey===key&&Date.now()-_indFCAt<30*60000)return Promise.resolve({fc:_indFC,aq:null});
  return getForecast(h.lat,h.lon,"temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,wind_gusts_10m,weather_code").then(function(d){
    _indFC=d;_indFCAt=Date.now();_indFCKey=key;return{fc:d,aq:null};
  });
}
// The station's last 7 days hourly, and its reading now (10 minutes' cache: WU allows 1,500 calls a day)
function indWUData(wu){
  var k=wu.id;
  if(_indWU&&_indWUKey===k&&Date.now()-_indWUAt<10*60000)return Promise.resolve(_indWU);
  var base="https://api.weather.com/v2/pws/observations/",q="?stationId="+encodeURIComponent(wu.id)+"&format=json&units=m&apiKey="+encodeURIComponent(wu.key);
  var j=function(u){return fetch(u).then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.json();});};
  var nowP=(window._currentWU&&window._currentWU.stationId===wu.id&&window._LW)?Promise.resolve({t:window._LW.temp}):
    j(base+"current"+q).then(function(d){var o=d.observations&&d.observations[0];return o&&o.metric?{t:o.metric.temp}:null;}).catch(function(){return null;});
  return Promise.all([j(base+"hourly/7day"+q),nowP]).then(function(r){
    var hrs={};
    (r[0].observations||[]).forEach(function(o){
      var lt=String(o.obsTimeLocal||""),v=o.metric&&o.metric.tempAvg;
      if(lt.length>=13&&v!=null)hrs[lt.slice(0,10)+"T"+lt.slice(11,13)]=v;   // average over that clock hour
    });
    _indWU={hours:hrs,now:r[1]?r[1].t:null};_indWUAt=Date.now();_indWUKey=k;
    return _indWU;
  });
}
function indHourKey(t,addH){var d=new Date(Date.parse(t.slice(0,13)+":00:00Z")+(addH||0)*3600000);return d.toISOString().slice(0,13);}
// A copy of the forecast with the station's temperatures in place of the model's
function indBlend(fc,wu){
  var H=fc.hourly,T=H.temperature_2m,n=T.length,out=T.slice(),i0=fcNowIdx(fc),got=0;
  var diff={},use=[];
  for(var i=0;i<n;i++){
    // The temperature at HH:00 is about halfway between the averages of the hours either side
    var a=wu.hours[indHourKey(H.time[i],-1)],b=wu.hours[indHourKey(H.time[i],0)];
    var v=a!=null&&b!=null?(a+b)/2:(a!=null?a:b);
    if(v==null||i>i0)continue;
    use[i]=v;got++;
    if(T[i]!=null){var hr=parseInt(H.time[i].slice(11,13),10);(diff[hr]=diff[hr]||[]).push(v-T[i]);}
  }
  if(got<12)return null;
  var all=[];for(var h in diff)all=all.concat(diff[h]);
  var mean=function(x){return x.reduce(function(s,v){return s+v;},0)/x.length;},overall=mean(all),bias=[];
  for(h=0;h<24;h++)bias[h]=diff[h]&&diff[h].length>=2?mean(diff[h].slice(-7)):overall;
  var sm=[];for(h=0;h<24;h++)sm[h]=(bias[(h+23)%24]+2*bias[h]+bias[(h+1)%24])/4;
  for(i=0;i<n;i++){
    if(use[i]!=null){out[i]=use[i];continue;}
    if(T[i]!=null)out[i]=T[i]+sm[parseInt(H.time[i].slice(11,13),10)];
  }
  if(wu.now!=null&&i0>=0){
    var err=wu.now-out[i0];
    for(i=i0;i<Math.min(n,i0+12);i++)if(out[i]!=null)out[i]+=err*Math.exp(-(i-i0)/3);
  }
  var night=[0,1,2,3,4,5].map(function(h){return sm[h];}),day=[12,13,14,15,16].map(function(h){return sm[h];});
  var c=JSON.parse(JSON.stringify(fc));c.hourly.temperature_2m=out.map(function(v){return v==null?null:Math.round(v*10)/10;});
  c._wuBias={night:mean(night),day:mean(day)};
  return c;
}
function indForecast(){
  var h=indHome();if(!h)return Promise.reject(new Error("nohome"));
  return indModelFC(h).then(function(r){
    var res={fc:r.fc,aq:r.aq,home:h,src:"model"};
    if(!h.wu||!h.wu.key)return res;
    return indWUData(h.wu).then(function(wu){
      var b=indBlend(r.fc,wu);
      if(b){res.fc=b;res.src="wu";}else res.src="wu-short";
      return res;
    }).catch(function(){res.src="wu-fail";return res;});
  });
}
// Outside temperature eased with time constant tau hours, up to forecast hour i
function indEma(T,i,tau){
  var k=1-Math.exp(-1/tau),s=Math.max(0,i-Math.round(tau*6)),r=null;
  for(var j=s;j<=i;j++){var v=T[j];if(v==null)continue;r=r==null?v:r+(v-r)*k;}
  return r;
}
// ── Sun on the windows ─────────────────────────────────────────────────────
// How much sun reaches a room's main windows at a forecast hour, 0–1: the forecast UV index
// (which already allows for cloud) shaped by which way the windows face. East windows catch the
// morning, west the afternoon (the hottest time of day), and the equator-facing side (north in
// the southern hemisphere) the middle of the day; the other side gets little.
var IND_FACE={north:"North",east:"East",west:"West",south:"South",shade:"Shaded — no direct sun",unsure:"Not sure"};
var IND_FACES=["north","east","west","south","unsure"];
var IND_G0={west:4,north:2.5,east:2,south:0.6,unsure:2,shade:0};
function indSunAt(fc,i,face,lat){
  if(!face||face==="shade")return 0;
  var uv=((fc.hourly.uv_index||[])[i])||0;if(uv<=0)return 0;
  var hr=parseInt(fc.hourly.time[i].slice(11,13),10),eq=lat<0?"north":"south",pole=lat<0?"south":"north";
  var peak={east:9.5,west:15.5,unsure:13.5}[face],str=1;
  if(face===eq||face===pole){peak=12.5;str=face===eq?1:0.3;}
  if(face==="unsure")str=0.7;
  var d=Math.abs(hr-peak);if(d>=5)return 0;
  return str*Math.cos(d/5*Math.PI/2)*Math.min(1,Math.sqrt(uv/11));
}
function indSunSeries(fc,face,lat){var n=fc.hourly.time.length,o=[];for(var i=0;i<n;i++)o.push(indSunAt(fc,i,face,lat));return o;}

// ── Learning ───────────────────────────────────────────────────────────────
// Closed-up readings: for each tau, fit tin = a + b·(outside, eased) + g·(sun, eased). b and g
// are each pulled towards a typical value (for b about two readings' worth, for g by which way
// the windows face), and the tau with the smallest error wins.
function indFace(room){return room.face||"unsure";}
function indModel(room){
  var R=indReads(room);
  // A reading taken as something is switched shows the room as it was before, not how it settles
  var cl=R.filter(function(x){return x.st==="closed"&&x.e&&!(x.trk&&x.calm<0.75);}),wn=R.filter(function(x){return x.st==="window"&&x.e&&!(x.trk&&x.dur<2);});
  // Soon after heating or cooling the room is still drifting back, so those readings teach the drift
  // (indTherm) rather than the closed-up level, once there are enough others
  var on=R.filter(function(x){return indOnSt(x.st);}),calm=cl.filter(function(x){return !(x.trk?x.calm<4:on.some(function(y){return x.t>y.t&&x.t-y.t<4*3600000;}));});
  if(calm.length>=4)cl=calm;
  var noDh=cl.filter(function(x){return!x.dh;});if(noDh.length>=4)cl=noDh;
  var face=indFace(room),g0=IND_G0[face];
  var sv=function(x,tau){return face==="shade"||!x.es||!x.es[face]?0:(x.es[face][tau]||0);};
  var m={tau:IND_DEF.tau,b:IND_DEF.b,g:g0,a:IND_DEF.eq20-IND_DEF.b*20,tauW:IND_DEF.tauW,c:IND_DEF.c,n:cl.length,nW:wn.length,rmse:null,learned:false,face:face};
  if(cl.length>=1&&cl.length<4){
    // Too few to learn the shape: keep the typical lag, swing and sun, shift the level to fit
    var off=0;cl.forEach(function(x){off+=x.tin-(m.a+m.b*x.e[m.tau]+m.g*sv(x,m.tau));});m.a+=off/cl.length;m.learned=true;
  }else if(cl.length>=4){
    var best=null;
    IND_TAUS.forEach(function(tau){
      var xs=cl.map(function(x){return x.e[tau];}),ss=cl.map(function(x){return sv(x,tau);}),ys=cl.map(function(x){return x.tin;}),n=xs.length;
      if(xs.some(function(v){return v==null;}))return;
      var av=function(a){return a.reduce(function(s,v){return s+v;},0)/n;},mx=av(xs),ms=av(ss),my=av(ys);
      var sxx=0,sss=0,sxs=0,sxy=0,ssy=0;
      for(var i=0;i<n;i++){var dx=xs[i]-mx,ds=ss[i]-ms,dy=ys[i]-my;sxx+=dx*dx;sss+=ds*ds;sxs+=dx*ds;sxy+=dx*dy;ssy+=ds*dy;}
      var lb=50,lg=2,A=sxx+lb,B=sxs,C=sss+lg,P=sxy+lb*IND_DEF.b,Q=ssy+lg*g0,det=A*C-B*B;
      var b=(P*C-B*Q)/det,g=(A*Q-B*P)/det;
      b=Math.max(0.03,Math.min(1,b));g=Math.max(0,Math.min(10,g));
      var a=my-b*mx-g*ms,se=0;
      for(i=0;i<n;i++){var r=ys[i]-(a+b*xs[i]+g*ss[i]);se+=r*r;}
      var rmse=Math.sqrt(se/n);
      if(!best||rmse<best.rmse-0.02)best={tau:tau,a:a,b:b,g:g,rmse:rmse};
    });
    if(best){m.tau=best.tau;m.a=best.a;m.b=best.b;m.g=best.g;m.rmse=best.rmse;m.learned=true;}
  }
  if(face==="shade")m.g=0;
  if(wn.length){
    var bw=null;
    IND_TAUW.forEach(function(tw){
      var c=0,n=0;wn.forEach(function(x){if(x.e[tw]!=null){c+=x.tin-x.e[tw];n++;}});if(!n)return;c/=n;
      var se=0;wn.forEach(function(x){if(x.e[tw]!=null){var r=x.tin-x.e[tw]-c;se+=r*r;}});
      if(!bw||se<bw.se)bw={tauW:tw,c:Math.max(-2,Math.min(5,c)),se:se};
    });
    if(bw){m.tauW=bw.tauW;m.c=bw.c;}
  }
  // The last few closed-up readings: if the room is running warmer or cooler than the model says
  // today, carry that into the next few hours (it fades out over about half a day)
  var now=Date.now(),wsum=0,rsum=0;
  cl.forEach(function(x){var age=(now-x.t)/3600000;if(age>12||x.e[m.tau]==null)return;
    var w=Math.exp(-age/4),res=x.tin-(m.a+m.b*x.e[m.tau]+m.g*sv(x,m.tau));wsum+=w;rsum+=w*res;});
  m.recent=cl.length>=4&&wsum>0?Math.max(-4,Math.min(4,rsum/wsum)):0;
  // Readings taken with the aircon cooling: does the room reach the setting when it's hot out?
  var ck=R.filter(function(x){return x.st==="cool"&&x.set!=null&&x.out!=null&&x.out>28&&!(x.trk&&x.dur<1.5);});
  m.lag=0;m.nCool=ck.length;
  if(ck.length>=2){var num=0,den=0;ck.forEach(function(x){var d=x.out-28,ex=Math.max(0,x.tin-x.set);num+=ex*d;den+=d*d;});
    m.lag=den?Math.max(0,Math.min(0.6,num/den)):0;}
  m.th=indTherm(room,m);
  if(m.th.win){m.tauW=m.th.win.tauW;m.c=m.th.win.c;}
  return m;
}

// ── Heating and cooling: speed, and drifting back ──────────────────────────
// Worked out from readings already logged: each one is compared with the reading before it.
//   Speed   a reading with the aircon or a heater on, up to 3 hours after another: how many degrees an
//           hour it must be adding or taking away, over and above what the weather was doing to the room.
//   Drift   closed-up readings in the 8 hours after one with it on: the walls and furniture change
//           temperature more slowly than the air, and pull the room back towards theirs. So a room cooled
//           for two hours warms up again faster than one cooled all day.
//   Glow    a wood heater or fire keeps giving off heat after it's left to burn down.
// F is the temperature of the walls and furniture. With heating or cooling on they follow the room
// over about IND_TF hours; otherwise they follow the closed-up model.
//   Window  how fast an open window brings the room towards outside.
// Where switches are recorded the real on and off times are used; for older readings, "on" means the last two hours.
// Each is pulled towards a typical figure, and used once there are two readings to go on.
var IND_TF=8,IND_P0={cool:3,rcac:3,portableHeat:2.5,heater:2.5,wood:3,fire:1.5};
function indBurns(d){return d==="wood"||d==="fire";}
// One step of dt hours: the closed-up drift, the pull of the walls, and X degrees an hour of heating (+) or cooling (−)
function indStep(m,R,F,eq,X,kr,dt){
  var k=1/m.tau+kr,to=(eq/m.tau+F*kr+X)/k;
  return R+(to-R)*(1-Math.exp(-k*dt));
}
function indOnSt(st){return st==="cool"||st==="heat";}
// Run a room through a list of stretches (indSegs). q: {kr, cool, heat(dev), glow, tauW, c}; eqAt and outAt
// give the closed-up level and the outside temperature at h hours. Returns the room, its walls and a fire's glow.
function indRun(m,q,sg,R,F,G,eqAt,outAt){
  var H=sg[sg.length-1].b,n=Math.max(1,Math.round(H*4)),dt=H/n,r=R,f=F,g=G||0,k=0;
  for(var s=0;s<n;s++){
    var h=(s+0.5)*dt;while(k<sg.length-1&&h>=sg[k].b)k++;
    var z=sg[k],eq=eqAt(h),free=indStep(m,r,f,eq,g,q.kr,dt),nx=free,t=z.since+h-z.a;
    if(z.st==="window"&&q.tauW)nx=r+(outAt(h)+q.c-r)*(1-Math.exp(-dt/q.tauW));
    else if(z.st==="cool"){nx=indStep(m,r,f,eq,g-q.cool,q.kr,dt);if(z.set!=null)nx=Math.min(free,Math.max(z.set,nx));}
    else if(z.st==="heat"){
      var X=q.heat(z.dev),fire=indBurns(z.dev);if(fire)X*=(1-Math.exp(-t/0.75))*(z.loads&&z.loads.length?indFuel(z.loads,h,q.life||IND_LIFE,q.glow):1);
      nx=indStep(m,r,f,eq,fire?X:g+X,q.kr,dt);if(fire)g=X;else if(z.set!=null)nx=Math.max(free,Math.min(z.set,nx));}
    if(!(z.st==="heat"&&indBurns(z.dev)))g=q.glow?g*Math.exp(-dt/q.glow):0;
    r=nx;f=z.st==="closed"?eq+(f-eq)*Math.exp(-dt/m.tau):r+(f-r)*Math.exp(-dt/IND_TF);
  }
  return{R:r,F:f,G:g};
}
function indTherm(room,m){
  var th={cool:null,heat:{},kr:0,nR:0,glow:0,nG:0,F:null,nCool:0,nHeat:{},win:null,nWin:0,life:indLife(room)},face=indFace(room);
  var R=indReads(room).filter(function(x){return x.e&&x.out!=null;});
  if(R.length<2)return th;
  var hs=indHeaters(room),dev=function(x){return x.dev||(hs.length===1?hs[0]:null);};
  var eqOf=function(x){return m.a+m.b*x.out+(face==="shade"||!x.es||!x.es[face]?0:m.g*(x.es[face][2]||0));};
  var gap=function(a,b){return(b.t-a.t)/3600000;};
  // What went on between two readings: the recorded switches, or for older readings what each said
  function segs(i,j){
    var a=R[i],b=R[j],H=gap(a,b),tl=indSegs(room,a.t,b.t);
    if(tl)return tl.unsure?null:tl;
    if(a.st==="unsure"||b.st==="unsure")return null;
    if(indOnSt(b.st)){
      var o={st:b.st,set:b.st==="heat"&&indBurns(dev(b))?undefined:b.set,dev:dev(b)};
      if(indOnSt(a.st)){o.a=0;o.b=H;o.since=9;return[o];}
      o.a=Math.max(0,H-2);o.b=H;o.since=0;
      return o.a>0?[{a:0,b:o.a,st:"closed",since:0},o]:[o];
    }
    return[{a:0,b:H,st:b.st==="window"&&a.st==="window"?"window":"closed",since:9}];
  }
  // The walls at each reading, following the readings through in order
  var F=[],sinceOn=99;
  R.forEach(function(x,i){
    var p=R[i-1],d=p?gap(p,x):99,base=x.e[m.tau]!=null?m.a+m.b*x.e[m.tau]+(face==="shade"||!x.es||!x.es[face]?0:m.g*(x.es[face][m.tau]||0)):x.tin;
    var sg=d>12?null:segs(i-1,i);
    if(!sg){F.push(indOnSt(x.st)?base:x.tin);sinceOn=indOnSt(x.st)?0:99;return;}
    var f=F[i-1],rm=(p.tin+x.tin)/2,q=(eqOf(p)+eqOf(x))/2;
    sg.forEach(function(z){var l=z.b-z.a;
      if(z.st==="closed"){sinceOn+=l;f=q+(f-q)*Math.exp(-l/m.tau);}else{sinceOn=0;f=rm+(f-rm)*Math.exp(-l/IND_TF);}});
    if(!indOnSt(x.st))f+=(x.tin-f)*Math.min(1,sinceOn/IND_TF);      // long after switching off, the walls and the room agree again
    F.push(f);
  });
  th.F=F[F.length-1];
  var len=function(sg,f){return sg.reduce(function(s,z){return s+(f(z)?z.b-z.a:0);},0);};
  function run(p,q){
    var a=R[p.i],b=R[p.j],H=gap(a,b),ea=eqOf(a),eb=eqOf(b),lin=function(u,v){return function(h){return u+(v-u)*h/H;};};
    var full={kr:q.kr!=null?q.kr:th.kr,cool:q.cool||0,heat:q.heat||function(){return 0;},glow:q.glow||0,tauW:q.tauW||m.tauW,c:q.c!=null?q.c:m.c,life:q.life||th.life};
    return indRun(m,full,p.sg,a.tin,F[p.i],q.G||0,lin(ea,eb),lin(a.out,b.out)).R;
  }
  // The value on a grid that misses the readings by least, starting from a typical one
  function fit(grid,typ,span,pairs,err){
    var best=null;grid.forEach(function(v){var se=Math.pow((v-typ)/span,2);pairs.forEach(function(p){var e=Math.max(-3,Math.min(3,err(v,p)));se+=e*e;});if(!best||se<best.se)best={v:v,se:se};});
    return best.v;
  }
  // Drifting back: closed-up readings in the hours after heating or cooling stopped. For a fire, its glow.
  var off=[],burn=[];
  R.forEach(function(x,i){
    var d=indOnSt(x.st)?dev(x):x.trk&&x.calm<=0.25&&x.calmOf&&x.calmOf!=="window"?x.calmOf:null;
    var cooled=x.st==="cool"||d==="cool";
    if(!indOnSt(x.st)&&!d)return;
    for(var j=i+1;j<R.length;j++){
      var H=gap(x,R[j]);if(R[j].st!=="closed"||H>8||(j===i+1&&H>4))break;
      var sg=segs(i,j);if(!sg||len(sg,function(z){return z.st!=="closed";})>0.25)break;
      if(H>=0.4)(!cooled&&indBurns(d)?burn:!cooled&&!d&&hs.some(indBurns)?[]:off).push({i:i,j:j,sg:[{a:0,b:H,st:"closed",since:0}]});
    }
  });
  th.nR=off.length;
  if(off.length>=2)th.kr=fit([0,0.05,0.1,0.15,0.2,0.3,0.4,0.55,0.75,1],0.25,0.35,off,function(v,p){return run(p,{kr:v})-R[p.j].tin;});
  // Speeds. Readings where the room was already at its setting say nothing about it.
  var pc=[],ph={},pw=[],pf={norm:[],big:[]};
  R.forEach(function(x,j){
    if(!j)return;
    var i=j-1,p=R[i],H=gap(p,x);if(H<0.3||H>13)return;
    var sg=segs(i,j);if(!sg)return;
    var fz=sg.filter(function(z){return z.loads&&z.loads.length;})[0];if(H>6&&!fz)return;
    var tracked=!!(p.trk&&x.trk);if(!tracked&&(H>3||(indOnSt(p.st)&&p.st!==x.st)))return;
    var is=function(k){return function(z){return z.st===k;};},lc=len(sg,is("cool")),lh=len(sg,is("heat")),lw=len(sg,is("window")),le=len(sg,is("evap"));
    var tail=sg[sg.length-1].st==="closed"?sg[sg.length-1].b-sg[sg.length-1].a:0,o={i:i,j:j,sg:sg};
    if(tail>0.75||le)return;
    if(lc>=0.25&&!lh&&!lw){
      var z=sg.filter(is("cool"))[0];if(z.set!=null&&p.tin<z.set+1)return;
      pc.push(o);
    }else if(lh>=0.25&&!lc&&!lw){
      var y=sg.filter(is("heat"))[0],d=y.dev||(hs.length===1?hs[0]:null);if(!d||(y.set!=null&&!indBurns(d)&&p.tin>y.set-1))return;
      o.sg=sg.map(function(w){var c={};for(var q in w)c[q]=w[q];if(c.st==="heat"){c.dev=d;if(indBurns(d))c.set=undefined;}return c;});
      // A reading taken as the wood runs out, or after, says how long that load lasted rather than how hot the fire is
      if(fz&&indBurns(d)){var ll=fz.loads[fz.loads.length-1],kd=ll.big?"big":"norm";if(H-ll.h>th.life[kd]*0.7){pf[kd].push(o);return;}if(H>6)return;}
      (ph[d]=ph[d]||[]).push(o);
    }else if(lw>=0.25&&!lc&&!lh&&Math.abs(p.tin-(p.out+x.out)/2)>=2)pw.push(o);
  });
  var grid=[];for(var v0=0.25;v0<=10;v0+=0.25)grid.push(v0);
  th.nCool=pc.length;if(pc.length>=2)th.cool=fit(grid,IND_P0.cool,IND_P0.cool,pc,function(v,p){return run(p,{cool:v})-R[p.j].tin;});
  hs.forEach(function(d){var l=ph[d]||[],typ=IND_P0[d]||2.5;th.nHeat[d]=l.length;
    if(l.length>=2)th.heat[d]=fit(grid,typ,typ,l,function(v,p){return run(p,{heat:function(){return v;}})-R[p.j].tin;});});
  var bd0=indFireDev(room);
  if(bd0)["norm","big"].forEach(function(k){if(pf[k].length<2)return;
    var Pf=th.heat[bd0]||IND_P0[bd0],l0=th.life;
    var v0=fit(k==="big"?[3,4,5,6,7,8,9,10,11,12]:[1,1.5,2,2.5,3,3.5,4,5,6],l0[k],k==="big"?3:1.5,pf[k],function(v,p){var L={norm:l0.norm,big:l0.big};L[k]=v;return run(p,{heat:function(){return Pf;},life:L})-R[p.j].tin;});
    th.life={norm:l0.norm,big:l0.big,n:l0.n+pf[k].length,nb:l0.nb};th.life[k]=v0;});
  // Two readings either side of an open window show how fast it works, however far it was open
  th.nWin=pw.length;
  if(pw.length>=2){var bw=null;
    [0.5,0.75,1,1.5,2,3,4,6,8,12].forEach(function(tw){for(var c=0;c<=4;c+=0.5){
      var se=Math.pow(Math.log(tw/2)/1.1,2)+Math.pow((c-1)/1.5,2);
      pw.forEach(function(p){var e=Math.max(-3,Math.min(3,run(p,{tauW:tw,c:c})-R[p.j].tin));se+=e*e*4;});
      if(!bw||se<bw.se)bw={tauW:tw,c:c,se:se};}});
    th.win={tauW:bw.tauW,c:bw.c};}
  // How long a fire keeps warming the room once it's left
  var fd=hs.indexOf("wood")>=0?"wood":"fire";th.nG=burn.length;
  if(burn.length>=2&&th.heat[fd])th.glow=fit([0,0.5,1,1.5,2,3,4,6],1.5,2,burn,function(v,p){
    return run(p,{glow:v,G:v?th.heat[fd]:0})-R[p.j].tin;});
  return th;
}
// What it has worked out, in words
function indThermText(room,m){
  var th=m.th,o=[],per=function(v){return(useFahrenheit?(v*1.8).toFixed(1):v.toFixed(1))+"\u00B0";},hs=indHeaters(room);
  var eq=function(out){return m.a+m.b*out;},net=function(P,R,out){return P+(eq(out)-R)/m.tau;};
  if(indCanCool(room)){
    if(th.cool){
      var a=-net(-th.cool,26,25),b=-net(-th.cool,26,38);
      o.push("<b>Aircon:</b> cools this room about "+per(Math.max(0,a))+" an hour when it\u2019s "+indDeg(25)+" outside, and "+(b<0.2?"only just holds it":per(b)+" an hour")+" at "+indDeg(38)+" (from "+th.nCool+" readings).");
    }else o.push("<b>Aircon:</b> "+(th.nCool?"one reading towards":"nothing yet on")+" how fast it cools. Log the room when you turn it on, and again an hour or two later.");
  }
  hs.forEach(function(d){
    var nm={rcac:"Aircon on heat",portableHeat:"Portable on heat",heater:"Heater",wood:"Wood heater",fire:"Fireplace"}[d];
    if(th.heat[d])o.push("<b>"+nm+":</b> warms this room about "+per(Math.max(0,net(th.heat[d],19,5)))+" an hour when it\u2019s "+indDeg(5)+" outside (from "+th.nHeat[d]+" readings)."
      +(indBurns(d)&&th.glow>=0.5?" It keeps warming the room for about "+Math.round(th.glow*2)+" hours after you leave it to burn down.":""));
    else if(hs.length<3||th.nHeat[d])o.push("<b>"+nm+":</b> "+(th.nHeat[d]?"one reading so far":"nothing yet")+" on how fast it warms the room.");
  });
  if(th.nR>=2&&(indCanCool(room)||hs.length)){
    var back=function(h){var q=eq(32),R=23,F=23+(q-23)*Math.exp(-h/IND_TF),r=R;for(var i=0;i<8;i++){r=indStep(m,r,F,q,0,th.kr,0.25);F=q+(F-q)*Math.exp(-0.25/m.tau);}return r-R;};
    var s=back(2),l=back(8);
    if(s>0.2)o.push("<b>Switched off:</b> with "+indDeg(32)+" outside, a room at "+indDeg(23)+" climbs about "+per(s)+" in 2 hours if it was only cooled for 2 hours"+(s-l>=0.15?", or "+per(l)+" if it was cooled for 8":"")+".");
  }
  if(room.win&&th.win)o.push("<b>Window:</b> open the way you usually have it, the room gets halfway to the outside temperature in about "+(th.win.tauW*0.7<0.9?Math.round(th.win.tauW*0.7*6)*10+" minutes":(Math.round(th.win.tauW*0.7*2)/2)+" hour"+(Math.round(th.win.tauW*0.7*2)/2===1?"":"s"))+" (from "+th.nWin+" readings).");
  var lt=indLifeText(room);if(lt)o.push(lt);
  return o.length?"<div style='margin-top:8px'>"+o.join("<br>")+"</div>":"";
}

// ── Planning ───────────────────────────────────────────────────────────────
// The range a room should be in at a forecast hour: sleeping limits during sleep hours,
// day limits otherwise, or null when nobody needs it then
function indBand(room,timeStr){
  var asleep=indAsleep(room,timeStr);
  if(asleep)return room.sleep&&room.sleep.on?{lo:room.sleep.lo,hi:room.sleep.hi,sleep:true}:null;
  return room.day&&room.day.on?{lo:room.day.lo,hi:room.day.hi,sleep:false}:null;
}
function indHas(room,k){return!!(room.eq&&room.eq[k]);}
// The setting to suggest: a degree inside your limit (half a degree above the lower one for heat)
function indCoolRec(b){return Math.round(b.hi-1);}
function indHeatRec(b){return Math.round(b.lo+1);}
// Where cooling holds the room: your usual setting if you've given one, else the suggestion,
// plus however far the unit falls behind on hot afternoons (learned from readings with it on)
function indCoolHold(room,m,b,out){var t=room.acSet!=null?room.acSet:indCoolRec(b);return t+(m.lag||0)*Math.max(0,out-28);}
function indHeatHold(room,b){return room.heatSet!=null?room.heatSet:indHeatRec(b);}
function indCanCool(room){return indHas(room,"rcac")||indHas(room,"portable");}
function indHeaters(room){
  var h=[];
  if(indHas(room,"rcac"))h.push("rcac");
  if(indHas(room,"portable")&&indHas(room,"portableHeat"))h.push("portableHeat");
  if(indHas(room,"heater"))h.push("heater");
  if(indHas(room,"wood"))h.push("wood");
  if(indHas(room,"fire"))h.push("fire");
  return h;
}
// Whether the windows can sensibly be open this hour, and why not. A cool change usually comes with
// wind or a shower, so when you're up and it's cooler outside after a hot day (big), gusts below 80 km/h and light
// showers don't rule it out: the advice says to open the sheltered side instead.
function indWinOk(fc,aq,i,cooling,big){
  var H=fc.hourly,why=null,mm=(H.precipitation||[])[i]||0,code=(H.weather_code||[])[i]||0,gust=(H.wind_gusts_10m||[])[i]||0,wind=(H.wind_speed_10m||[])[i]||0;
  if(big?(mm>=2||code>=95):(mm>=0.2||code>=51))why="rain";
  else if(big?(gust>=80||wind>=50):(gust>=60||wind>=40))why="wind";
  else if(cooling&&(H.dew_point_2m||[])[i]>20)why="humid";
  if(!why&&aq&&aq.hourly&&aq.hourly.us_aqi){
    var t=H.time[i],k=aq.hourly.time.indexOf(t);
    if(k>=0&&aq.hourly.us_aqi[k]>100)why="smoke";
  }
  return why;
}
function indPlan(room,fc,aq){
  var m=indModel(room),H=fc.hourly,T=H.temperature_2m,i0=fcNowIdx(fc);
  if(i0<0)return null;
  var S=indSunSeries(fc,m.face,fc.latitude!=null?fc.latitude:-35);
  var kC=1-Math.exp(-1/m.tau),kW=1-Math.exp(-1/m.tauW),N=Math.min(36,T.length-1-i0);
  // Where the room starts: a recent reading, carried forward as closed-up, or the closed-up model
  var R=m.a+m.b*indEma(T,i0,m.tau)+m.g*indEma(S,i0,m.tau)+(m.recent||0),from="model",last=(room.readings||[]).slice(-1)[0];
  // What's running now: the switches in "Right now", or before any are recorded, your latest reading
  var curSt=null,now=Date.now(),trk=indTracked(room)!=null,cur=indNow(room),curSet=null,curDev=null,th=m.th,F=null,G=0,carried=false,onH=0;
  var hts=indHeaters(room),old=last?(now-last.t)/3600000:99;
  if(old<3){R=last.tin;from="reading";curSt=last.st;F=th.F;curDev=last.dev;}
  if(trk){
    // Something that may have been forgotten isn't counted until you say it's still on
    var sure={};Object.keys(cur).forEach(function(k){if(!cur[k].ask)sure[k]=cur[k];});
    curSt=indMain(sure);var cs=cur[curSt];if(cs&&cs.ev){curSet=cs.ev.set!=null?cs.ev.set:null;curDev=cs.ev.dev;}
    onH=curSt==="heat"&&cs.since?(now-cs.since)/3600000:0;
    // Carry the last reading forward to now through whatever has been on since
    var sg=last&&old<=(curSt==="heat"&&indBurns(curDev)&&indLoads(indEvents(room),now,now).length>1?30:12)?indSegs(room,last.t,now):null,t0=Date.parse(H.time[i0]+":00Z")-(fc.utc_offset_seconds||0)*1000;
    if(sg&&!sg.unsure&&old>0.08){
      var at=function(A){return function(h){var x=i0+(last.t+h*3600000-t0)/3600000,k=Math.max(0,Math.min(A.length-2,Math.floor(x))),u=A[k],v=A[k+1];return u==null?v:v==null?u:u+(v-u)*Math.max(0,Math.min(1,x-k));};},oa=at(T),sa=at(S);
      sg.forEach(function(z){if(z.st==="cool"&&z.set==null)z.set=room.acSet!=null?room.acSet:22;if(z.st==="heat"&&z.dev==null)z.dev=hts[0];if(z.st==="heat"&&z.set==null&&!indBurns(z.dev))z.set=room.heatSet!=null?room.heatSet:21;});
      var rr=indRun(m,{kr:th.kr,cool:th.cool||IND_P0.cool,heat:function(d){return th.heat[d]||IND_P0[d]||2.5;},glow:th.glow,tauW:m.tauW,c:m.c},sg,last.tin,th.F!=null?th.F:last.tin,0,
        function(h){return m.a+m.b*oa(h)+m.g*sa(h)+(m.recent||0);},oa);
      R=rr.R;F=rr.F;if(th.glow)G=rr.G;from="reading";carried=old>0.5;
    }else if(old>=3&&cs&&cs.since&&now-cs.since>3600000){
      // No recent reading, but something's been on for a while
      if(curSt==="cool")R=Math.min(R,curSet!=null?curSet:room.acSet!=null?room.acSet:23);
      else if(curSt==="heat"&&!indBurns(curDev))R=Math.max(R,curSet!=null?curSet:room.heatSet!=null?room.heatSet:20);
      else if(curSt==="window")R=indEma(T,i0,m.tauW)+m.c;
    }
  }else if(curSt==="heat")onH=3;
  // Walls and furniture (F), any glow left from a fire (G), and how long the heating has been on
  var kr=th.kr,hDev=null;if(F==null)F=R;
  if(curSt==="heat")hDev=curDev||(hts.length===1?hts[0]:null);
  var hours=[],Rc=R,Fc=F,Gc=G,night=null,nightEnd=-1;
  var fade=th.glow?Math.exp(-1/th.glow):0,relax=1-Math.exp(-1/m.tau),soak=1-Math.exp(-1/IND_TF);
  // The room after an hour of cooling, or of heating with d: no faster than it has shown it can go
  function coolHour(R,F,eq,C,hold){return Math.min(C,th.cool?Math.max(hold,indStep(m,R,F,eq,-th.cool,kr,1)):hold);}
  function heatHour(R,F,eq,C,hold,d,n){
    var P=d&&th.heat[d];if(!P)return Math.max(C,hold);
    if(indBurns(d))P*=n<1?0.45:n<2?0.85:1;
    return Math.max(C,Math.min(hold,indStep(m,R,F,eq,P,kr,1)));
  }
  // Which heater a cold spell starting at hour s would use
  function pickFor(s,b){var n=0,mn=99;for(var j=s;j<=Math.min(N,s+14);j++){if(T[i0+j]==null)break;if(T[i0+j]<b.lo-2){n++;mn=Math.min(mn,T[i0+j]);}else if(n)break;}return indPickHeat(room,Math.max(1,n),mn,true);}      // fires are planned on their own (indoors-fire.js)
  // Does cooling or heating have to start now to have the room right when it's next needed? Only
  // asked once its speed is known. dir −1 cooling, 1 heating.
  function startNow(s,R0,dir,going){
    var P=dir<0?th.cool:null,hold,r=R0,f=F,g=G;
    for(var j=1;j<=6&&s+j<=N;j++){
      var ii=i0+s+j,o=T[ii];if(o==null)return false;
      var eq=m.a+m.b*o+m.g*S[ii]+(m.recent||0)*Math.exp(-(s+j)/12);
      r=indStep(m,r,f,eq,g,kr,1);f+=(eq-f)*relax;g*=fade;
      var b=indBand(room,H.time[ii]);if(!b||(dir<0?r<=b.hi+0.5:r>=b.lo-0.5))continue;
      if(asleepAt(ii)&&!asleepAt(ii-1)&&planNight(s+j,r,f).mode==="window")return false;   // the windows will do it
      var d=null;if(dir>0){d=pickFor(s+j,b);P=d&&th.heat[d];}
      if(!P)return false;
      hold=dir<0?indCoolHold(room,m,b,o):indHeatHold(room,b);
      var x=R0,y=F,n=0;
      while(n<5&&(dir<0?x>b.hi+0.1:x<b.lo-0.1)){
        var q=m.a+m.b*T[i0+s+Math.min(n,j)]+m.g*S[i0+s+Math.min(n,j)],c=indStep(m,x,y,q,0,kr,1);
        x=dir<0?coolHour(x,y,q,c,hold):heatHour(x,y,q,c,hold,d,n);y+=(x-y)*soak;n++;}
      return j<=n+(going?1:0)?(d||true):false;
    }
    return false;
  }
  function airOut(i,out,R,b){return out<=R-1.5&&hotDay(i,b);}
  // Nobody opens or shuts windows while asleep: at bedtime (or now, if it's already sleep
  // hours) the whole night is planned one way, windows open all night or shut all night.
  // If it's already sleep hours but you're up looking at this, the next two hours count as awake when
  // the room needs airing (settle, below).
  var settle=0,asleepAt=function(i){return i-i0>=settle&&indAsleep(room,H.time[i]);};
  // A hot day in the last 12 hours: the walls and ceiling are still giving off heat, so it's worth
  // opening up even when an aircon has the room itself inside its range
  function hotDay(i,b){var mx=-99;for(var j=Math.max(0,i-12);j<=i;j++)if(T[j]!=null&&T[j]>mx)mx=T[j];return mx>=Math.max(28,b.hi+4);}
  function planNight(s0,R0,F0){
    var e=s0;while(e+1<=N&&asleepAt(i0+e+1))e++;
    var mode="closed";
    if(room.win){
      var Rw=R0,Rcl=R0,fn=F0==null?F:F0,gn=G,costW=0,costC=0,ok=true,blocked=false,any=false,minW=99,maxC=-99,hrsOver=0,peakW=-99;
      for(var k=s0;k<=e;k++){
        var ii=i0+k,o=T[ii],b=indBand(room,H.time[ii]);if(o==null)break;
        if(indWinOk(fc,aq,ii,true))blocked=true;
        var eq=m.a+m.b*o+m.g*S[ii];
        Rw=Rw+(o+m.c-Rw)*kW;Rcl=indStep(m,Rcl,fn,eq,gn,kr,1);fn+=(eq-fn)*relax;gn*=fade;maxC=Math.max(maxC,Rcl);
        minW=Math.min(minW,Rw);
        if(b){
          any=true;
          var cf=function(x){return x>b.hi?x-b.hi:x<b.lo?b.lo-x:0;};
          costW+=cf(Rw);costC+=cf(Rcl);
          // A short warm spell after the windows open is fine: up to 1° over, for two hours at most,
          // before the cooler air outside brings the room down
          if(Rw>b.hi+0.2)hrsOver++;
          if(Rw>b.hi+1||Rw<b.lo-0.5)ok=false;
          peakW=Math.max(peakW,Rw-b.hi);
        }
      }
      var acNeeded=indCanCool(room)&&b&&maxC>b.hi+0.3;
      if(hrsOver>2)ok=false;
      // Nobody needs this room overnight: only worth it to let heat out, and not if it leaves the morning cold
      if(!any){var dr=room.day&&room.day.hi?room.day:IND_WHO;ok=(R0>dr.hi-1||maxC>dr.hi||hotDay(i0+s0,dr))&&minW>=dr.lo-0.5;}
      if(!blocked&&(ok||(costW<costC-0.3&&!acNeeded)))mode="window";
    }
    return{mode:mode,end:e};
  }
  // Switched off at hour s, would the room drift back past its range before morning (or within
  // the next 8 hours when awake)? If not, it's safe to switch off then.
  function wouldRebound(s0,R0,dir){
    var Rx=R0,fx=F,gx=G,lim=asleepAt(i0+s0)?16:8;
    for(var j=s0;j<=Math.min(N,s0+lim);j++){
      var ii=i0+j,o=T[ii];if(o==null)break;
      var eq=m.a+m.b*o+m.g*S[ii]+(m.recent||0)*Math.exp(-j/12),bb=indBand(room,H.time[ii]);
      Rx=indStep(m,Rx,fx,eq,gx,kr,1);fx+=(eq-fx)*relax;gx*=fade;
      if(bb){
        var capHi=Math.max(bb.hi,indCoolHold(room,m,bb,o)),capLo=Math.min(bb.lo,indHeatHold(room,bb));
        if(dir>0?Rx>capHi+0.2:Rx<capLo-0.2)return true;
      }
      if(j>s0&&asleepAt(i0+s0)&&!asleepAt(ii))break;   // morning: you're up and can act again
    }
    return false;
  }
  // The fire, if there is one: worked out first, as it's planned an evening at a time
  var oth=hts.filter(function(d){return!indBurns(d);}),fire0=curSt==="heat"&&indBurns(curDev||(hts.length===1?hts[0]:null)),ls0=trk?indLoads(indEvents(room),now,now):[];
  if(fire0&&!ls0.length)ls0=[{h:0}];
  var fp=indFirePlan(room,{m:m,T:T,S:S,H:H,i0:i0,N:N,R:R,F:F,G:G,live:fire0,lit:-Math.max(onH,0),loads:fire0?ls0:[],others:oth.length>0,fc:fc,asleep:function(i){return indAsleep(room,H.time[i]);}});
  var fireAt=-99;
  for(var s=0;s<=N;s++){
    var i=i0+s,out=T[i];if(out==null)break;
    if(fp){G=fp.X[s]||0;Gc=fp.X0[s]||0;}
    var band=indBand(room,H.time[i]),aim=band;
    if(!aim)for(var j=1;j<=6&&i+j<T.length;j++){aim=indBand(room,H.time[i+j]);if(aim)break;}
    var eqm=m.a+m.b*out+m.g*S[i]+(m.recent||0)*Math.exp(-s/12);
    var C=indStep(m,R,F,eqm,G,kr,1),W=R+(out+m.c-R)*kW,act="closed",note=null;
    var prevAct=hours.length?hours[hours.length-1].act:(curSt==="cool"||curSt==="heat"||(trk&&curSt==="window")?curSt:null),asleep=asleepAt(i);
    if(prevAct==="heat"&&(hours.length?indBurns(hours[hours.length-1].dev):fire0))prevAct=null;
    if(prevAct!=="cool")curSet=null;   // its present setting lasts until it's next switched off
    var Rc0=Rc;Rc=indStep(m,Rc,Fc,eqm,Gc,kr,1);Fc+=(eqm-Fc)*relax;Gc*=fade;
    // While the fire's warming the room nothing else is needed, and the windows stay shut for the night
    // (nor is the aircon wanted if the fire has left it a bit warm: on a night like that it soon cools down)
    if(fp&&G>0.3)fireAt=s;
    if(fp&&(G>0.3||s-fireAt<=8&&out<R-4&&R>(aim?aim.hi:23)-1)){
      if(asleep&&s>nightEnd){nightEnd=s;while(nightEnd+1<=N&&asleepAt(i0+nightEnd+1))nightEnd++;night={mode:"closed",end:nightEnd};}
      var fd=!!fp.fed[s];
      hours.push({i:i,t:H.time[i],out:out,R:R,Rn:C,Rc:Rc,Rc0:Rc0,band:band,act:fd?"heat":"closed",note:null,sun:S[i],asleep:asleep,fan:false,dev:fd?fp.dev:null,ember:!fd,hot:false,care:null});
      F+=fd?(C-F)*soak:(eqm-F)*relax;onH=0;R=C;continue;
    }
    if(asleep&&s>nightEnd){
      night=planNight(s,R);nightEnd=night.end;
      // Never swap a running aircon for air that's warmer than the room
      if(night.mode==="window"&&prevAct==="cool"&&out>R-0.5)night.mode="closed";
      var ref=aim||(room.day&&room.day.hi?room.day:IND_WHO);   // a living area nobody needs until morning is still worth airing
      if(s===0&&room.win&&night.mode==="closed"&&out<=R-1.5&&(R>ref.hi+0.3||hotDay(i,ref))&&!indWinOk(fc,aq,i,true,airOut(i,out,R,ref))){
        settle=2;nightEnd=-1;asleep=false;}
    }
    if(!asleep)night=null;
    if(s<settle&&!aim)aim=ref;
    if(night){
      if(night.mode==="window"){act="window";}
    }else if(room.win&&aim){
      var cost=function(x){var d=x>aim.hi?x-aim.hi:x<aim.lo?aim.lo-x:0;return d+0.05*Math.abs(x-(aim.lo+aim.hi)/2);};
      var why=indWinOk(fc,aq,i,W<C,airOut(i,out,R,aim));
      // After a hot day, open up as soon as it's properly cooler outside, down to a little above your lower limit
      var flush=out<=R-1.5&&W>=aim.lo+1.5&&hotDay(i,aim);
      // Once the windows are open they stay open through a lull, unless shutting is clearly better
      var keepOpen=prevAct==="window"&&cost(W)<=cost(C)+0.4;
      // An open window only helps when it's cooler outside, or when the room is too cold and it's warmer out.
      // (A shut room in the sun can warm up faster than one with a window open to hotter air, but that's a
      // reason to shut the blinds or run the aircon, not to open up.)
      var airs=out<=R-(prevAct==="window"?-0.3:0.5)||(out>R&&R<aim.lo&&W<=aim.hi);
      if(out<R&&R<=aim.lo+0.5)airs=false;                            // never let cold air into a room that's already cold
      // With the aircon running, outside has to be cool enough to take over from it
      if(prevAct==="cool"&&R>aim.lo)airs=out<=R-1&&(out+m.c<=aim.hi||flush&&W<=aim.hi+0.3);
      if(airs&&(cost(W)<cost(C)-0.05||flush||(keepOpen&&!why))){if(why)note=why;else act="window";}
    }
    var Rn=act==="window"?W:C;
    if(night&&night.mode==="window"){hours.push({i:i,t:H.time[i],out:out,R:R,Rn:Rn,Rc:Rc,Rc0:Rc0,band:band,act:act,note:note,sun:S[i],asleep:true,
      fan:!!(band&&indHas(room,"fan")&&Rn>band.hi+0.2&&out<Rn)});F+=(Rn-F)*soak;G*=fade;onH=0;R=Rn;continue;}
    // What's left for the equipment, in hours someone needs the room
    // Once on, it stays on while the room would drift past your limit with it off. A room that's
    // already cool doesn't mean it's time to switch off; the unit's own thermostat idles it.
    if(band&&prevAct==="cool"&&act!=="window"&&indCanCool(room)&&wouldRebound(s,R,1)){act="cool";Rn=coolHour(R,F,eqm,C,curSet!=null?curSet+(m.lag||0)*Math.max(0,out-28):indCoolHold(room,m,band,out));}
    else if(band&&prevAct==="heat"&&act!=="window"&&oth.length&&wouldRebound(s,R,-1)){act="heat";Rn=heatHour(R,F,eqm,C,indHeatHold(room,band),hDev=hDev||pickFor(s,band)||oth[0],onH);}
    // Windows open and cooling the room: keep them open (with the fan, if there is one) unless the
    // room is well over your limit, outside isn't cool enough to fix that, and there's an aircon to run instead
    else if(band&&act==="window"&&(Rn<=band.hi+2||out+m.c<=band.hi||!indCanCool(room))){}
    else if(band&&Rn>Math.max(band.hi,indCanCool(room)?indCoolHold(room,m,band,out):band.hi)+0.3){
      if(act==="window")Rn=C;
      var dp=(H.dew_point_2m||[])[i];
      var muggy=dp!=null&&dp>=18,canFan=indHas(room,"fan")&&!muggy&&Rn<=band.hi+2;
      if(canFan&&(room.fanFirst!==false||!indCanCool(room))){act="fan";}
      else if(indCanCool(room)){act="cool";Rn=coolHour(R,F,eqm,C,indCoolHold(room,m,band,out));}
      else if(indHas(room,"evap")&&dp!=null&&dp<15){act="evap";Rn=Math.max(band.hi-1,Rn-5);}
      else if(indHas(room,"fan")&&Rn<=band.hi+2.5){act="fan";}
      else act="hot";
    }else if(band&&Rn<band.lo-0.3){
      if(prevAct!=="heat")hDev=pickFor(s,band);
      act=hDev?"heat":"cold";
      if(act==="heat"){Rn=heatHour(R,F,eqm,C,indHeatHold(room,band),hDev,onH);}
    }
    // Not needed yet, but it will be, and this is how long it takes
    if(act==="closed"&&!asleep){
      var nb=null;for(var nj=1;nj<=6&&i+nj<T.length&&!nb;nj++)nb=indBand(room,H.time[i+nj]);
      if(nb&&th.cool&&indCanCool(room)&&startNow(s,R,-1,prevAct==="cool")){act="cool";Rn=coolHour(R,F,eqm,C,indCoolHold(room,m,nb,out));}
      else{var hd=nb&&oth.length?startNow(s,R,1,prevAct==="heat"):false;
        if(hd){act="heat";if(prevAct!=="heat")hDev=hd;Rn=heatHour(R,F,eqm,C,indHeatHold(room,nb),hDev,onH);}}
    }
    var fanToo=act==="window"&&band&&indHas(room,"fan")&&Rn>band.hi+0.2&&out<Rn;
    hours.push({i:i,t:H.time[i],out:out,R:R,Rn:Rn,Rc:Rc,Rc0:Rc0,band:band,act:act,note:note,sun:S[i],asleep:asleep,fan:fanToo,
      dev:act==="heat"?hDev:null,noFire:act==="cold"&&fp?fp.why(s):"",hot:!!(aim&&hotDay(i,aim)),care:act==="window"&&out<R?indWinOk(fc,aq,i,true):null});
    if(act==="heat"){onH++;if(indBurns(hDev)&&th.glow)G=(th.heat[hDev]||0)*(1-Math.exp(-onH/0.75));}else{onH=0;G*=fade;}
    if(act==="closed"||act==="fan"||act==="hot"||act==="cold")F+=(eqm-F)*relax;else F+=(Rn-F)*soak;
    R=Rn;
  }
  return{m:m,hours:hours,from:from,last:last,curSt:curSt,curDev:curDev,carried:carried,trk:trk,cur:cur,fire:fp};
}
// Consecutive hours with the same action, as periods
function indPeriods(hours,act,gap){
  var p=[],cur=null,g=gap==null?2:gap;
  hours.forEach(function(h,k){
    if(h.act!==act)return;
    if(cur&&k-cur.e-1<=g)cur.e=k;else{cur={s:k,e:k};p.push(cur);}
  });
  return p;
}
// "3pm", "3pm tomorrow", "3pm Thu"; midnight belongs to the evening before it
function indHr(fc,i){
  var T=fc.hourly.time;i=Math.max(0,Math.min(T.length-1,i));
  var lab=fcHourLabel(fc,i),n=fcNowIdx(fc),d0=Date.parse(T[Math.max(0,n)].slice(0,10)),d=Date.parse(T[i].slice(0,10));
  var diff=Math.round((d-d0)/864e5)-(parseInt(T[i].slice(11,13),10)===0?1:0);
  if(diff<=0)return lab;
  if(diff===1)return lab+" tomorrow";
  return lab+" "+new Date(d-(parseInt(T[i].slice(11,13),10)===0?864e5:0)).toLocaleDateString("en-AU",{weekday:"short",timeZone:"UTC"});
}
function indDeg(c){return String(Math.round(toDisp(c))).replace("-","−")+"°";}
function indDeg2(d){return(useFahrenheit?Math.round(d*1.8):Math.round(d*10)/10)+"\u00B0";}
function indDeg1(c){return String(toDisp(c).toFixed(1)).replace("-","−")+unitSym();}
// When a wood heater or fireplace is worth lighting: only on days whose high stays under one limit, and only if the room
// would otherwise drop under another. Set per room; never set means 16° for both, and null (left blank) means no limit.
var IND_FIRE=16;
function indFireLim(room,k){return room[k]===undefined?IND_FIRE:room[k];}
// The high of the day an hour belongs to. The small hours count as the evening before, when the fire would be lit.
function indDayHigh(fc,i){
  var t=fc.hourly.time[i],d=t.slice(0,10),D=fc.daily||{},mx=null;
  if(+t.slice(11,13)<5)d=new Date(Date.parse(d)-864e5).toISOString().slice(0,10);
  var k=D.time?D.time.indexOf(d):-1;
  if(k>=0&&D.temperature_2m_max&&D.temperature_2m_max[k]!=null)return D.temperature_2m_max[k];
  fc.hourly.time.forEach(function(x,j){var v=fc.hourly.temperature_2m[j];if(x.slice(0,10)===d&&v!=null&&(mx===null||v>mx))mx=v;});
  return mx;
}
// Which heater to suggest for a cold spell: wood for long cold evenings and nights, reverse
// cycle for short top-ups, the open fire only when there's nothing else
function indPickHeat(room,hrs,minOut,noFire){
  var h=indHeaters(room).filter(function(d){return!noFire||!indBurns(d);});if(!h.length)return null;
  var long=hrs>=4&&minOut<12;
  if(long&&h.indexOf("wood")>=0)return"wood";
  if(h.indexOf("rcac")>=0)return"rcac";
  if(h.indexOf("portableHeat")>=0)return"portableHeat";
  if(h.indexOf("heater")>=0)return"heater";
  if(h.indexOf("wood")>=0)return"wood";
  return"fire";
}
function indAdvice(room,plan,fc){
  var H=plan.hours,out=[],addH=function(n,ms){return indHr(fc,Math.max(H[0].i,H[n].i-Math.round(ms)));};
  var seen={},cur=0,line=function(icon,head,body,col,short){
    var kind=icon+col;out.push({icon:icon,head:head,body:seen[kind]&&short!=null?short:body,col:col,k:cur});seen[kind]=1;};
  // Things that would happen while you're asleep are done with a timer, or before bed
  var midSleep=function(k){return k>0&&k<H.length&&H[k].asleep&&H[k-1].asleep;};
  var bedBefore=function(k){while(k>0&&H[k-1].asleep)k--;return k;};
  // Mostly daytime sleep, after a night shift?
  var isDay=function(hs){return hs.filter(function(h){var r=parseInt(h.t.slice(11,13),10);return r>=8&&r<18;}).length>hs.length/2;};
  // The plan stops at 36 hours, so something still running at the end has no known finish
  var cut=function(p){return p.e>=H.length-1;};
  var LATER=" That’s as far ahead as the plan looks, so check again closer to the time.";
  // Windows
  var wp=indPeriods(H,"window",0),wj=[];
  // A short break before opening up for the night is joined on: open once and leave them
  wp.forEach(function(p){var l=wj[wj.length-1];
    var gapOk=l&&p.s-l.e-1<=3&&H.slice(l.e+1,p.s).every(function(h){return!h.note&&h.band?h.out<=h.band.hi+1:!h.note;});
    if(l&&(p.s-l.e-1<=1&&H[p.s].asleep||gapOk))l.e=p.e;else wj.push({s:p.s,e:p.e});});
  var winOpen=!!(plan.trk&&plan.cur.window&&plan.cur.window.on),aimSoon=H.slice(0,7).some(function(h){return h.band;}),toldOff=false;
  var fanBit=function(p){
    var f=H.slice(p.s,p.e+1).filter(function(h){return h.fan;});if(!f.length)return"";
    var last=f[f.length-1],ov=f.some(function(h){return h.asleep;});
    return" Run the fan too"+(ov?" when you go to bed, and leave it on":"")+" until about "+indHr(fc,last.i+1)+": moving the cooler air through the room cools it faster than the window alone.";
  };
  wj.forEach(function(p){cur=p.s;
    var a=H[p.s],b=H[p.e],lo=Math.min.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.out;}));
    var T=fc.hourly.temperature_2m,was=Math.max.apply(null,[1,2,3].map(function(n){return T[a.i-n]==null?-99:T[a.i-n];}));
    // Outside has dropped 6° or more within three hours
    var chg=a.hot&&was-a.out>=6,acOn=p.s===0?plan.curSt==="cool":H[p.s-1].act==="cool";
    var leave=winOpen&&p.s===0;if(p.s===0&&acOn)toldOff=true;
    var cool=a.out<a.R,overnight=H.slice(p.s,p.e+1).some(function(h){return h.asleep;});
    if(overnight){
      var sl=H.slice(p.s,p.e+1),nap=sl.filter(function(h){return h.asleep;}),day=isDay(nap),rs=nap.map(function(h){return h.Rn;});
      var pkN=Math.max.apply(null,rs),loN=Math.min.apply(null,rs),pkC=Math.max.apply(null,nap.map(function(h){return h.Rc;})),limN=(nap.filter(function(h){return h.band;})[0]||{band:{hi:99}}).band.hi;
      var outs=nap.map(function(h){return h.out;}),oLo=Math.min.apply(null,outs),oHi=Math.max.apply(null,outs),rng=function(x,y){return indDeg(x)===indDeg(y)?"about "+indDeg(x):indDeg(x)+" to "+indDeg(y);};
      var start=p.s===0?"now":a.asleep?"at "+indHr(fc,a.i)+", when you go to bed":"from "+indHr(fc,a.i),end=indHr(fc,b.i+1),open=p.e+1>=H.length;
      line("🪟",(chg?"Cool change: ":"")+(leave?(acOn?"Turn the aircon off and leave the window open ":"Leave the window open ")+(b.asleep||!day?(day?"while you sleep":"overnight"):"until "+end)
          :(acOn?"Turn the aircon off and open a window ":"Open a window ")+start+(b.asleep||!day?(day?", and leave it open while you sleep":", and leave it open overnight"):", and leave it open until "+end)).replace(/^./,function(x){return chg?x.toLowerCase():x;}),
        "It’s "+rng(oLo,oHi)+" outside while you sleep, which "+(pkN>limN+0.2?"brings the room to "+rng(loN,pkN)+". That’s a little over your "+indDeg(limN)+" for a while.":"keeps the room at "+rng(loN,pkN)+".")
        +(pkC>limN+0.5&&pkC>pkN+0.7?" Shut, it would reach about "+indDeg(pkC)+".":"")
        +(acOn?" It also saves running the aircon.":"")+fanBit(p)
        +(open?"":b.asleep?" Close up when you get up, at "+end+".":day?(H[p.e+1].asleep?" Close up before bed.":""):" Close up by "+end+"."),"#2a8fb4");
    }else if(cool&&a.hot){
      // The cool change, or the evening after a hot day
      var when=p.s===0?" now":" from "+indHr(fc,a.i);
      var seg=H.slice(p.s,p.e+1),care=function(w){return seg.some(function(h){return h.care===w;});};
      line("🪟",(chg?"Cool change: ":"")+(leave?(acOn?"turn the aircon off and leave the window open":"leave the window open"):acOn?"turn the aircon off and open up":"open up").replace(/^./,function(c){return chg?c:c.toUpperCase();})+(leave?"":when)+" until "+indHr(fc,b.i+1),
        "It’s "+(p.s===0?"":"due to be ")+indDeg(a.out)+" outside"+(p.s===0?"":" then")+" and about "+indDeg(a.R)+" in this room"+(lo<a.out-1?", with outside dropping to "+indDeg(lo):"")+". The walls and ceiling hold heat from the day, so let it out while you can. One open window helps; more, on opposite sides of the house, cool it faster."
        +(care("wind")?" It’s gusty, so use the sheltered side and wedge the doors.":"")+(care("rain")?" There may be a shower, so keep to the side the rain isn’t blowing onto.":"")
        +fanBit(p)+" Close up by "+indHr(fc,b.i+1)+(H[p.e+1]&&H[p.e+1].asleep?", before you go to sleep.":"."),"#2a8fb4");
    }else
    line("🪟",(leave?(acOn&&cool?"Turn the aircon off and leave the window open":"Leave the window open"):acOn&&cool?"Turn the aircon off and open a window"+(p.s===0?" now":" from "+indHr(fc,a.i)):p.s===0?"Open a window now":"Open a window from "+indHr(fc,a.i))+" until "+indHr(fc,b.i+1),
      cool?"Outside drops to "+indDeg(lo)+", cooler than the room."+fanBit(p)+" Close up by "+indHr(fc,b.i+1)+" to keep the cool in."
          :"Outside is warmer than the room then — let it in, and close up again by "+indHr(fc,b.i+1)+".","#2a8fb4");
  });
  cur=0;
  // A window that's open but shouldn't be
  var winBack=wj.some(function(p){return p.s<=2;});
  if(winOpen&&aimSoon&&H[0].act!=="window"&&H[0].act!=="evap"&&!winBack){   // an evaporative cooler needs one open
    var hose=indHas(room,"portable")&&!indHas(room,"rcac")&&H[0].act==="cool";
    var wb=indWinOk(fc,null,H[0].i,true);
    line("🪟","Close the window now"+(hose?", apart from the gap for the hose":""),
      H[0].act==="cool"?"Otherwise the aircon is cooling the outdoors.":H[0].act==="heat"?"Otherwise the heating is warming the outdoors."
      :H[0].out>H[0].R+0.5?"It’s "+indDeg(H[0].out)+" outside, warmer than the room.":wb==="rain"?"There’s rain about.":wb==="wind"?"It’s too windy to leave it open."
      :"It’s "+indDeg(H[0].out)+" outside, and left open the room would get cooler than you want.","#7a7000");
  }
  // Something running that isn't needed any more
  if(plan.trk&&!toldOff&&(plan.curSt==="cool"||plan.curSt==="heat")&&H[0].act!==plan.curSt&&!(plan.fire&&plan.fire.live&&(plan.fire.end<=0.5||H[0].band&&H[0].R<H[0].band.lo+0.5))){
    var again=null;for(var ag=0;ag<H.length&&again==null;ag++)if(H[ag].act===plan.curSt)again=ag;
    var fire=plan.curSt==="heat"&&indBurns(plan.curDev);
    if(again==null||again>1)line(plan.curSt==="cool"?"❄️":"🔥",fire?"You can let the fire burn down":"You can turn the "+(plan.curSt==="cool"?"aircon":"heating")+" off now",
      !aimSoon?"Nobody needs this room for the next few hours.":plan.curSt==="heat"&&H[0].band&&H[0].R>H[0].band.hi?"The room’s about "+indDeg(H[0].R)+", already over your "+indDeg(H[0].band.hi)+".":"The room’s about "+indDeg(H[0].R)+", and should stay in your range without it"+(again!=null?" until about "+indHr(fc,H[again].i):"")+(H[0].act==="fan"?", with the fan on":"")+".",plan.curSt==="cool"?"#2a7fb4":"#b05010");
  }
  // Shut when it's hotter outside, if the windows aren't the advice right now
  if(room.win&&(!winOpen||winBack)&&H[0].act!=="window"&&H[0].out>H[0].R+1&&H[0].band){
    var k=0;while(k<H.length&&H[k].out>H[k].R&&H[k].act!=="window")k++;
    line("🚪","Keep the windows and blinds shut"+(k<H.length?" until "+indHr(fc,H[Math.min(k,H.length-1)].i):""),"It’s "+indDeg(H[0].out)+" outside, warmer than the room.","#7a7000");
  }
  // Windows wanted but the weather said no
  var blocked=H.filter(function(h){return h.note;});
  if(blocked.length&&!indPeriods(H,"window",0).some(function(p){return p.s<=H.indexOf(blocked[0])+3;})){cur=H.indexOf(blocked[0]);
    var w={rain:"it’s due to rain",wind:"it’s too windy",humid:"the outside air is humid",smoke:"the air quality is poor"}[blocked[0].note];
    line("🪟","Opening up would help from "+indHr(fc,blocked[0].i)+", but "+w,"Keep the house shut then.","#7a7000");
  }
  // Blinds: when sun on the windows would push the room over its limit
  if(plan.m.face!=="shade"&&plan.m.g>0.5){
    var sunny=H.map(function(h,k){return k;}).filter(function(k){var h=H[k];return h.out>=18&&plan.m.g*h.sun>=1&&h.Rc>((h.band||room.day||{}).hi||25)-1.5;});
    if(sunny.length){
      var s0=sunny[0],s1=s0;while(sunny.indexOf(s1+1)>=0)s1++;
      // Asleep when the sun arrives: close them before bed
      var bk=Math.max(0,s0-1),bb0=H[bk].asleep?bedBefore(bk):bk,bl;cur=bb0;
      bl=bb0===0?" now, and leave them closed until ":H[bk].asleep?" before bed at "+indHr(fc,H[bb0].i)+", and leave them closed until ":" from "+indHr(fc,H[bb0].i)+" to ";
      var pkSun=Math.max.apply(null,H.slice(s0,s1+1).map(function(h){return plan.m.g*h.sun;}));
      line("\uD83E\uDE9F","Close the blinds"+(plan.m.face==="unsure"?"":" on the "+IND_FACE[plan.m.face].toLowerCase()+" windows")+bl+indHr(fc,H[s1].i+1),
        "Sun on them adds up to about "+indDeg2(pkSun)+" to the room. Outside blinds or awnings stop most of it; inside blinds about half.","#b07a10");
    }
  }
  var timerOff=function(p,what,heat){
    var off=p.e+1;if(!midSleep(off))return"";
    var from=midSleep(p.s)?p.s:bedBefore(off),n=off-from,at=indHr(fc,H[p.e].i+1);
    if(n<1)return"";
    return(from===p.s?" Set "+what+" timer to run for "+n+" hour"+(n>1?"s":"")+", until "+at+".":" At bedtime ("+indHr(fc,H[from].i)+"), set "+what+" timer to turn off in "+n+" hour"+(n>1?"s":"")+", at "+at+".")
      +(heat?" The room holds its warmth well enough from then until you get up.":" By then it’s cool enough outside that the room won’t warm back up.");};
  // The limits this spell is for: its own, or the next ones when it starts early
  var firstBand=function(p){for(var k=p.s;k<H.length;k++)if(H[k].band)return H[k].band;return room.sleep&&room.sleep.on?room.sleep:room.day;};
  // When the room gets there, going by how fast it has changed before
  var reach=function(p,dir,lim,known){
    if(!known||(dir<0?H[p.s].R<=lim+0.5:H[p.s].R>=lim-0.5))return"";
    for(var k=p.s;k<=Math.min(H.length-1,p.e+(dir>0?3:0));k++)if(dir<0?H[k].Rn<=lim+0.3:H[k].Rn>=lim-0.3)return" Going by your earlier readings, it should get to "+indDeg(lim)+" by about "+indHr(fc,H[k].i+1)+".";
    return" Going by your earlier readings, it won\u2019t quite get to "+indDeg(lim)+": expect about "+indDeg(dir<0?Math.min.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.Rn;})):Math.max.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.Rn;})))+".";};
  // Cooling
  indPeriods(H,"cool").forEach(function(p){cur=p.s;
    var lead=p.s>0&&H[p.s-1].act==="closed"&&!H[p.s-1].asleep&&!plan.m.th.cool;
    var seg=H.slice(p.s,p.e+1),pk=Math.max.apply(null,seg.map(function(h){return h.Rc;})),bd=firstBand(p),lim=bd.hi;
    var nm=indHas(room,"rcac")?"air conditioner":"portable air conditioner";
    var afterFan=p.s>0&&H[p.s-1].act==="fan";
    var why="Without it the room would "+(indDeg(pk)===indDeg(lim)?"go just over your ":"reach about "+indDeg(pk)+", over your ")+indDeg(lim)+(bd.sleep?" for sleeping":"")+(afterFan?", too warm for the fan alone":"")+".";
    var slB=seg.filter(function(h){return h.band&&h.band.sleep;})[0],recS=slB?indCoolRec(slB.band):null;
    var recC=indCoolRec(bd),setTxt=room.acSet==null?(recS!=null&&recS!==recC&&!bd.sleep?" Set it to "+indDeg(recC)+", then "+indDeg(recS)+" at bedtime.":" Set it to "+indDeg(recC)+"."):room.acSet>lim?" Your usual "+indDeg(room.acSet)+" is above that, so set it to "+indDeg(recC)+".":"";
    var nowSet=p.s===0&&plan.trk&&plan.curSt==="cool"&&plan.cur.cool.ev?plan.cur.cool.ev.set:null,offAt=p.s===0&&plan.trk&&plan.curSt==="cool"&&plan.cur.cool.next&&!plan.cur.cool.next.on?plan.cur.cool.next.t:null;
    if(nowSet!=null)setTxt=nowSet>lim?" It’s set to "+indDeg(nowSet)+", so turn it down to "+indDeg(recC)+".":"";
    var lagMax=Math.max.apply(null,seg.map(function(h){return h.Rn-(room.acSet!=null?room.acSet:recC);}));
    if((nowSet!=null?nowSet:room.acSet)==null||(nowSet!=null?nowSet:room.acSet)<=lim)setTxt+=cut(p)?"":reach(p,-1,lim,plan.m.th.cool);
    var tmr=midSleep(p.s),bd0=tmr?bedBefore(p.s):0,fin=indHr(fc,H[p.e].i+1);
    if(lagMax>=0.8&&!plan.m.th.cool&&!cut(p))setTxt+=" On the hottest afternoons it can’t quite keep up: expect about "+indDeg(Math.max.apply(null,seg.map(function(h){return h.Rn;})))+".";
    if(p.s===0&&plan.curSt==="cool"){
      var tOff=H.slice(0,p.e+1).reduce(function(a,h){return Math.max(a,h.out);},-99);
      line("❄️","Keep the "+nm+" on"+(cut(p)?"":" until "+fin),
        "It’s brought the room to "+indDeg(H[0].R)+", but outside "+(H[0].out>=H[0].R?"is still "+indDeg(H[0].out):"stays warm")+(tOff>H[0].out+0.5?", peaking at "+indDeg(tOff):"")+". Switched off now, the room would climb back to about "+indDeg(pk)+"."
        +setTxt+(offAt!=null?" You’ve got it going off at "+indClock(offAt)+".":timerOff(p,"its")),"#2a7fb4","Keep it on: off now, the room would climb back to about "+indDeg(pk)+".");
      return;
    }
    var onAt=tmr?"Set the "+nm+"’s timer to come on at "+indHr(fc,H[p.s].i)+(cut(p)||!H[p.e+1].asleep?"":" and off at "+fin):null;
    line("❄️",onAt||"Run the "+nm+" from "+(p.s===0?"now":lead?addH(p.s,1):indHr(fc,H[p.s].i))+(cut(p)?"":" to "+fin),
      why+(tmr?(bd0>0?" Set it before you go to bed at "+indHr(fc,H[bd0].i)+".":" Set it before you go back to sleep."):"")+setTxt+(lead&&!onAt?" Starting an hour early lets it pre-cool, which uses less power than catching up.":"")+(tmr?"":timerOff(p,"its"))
      +(cut(p)&&p.s>12?LATER:"")+(indHas(room,"portable")&&!indHas(room,"rcac")?" Seal the window around the vent hose and keep the door shut.":""),"#2a7fb4",why);
  });
  indPeriods(H,"evap").forEach(function(p){cur=p.s;
    line("💧","Evaporative cooler from "+(p.s===0?"now":indHr(fc,H[p.s].i))+" to "+indHr(fc,H[p.e].i+1),"The air is dry enough for it to work well. Leave a window or door open a little so it can push air through.","#2a7fb4");
  });
  indPeriods(H,"fan").forEach(function(p){cur=p.s;
    var next=H[p.e+1],toAC=next&&next.act==="cool",nm=indHas(room,"rcac")?"air conditioner":"portable air conditioner";
    line("🌀","Fan on from "+(p.s===0?"now":indHr(fc,H[p.s].i))+" to "+indHr(fc,H[p.e].i+1)+(toAC?", then the "+nm:""),
      "The room runs a little over your limit, about "+indDeg(Math.max.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.Rn;})))+". Moving air makes that comfortable without the cost of cooling."
      +(toAC?" After that it gets too warm for a fan alone, so switch to the "+nm+" and close up.":""),"#2a7fb4");
  });
  indPeriods(H,"hot").forEach(function(p){cur=p.s;
    line("🥵","Too warm from "+indHr(fc,H[p.s].i)+" to "+indHr(fc,H[p.e].i+1),"The room is heading for about "+indDeg(Math.max.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.Rn;})))+", and there’s no cooling set up for it. Keep blinds shut during the day.","#b05010");
  });
  // Heating
  if(plan.fire)indFireAdvice(room,plan,fc,function(k,icon,head,body,col){cur=k;line(icon,head,body,col);});
  indPeriods(H.map(function(h){return h.act==="heat"&&indBurns(h.dev)?{act:"fire"}:h;}),"heat",4).forEach(function(p){cur=p.s;
    var seg=H.slice(p.s,p.e+1),lowR=Math.min.apply(null,seg.map(function(h){return h.Rc;})),minOut=Math.min.apply(null,seg.map(function(h){return h.out;}));
    var bd=firstBand(p),th=plan.m.th,dev=(p.s===0&&plan.curSt==="heat"&&plan.curDev&&indHeaters(room).indexOf(plan.curDev)>=0?plan.curDev:null)||(seg[0].dev||indPickHeat(room,seg.length,minOut)),E=IND_EQ[dev],lim=bd.lo,start=p.s===0?"now":addH(p.s,indHeatLead(plan,p.s));
    if(p.s===0&&plan.curSt==="heat"){
      line(E.e||"🔥","Keep the heating going until "+indHr(fc,H[p.e].i+1),
        "The room’s at "+indDeg(H[0].R)+" with it on. Off now, it would "+(indDeg(lowR)===indDeg(lim)?"drop just under your ":"drop to about "+indDeg(lowR)+", under your ")+indDeg(lim)+(bd.sleep?" for sleeping":"")+"."+(cut(p)||(room.heatSet!=null&&room.heatSet<lim&&!indBurns(dev))?"":reach(p,1,lim,th.heat[dev]))+(dev==="wood"||dev==="fire"?(midSleep(p.e+1)?" Load it so it burns down around "+indHr(fc,H[p.e].i+1)+"; the room holds its warmth from then until you get up.":""):timerOff(p,"its",true)),"#b05010");
      return;
    }
    var head,body="Without it the room would "+(indDeg(lowR)===indDeg(lim)?"drop just under your ":"drop to about "+indDeg(lowR)+", under your ")+indDeg(lim)+(bd.sleep?" for sleeping":"")+"."+(cut(p)||(room.heatSet!=null&&room.heatSet<lim&&!indBurns(dev))?"":reach(p,1,lim,th.heat[dev]));
    {var nm=dev==="rcac"?"Air conditioner on heat":dev==="portableHeat"?"Portable unit on heat":"Heater";
      var recH=indHeatRec(bd);
      body+=room.heatSet==null?" Set it to "+indDeg(recH)+".":room.heatSet<lim?" Your usual "+indDeg(room.heatSet)+" is below that, so set it to "+indDeg(recH)+".":"";
      head=midSleep(p.s)?nm+": set its timer to come on at "+indHr(fc,H[p.s].i)+(cut(p)||!H[p.e+1].asleep?"":" and off at "+indHr(fc,H[p.e].i+1)):nm+" from "+start+(cut(p)?"":" to "+indHr(fc,H[p.e].i+1));
      body+=timerOff(p,"its",true);
      if(dev==="rcac"&&indHas(room,"wood")&&seg.length<4)body+=" Reverse cycle suits a short top-up like this; for a long cold evening the wood heater is better value.";}
    line(E.e||"🔥",head,body,"#b05010","Without it the room would drop to about "+indDeg(lowR)+".");
  });
  indPeriods(H,"cold").forEach(function(p){cur=p.s;
    var no=H[p.s].noFire,lowC=indDeg(Math.min.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.Rn;}))),nap=H[p.s].asleep;
    if(no){
      line("🛏️","A bit cool "+(p.s===0?"until ":"from "+indHr(fc,H[p.s].i)+" to ")+indHr(fc,H[p.e].i+1),
        "The room gets down to about "+lowC+". "+(no==="time"?"It’s earlier in the day than you’d light the fire.":no==="choice"?"You’ve chosen to let the fire burn down.":no==="out"?"The fire will have gone out by then.":no==="late"?"It’s too late in the evening for a fire to be worth lighting.":no==="day"?"The day’s high is "+indDeg(indDayHigh(fc,H[p.s].i))+", so it’s not fire weather by your "+indDeg(indFireLim(room,"fireMax"))+" limit.":"The room should stay above the "+indDeg(indFireLim(room,"fireIn"))+" you’ve set for lighting the fire.")
        +(nap?" An extra blanket or two should do it.":" A jumper should do it."),"#2a6fb4");
      return;
    }
    line("🥶","Cold from "+indHr(fc,H[p.s].i)+" to "+indHr(fc,H[p.e].i+1),"The room is heading for about "+indDeg(Math.min.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.Rn;})))+", and there’s no heating set up for it. Extra layers and bedding.","#2a6fb4");
  });
  out.sort(function(x,y){return x.k-y.k;});
  out.forEach(function(o){o.head=o.head.replace(/from (\S+) (tomorrow|\w{3}) (to|until) (\S+) \2$/,"$2 from $1 $3 $4");});
  if(!out.length){
    var rs=H.filter(function(h){return h.band;}).map(function(h){return h.Rn;});
    line("✅","Nothing needed for the next "+Math.round(H.length)+" hours",rs.length?"The room should stay between "+indDeg(Math.min.apply(null,rs))+" and "+indDeg(Math.max.apply(null,rs))+", inside your range.":"No hours set for this room in that time.","#1a7a3a");
  }
  return out;
}

// Hours ahead of the cold that heating should start, until the room's own speed has been learned. 0 once it has, or for a
// fire lit at bedtime. The advice and the bar on the chart both use it, so they agree.
function indHeatLead(plan,k){
  var h=plan.hours[k];if(!k||!h.dev||h.asleep||indBurns(h.dev)||plan.m.th.heat[h.dev])return 0;
  var n=Math.min(k,Math.round(IND_EQ[h.dev].lead));
  for(var j=1;j<=n;j++)if(plan.hours[k-j].asleep)return j-1;
  return n;
}
// ── Chart: next 36 hours ───────────────────────────────────────────────────
var IND_ACT={window:{c:"#1f9bb8",e:"🪟",n:"Window open"},cool:{c:"#2a6fd0",e:"❄️",n:"Aircon on"},evap:{c:"#2aa0b0",e:"💧",n:"Evaporative cooler"},
  fan:{c:"#62a8d6",e:"🌀",n:"Fan on"},heat:{c:"#d06020",e:"🔥",n:"Heating on"},hot:{c:"#c03020",e:"🥵",n:"Too warm"},cold:{c:"#5060c0",e:"🥶",n:"Too cold"}};
// The chart: the last 24 hours (outside, and the readings you logged) and the next 36 (the plan).
// It scrolls sideways; it opens at "Now", with history to the left.
var IND_RCOL={closed:"#6a7f95",window:"#1f9bb8",cool:"#2a6fd0",heat:"#d06020"};
function indChart(plan,fc,room){
  var H=plan.hours;if(H.length<3)return"";
  var T=fc.hourly.temperature_2m,i0=H[0].i,PAST=Math.min(24,i0),P=[];
  for(var k=-PAST;k<0;k++){var t=fc.hourly.time[i0+k];if(T[i0+k]==null)continue;P.push({k:k,i:i0+k,t:t,out:T[i0+k],band:indBand(room,t),asleep:indAsleep(room,t)});}
  // Hours sit on their marks, and "now" part-way along (nf) from the hour that's begun, so readings, switches and the
  // hour labels all line up. For each hour, vr and vc are the room as that hour starts: R and Rc0. (Rn and Rc are an
  // hour later.) The first step starts now, not on the hour, so only the rest of it has happened by the next mark.
  var now=Date.now(),nf=Math.max(0,Math.min(0.98,(now-(Date.parse(H[0].t+":00Z")-(fc.utc_offset_seconds||0)*1000))/3600000));
  H.forEach(function(h,k){h.vr=k===1?H[0].R+(h.R-H[0].R)*(1-nf):h.R;h.vc=k===1?H[0].Rc0+(h.Rc0-H[0].Rc0)*(1-nf):h.Rc0;});
  var rd=(room.readings||[]).filter(function(r){return now-r.t<=PAST*3600000+1800000;})
    .map(function(r){return{h:nf+(r.t-now)/3600000,tin:r.tin,st:r.st,t:r.t};});
  var all=P.concat(H.map(function(h,k){return{k:k,i:h.i,t:h.t,out:h.out,band:h.band,asleep:h.asleep,f:h};}));
  var vals=[];all.forEach(function(h){vals.push(h.out);if(h.band)vals.push(h.band.lo,h.band.hi);if(h.f)vals.push(h.f.vr,h.f.vc);});
  rd.forEach(function(r){vals.push(r.tin);});
  var lo=Math.floor(Math.min.apply(null,vals))-1,hi=Math.ceil(Math.max.apply(null,vals))+1;
  var pxh=9,x0=16,n=H.length,Wp=x0+(PAST+n-1)*pxh+8,top=26,Ht=176,pb=30,yB=Ht-pb;
  var x=function(k){return x0+(k+PAST)*pxh;},y=function(v){return top+(yB-top)*(hi-v)/(hi-lo);};
  var s="<svg viewBox='0 0 "+Wp+" "+Ht+"' class='ind-chart' id='ind-chart' role='img' aria-label='Room temperature: the last 24 hours and the next 36'>";
  // nights, comfortable range, history tint
  all.forEach(function(h){if(h.asleep)s+="<rect x='"+x(h.k).toFixed(1)+"' y='"+top+"' width='"+(pxh+0.3)+"' height='"+(yB-top)+"' class='ind-night'/>";});
  all.forEach(function(h){if(h.band)s+="<rect x='"+x(h.k).toFixed(1)+"' y='"+y(h.band.hi).toFixed(1)+"' width='"+(pxh+0.3)+"' height='"+(y(h.band.lo)-y(h.band.hi)).toFixed(1)+"' class='ind-band'/>";});
  if(PAST)s+="<rect x='"+x0+"' y='"+top+"' width='"+(x(nf)-x0).toFixed(1)+"' height='"+(yB-top)+"' class='ind-past'/><text x='"+(x(nf)-4).toFixed(1)+"' y='"+(top+9)+"' class='tk' text-anchor='end'>Earlier</text>";
  for(var v=Math.ceil(lo/5)*5;v<=hi;v+=5)s+="<line x1='"+x0+"' x2='"+(Wp-8)+"' y1='"+y(v).toFixed(1)+"' y2='"+y(v).toFixed(1)+"' class='gl'/>";
  all.forEach(function(h){var hr=parseInt(h.t.slice(11,13),10);if(hr%6!==0)return;
    var lab=hr===0?new Date(Date.parse(h.t.slice(0,10))).toLocaleDateString("en-AU",{weekday:"short",timeZone:"UTC"}):fcHourLabel(fc,h.i);
    s+="<line x1='"+x(h.k).toFixed(1)+"' x2='"+x(h.k).toFixed(1)+"' y1='"+yB+"' y2='"+(yB+3)+"' class='gl'/><text x='"+x(h.k).toFixed(1)+"' y='"+(yB+13)+"' class='tk"+(hr===0?" day":"")+"' text-anchor='"+(x(h.k)>Wp-14?"end":"middle")+"'>"+lab+"</text>";});
  // what to do, along the top (future only)
  Object.keys(IND_ACT).forEach(function(a){var A=IND_ACT[a];
    indPeriods(H,a,a==="heat"?4:a==="window"?0:2).forEach(function(p){
      var xa=x(Math.max(nf,p.s-(a==="heat"?indHeatLead(plan,p.s):0))),xb=x(Math.min(n-1,p.e+1)),wd=xb-xa;if(wd<18){xa=Math.max(x(nf),(xa+xb)/2-9);wd=18;}
      s+="<rect x='"+xa.toFixed(1)+"' y='4' width='"+wd.toFixed(1)+"' height='16' rx='5' fill='"+A.c+"' opacity='0.92'/><text x='"+(xa+wd/2).toFixed(1)+"' y='15.5' class='ind-strip' text-anchor='middle'>"+A.e+(wd>=74?" "+A.n:"")+"</text>";});});
  // what was on, from the switches recorded
  var t0p=Math.max(now-PAST*3600000,indTracked(room)||Infinity),ps=t0p<now?indSegs(room,t0p,now):null;
  // one bar for as long as it was on, even if its setting was changed part-way
  if(ps)ps=ps.reduce(function(o,z){var p=o[o.length-1];if(p&&p.st===z.st)p.b=z.b;else o.push({a:z.a,b:z.b,st:z.st});return o;},[]);
  if(ps)ps.forEach(function(z){var A=IND_ACT[z.st];if(!A)return;
    var h0=nf+(t0p-now)/3600000,xa=x(h0+z.a),wd=Math.max(3,(z.b-z.a)*pxh-0.5);
    s+="<rect x='"+xa.toFixed(1)+"' y='4' width='"+wd.toFixed(1)+"' height='16' rx='"+Math.min(5,wd/2).toFixed(1)+"' fill='"+A.c+"' opacity='0.55' class='ind-was'/>"+(wd>=16?"<text x='"+(xa+wd/2).toFixed(1)+"' y='15.5' class='ind-strip' text-anchor='middle'>"+A.e+"</text>":"");});
  // outside, past and future
  s+="<path d='"+all.map(function(h,j){return(j?"L":"M")+x(h.k).toFixed(1)+" "+y(h.out).toFixed(1);}).join("")+"' class='ind-out'/>";
  var path=function(key,cls){return"<path d='"+H.map(function(h,k){return(k?"L":"M")+x(k||nf).toFixed(1)+" "+y(h[key]).toFixed(1);}).join("")+"' class='"+cls+"'/>";};
  s+=path("vc","ind-rc")+path("vr","ind-rn");
  // your readings, joined up, coloured by what was running
  if(rd.length){
    if(rd.length>1)s+="<path d='"+rd.map(function(r,j){return(j?"L":"M")+x(r.h).toFixed(1)+" "+y(r.tin).toFixed(1);}).join("")+"' class='ind-rdl'/>";
    rd.forEach(function(r){s+="<circle cx='"+x(r.h).toFixed(1)+"' cy='"+y(r.tin).toFixed(1)+"' r='3.6' fill='"+(IND_RCOL[r.st]||"#6a7f95")+"' class='ind-rd'/>";});
  }
  s+="<line x1='"+x(nf).toFixed(1)+"' x2='"+x(nf).toFixed(1)+"' y1='"+top+"' y2='"+yB+"' class='ind-nowl'/><text x='"+(x(nf)+3).toFixed(1)+"' y='"+(top+9)+"' class='tk now'>Now</text>";
  s+="<text x='"+(Wp-8)+"' y='"+(yB+26)+"' class='tk moon' text-anchor='end'>shaded = sleep hours</text>";
  s+="<g id='ind-cur' style='display:none'><line y1='"+top+"' y2='"+yB+"' class='ind-curl'/><circle r='3.5' class='ind-curd'/></g></svg>";
  // temperatures stay put on the left while the chart scrolls
  var ax="<svg viewBox='0 0 26 "+Ht+"' class='ind-axis' id='ind-axis'>";
  for(var v2=Math.ceil(lo/5)*5;v2<=hi;v2+=5)ax+="<text x='24' y='"+(y(v2)+3).toFixed(1)+"' class='tk' style='fill:var(--text-muted)' text-anchor='end'>"+indDeg(v2)+"</text>";
  ax+="</svg>";
  window._indChart={room:room,H:H,P:P,rd:rd,fc:fc,x0:x0,pxh:pxh,PAST:PAST,nf:nf,n:n,Wp:Wp,Ht:Ht,y:y};
  return"<div class='ind-sec'>Last 24 hours and next 36</div><div class='ind-read' id='ind-read'>Tap the chart to see any hour. Swipe right for the last 24 hours.</div>"
    +"<div class='ind-cwrap'>"+ax+"<div class='ind-scroll' id='ind-scroll'>"+s+"</div></div>"
    +"<div class='ind-key'><span><i class='k-rn'></i>Room, if you follow the advice</span><span><i class='k-rc'></i>Room, if you do nothing</span><span><i class='k-out'></i>Outside</span>"
    +"<span><i class='k-rd'></i>Your readings</span><span><i class='k-band'></i>Your comfortable range</span></div>";
}
// Size the chart to the screen, open it at "Now", and read off any hour that's tapped
function indChartBind(){
  var svg=document.getElementById("ind-chart"),sc=document.getElementById("ind-scroll"),ax=document.getElementById("ind-axis"),C=window._indChart;
  if(!svg||!sc||!C)return;
  var scale=1;
  function size(first){
    var wrap=sc.parentNode,vis=Math.max(200,wrap.clientWidth-30);scale=vis/(36*C.pxh+14);
    ax.setAttribute("width",(26*scale).toFixed(0));ax.setAttribute("height",(C.Ht*scale).toFixed(0));
    svg.setAttribute("width",(C.Wp*scale).toFixed(0));svg.setAttribute("height",(C.Ht*scale).toFixed(0));
    if(first)sc.scrollLeft=Math.max(0,(C.x0+(C.PAST-1.5)*C.pxh)*scale);
  }
  size(true);requestAnimationFrame(function(){size(true);});
  window.addEventListener("resize",function(){if(document.body.contains(svg))size(false);});
  function show(ev){
    var r=svg.getBoundingClientRect(),u=(ev.clientX-r.left)/scale;
    var k=Math.round((u-C.x0)/C.pxh)-C.PAST;k=Math.max(-C.PAST,Math.min(C.n-1,k));
    var g=document.getElementById("ind-cur"),gx=C.x0+((k||C.nf)+C.PAST)*C.pxh,txt,cy;
    if(k>=0){
      var h=C.H[k],A=IND_ACT[h.act];cy=C.y(h.vr);
      txt="<b>"+(k===0?"Now":indHr(C.fc,h.i))+"</b> · room <b>"+indDeg(h.vr)+"</b>"+(Math.abs(h.vr-h.vc)>=0.5?" ("+indDeg(h.vc)+" if you do nothing)":"")
        +" · outside "+indDeg(h.out)+(A?" · "+A.e+" "+A.n.toLowerCase():h.act==="closed"?" · shut":"")+(h.fan?" + 🌀 fan":"")+(h.asleep?" · 🌙":"");
    }else{
      var ph=null;C.P.forEach(function(q){if(q.k===k)ph=q;});
      var near=null;C.rd.forEach(function(q){if(Math.abs(q.h-k)<=0.75&&(!near||Math.abs(q.h-k)<Math.abs(near.h-k)))near=q;});
      cy=near?C.y(near.tin):ph?C.y(ph.out):null;
      var lab=ph?fcHourLabel(C.fc,ph.i)+(fcMin(ph.t)>placeMinNow(C.fc)?" yesterday":""):"";
      txt="<b>"+lab+"</b>"+(ph?" · outside "+indDeg(ph.out):"")
        +(near?" · you logged <b>"+indDeg1(near.tin)+"</b> at "+new Date(near.t).toLocaleTimeString("en-AU",{hour:"numeric",minute:"2-digit"}).replace(" ","")+" ("+((IND_ST[near.st]||"").toLowerCase()||"closed up")+")":"")+(function(){var tv=Date.now()+(k-C.nf)*3600000,tf=indTracked(C.room);if(tf==null||tv<tf)return"";var sa=indStateAt(indEvents(C.room),tv),mk=indMain(sa),A=IND_ACT[mk],sv=sa[mk]&&sa[mk].ev;return A?" · "+A.e+" "+A.n.toLowerCase()+(sv&&sv.set!=null?", set to "+indDeg(sv.set):""):"";})()+(ph&&ph.asleep?" · 🌙":"");
    }
    g.style.display="";var ln=g.querySelector("line"),c=g.querySelector("circle");
    ln.setAttribute("x1",gx);ln.setAttribute("x2",gx);c.setAttribute("cx",gx);
    if(cy!=null){c.setAttribute("cy",cy);c.style.display="";}else c.style.display="none";
    document.getElementById("ind-read").innerHTML=txt;
  }
  svg.addEventListener("click",show);
  svg.addEventListener("pointermove",function(e){if(e.pointerType==="mouse"&&e.buttons)show(e);});
}

// ── Popup ──────────────────────────────────────────────────────────────────
var IND_ST={closed:"Closed up",window:"Window open",cool:"Air con cooling",heat:"Heating on",evap:"Evaporative cooler",unsure:"Not sure"};
function openIndoors(){
  document.querySelector("#pop-ov .pop").classList.add("pop-wide");
  document.getElementById("pop-ttl").textContent="Indoors 🏠";
  document.getElementById("pop-ov").classList.add("open");
  indRender();
}
function indNightsChip(room){
  var n=room.nights||{on:false,from:480,to:900};
  return"<button class='ind-nights"+(n.on?" on":"")+"' onclick='indToggleNights()' aria-pressed='"+(n.on?"true":"false")+"'>"
    +"<span class='sw'><i></i></span><span><b>🌙 On nights</b> — "+(n.on?"also sleeping ":"sleeping ")+sleepFmt(n.from)+" – "+sleepFmt(n.to)+"</span></button>";
}
function indToggleNights(){
  var room=indRoom(indSelId());if(!room)return;
  room.nights=room.nights||{on:false,from:480,to:900};room.nights.on=!room.nights.on;
  indPut(room);indRender(room.nights.on?"Planning for day sleep from "+sleepFmt(room.nights.from)+" to "+sleepFmt(room.nights.to)+", as well as your usual sleep hours.":"Back to your usual sleep hours.");
}
function indRender(msg){
  var body=document.getElementById("pop-body"),rooms=indLoad(),id=indSelId();
  if(!rooms.length){indEdit(null);return;}
  var room=indRoom(id),tabs="<div class='ind-tabs'>"+rooms.map(function(r){return"<button class='ind-tab"+(r.id===id?" on":"")+"' onclick='indSetSel(\""+r.id+"\");indRender()'>"+indEsc(r.name)+"</button>";}).join("")
    +"<button class='ind-tab add' onclick='indEdit(null)' aria-label='Add a room'>+ Room</button></div>";
  body.innerHTML="<div class='washing-reason ind'>"+tabs+"<div class='ind-load'>Working out the next 36 hours…</div></div>";
  indForecast().then(function(r){
    if(document.getElementById("pop-ttl").textContent.indexOf("Indoors")!==0)return;
    var plan=indPlan(room,r.fc,r.aq);
    if(!plan||!plan.hours.length){body.innerHTML="<div class='washing-reason ind'>"+tabs+"<div class='ind-load'>The forecast doesn’t reach far enough ahead to plan.</div></div>";return;}
    var m=plan.m,adv=indAdvice(room,plan,r.fc),now=plan.hours[0],dmp={top:[],low:[]};
    try{dmp=indDamp(room,plan,r.fc,r.aq);}catch(e){console.warn("damp",e);}
    if(dmp.top.length+dmp.low.length&&adv.length===1&&adv[0].icon==="✅")adv[0].head=adv[0].head.replace("Nothing needed","No heating or cooling needed");
    if(adv.some(function(a){return a.head.indexOf("Close the window now")===0;}))dmp.top=dmp.top.filter(function(a){return!a.shut;});
    adv=dmp.top.concat(adv,dmp.low);
    var startTxt=plan.from==="reading"?(plan.carried?"worked out from your reading "+indAgo(plan.last.t):"measured "+indAgo(plan.last.t)):"estimated";
    var html="<div class='washing-reason ind'>"+tabs
      +(msg?"<div class='ind-msg'>"+msg+"</div>":"")
      +(room.sleep&&room.sleep.on?indNightsChip(room):"")
      +"<div class='ind-now'><div><div class='ind-now-v'>"+indDeg1(now.R)+"</div><div class='ind-now-s'>"+indEsc(room.name)+" now, "+startTxt+"</div>"+(dmp.s?dmpLine(dmp.s):"")+"</div>"
      +"<div class='ind-now-o'>"+indDeg1(now.out)+"<span>outside"+(r.src==="wu"?" (station)":r.home.home?"":" here")+"</span></div></div>"
      +indRightNow(room)
      +adv.map(function(a){return"<div class='ind-adv' style='border-color:"+hzRgba(a.col,0.45)+";background:"+hzRgba(a.col,0.08)+"'><div class='ind-adv-h' style='color:"+a.col+"'>"+a.icon+" "+a.head+"</div><div class='ind-adv-b'>"+a.body+"</div></div>";}).join("")
      +indChart(plan,r.fc,room)
      +"<div class='ind-sec'>Log a reading</div>"+indLogForm(room)
      +"<div class='ind-model'>"+indModelText(room,m,r.home,r)+indThermText(room,m)+"</div>"
      +"<div class='ind-actions'><button class='share-btn' onclick='indEdit(\""+room.id+"\")'>Edit room</button>"+((room.readings||[]).length||indTracked(room)!=null?"<button class='share-btn' onclick='indHistory(\""+room.id+"\")'>History ("+(room.readings||[]).length+" readings)</button>":"")+"</div>"
      +"</div>";
    body.innerHTML=html;indChartBind();
  }).catch(function(e){
    body.innerHTML="<div class='washing-reason ind'>"+tabs+"<div class='ind-load'>"+(e&&e.message==="nohome"?"Load your home or set it as your default location (⌂) first — Indoors uses its forecast.":"Couldn’t get the forecast for home. Try again in a few minutes.")+"</div></div>";
  });
}
function indEsc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];});}
function indAgo(t){var m=Math.round((Date.now()-t)/60000);return m<2?"just now":m<60?m+" min ago":Math.round(m/60)+" h ago";}
var IND_DEVN={rcac:"Aircon on heat",portableHeat:"Portable on heat",heater:"Electric or gas heater",wood:"Wood heater",fire:"Open fireplace"};
function indDevSel(hs,cur,attr){return"<select "+attr+">"+(cur?"":"<option value=''>Which one?</option>")+hs.map(function(d){return"<option value='"+d+"'"+(d===cur?" selected":"")+">"+IND_DEVN[d]+"</option>";}).join("")+"</select>";}
// Say which heater an older reading was with
function indSetDev(id,t,d){var room=indRoom(id);if(!room||!d)return;room.readings.forEach(function(x){if(x.t===t)x.dev=d;});indPut(room);showToast("Saved");}
function indLogForm(room){
  var on=indNow(room),had=Object.keys(on).filter(function(k){return on[k].on;}).map(function(k){return IND_KIND[k].n.toLowerCase()+" "+IND_KIND[k].on.toLowerCase();});
  return"<div class='ind-log'><div class='ind-row'><label for='ind-t'>Room temperature</label><input type='number' id='ind-t' step='0.1' inputmode='decimal'/><span class='unit'>"+unitSym()+"</span></div>"
    +"<div class='ind-row'><label for='ind-rh'>Humidity (optional)</label><input type='number' id='ind-rh' step='1' min='1' max='100' inputmode='numeric'/><span class='unit'>%</span></div>"
    +"<div class='ind-hint'>With the humidity, Indoors can tell when the room’s damp and the best way to dry it.</div>"
    +"<div class='ind-hint'>Saved with: "+(had.length?had.join(", "):"closed up, nothing on")+". If that’s not right, change it in Right now first. A reading when you switch something, and another an hour or so later, teach it the most.</div>"
    +"<button class='btn btn-p' style='width:100%' onclick='indLog()'>Save reading</button></div>";
}
// ── Right now ────────────────────────────────────────────────────────────────
// One button for each thing this room has. A tap switches it and saves the time; the panel under it then
// lets you correct the time, the setting or the heater, set a timer, or add the room's temperature.
function indClock(t){
  var d=new Date(t),n=new Date(),day=new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()),q=Math.round(day/864e5);
  return d.toLocaleTimeString("en-AU",{hour:"numeric",minute:"2-digit"}).replace(" ","").toLowerCase()+(q===0?"":q===-1?" yesterday":q===1?" tomorrow":" "+d.toLocaleDateString("en-AU",{weekday:"short",day:"numeric",month:"short"}));
}
function indLocal(t){var d=new Date(t-new Date(t).getTimezoneOffset()*60000);return d.toISOString().slice(0,16);}
function indKindName(room,k){var hs=indHeaters(room);return k==="heat"&&hs.length===1?(hs[0]==="wood"?"Wood heater":hs[0]==="fire"?"Fire":"Heating"):IND_KIND[k].n;}
function indRightNow(room){
  var ks=indKinds(room);if(!ks.length)return"";
  var on=indNow(room),tap=window._indTap&&window._indTap.room===room.id?window._indTap:null;
  var btns=ks.map(function(k){var x=on[k],K=IND_KIND[k],sub=x.since?(x.on?"since ":"")+indClock(x.since):"";
    if(x.on&&x.ev&&x.ev.set!=null&&(k==="cool"||k==="heat"))sub=indDeg(x.ev.set)+(sub?" · "+sub:"");
    if(x.next)sub+=(sub?"<br>":"")+(x.next.on?"on":"off")+" at "+indClock(x.next.t);
    return"<button class='ind-sw"+(x.on?" on":"")+"' data-k='"+k+"' role='switch' aria-checked='"+x.on+"' onclick='indTap(\""+k+"\")'><span class='ind-sw-e'>"+K.e+"</span><span class='ind-sw-t'><b>"+indKindName(room,k)+" "+(x.on?K.on:K.off).toLowerCase()+"</b>"+(sub?"<small>"+sub+"</small>":"")+"</span></button>";}).join("");
  var ask=ks.filter(function(k){return on[k].ask;}).map(function(k){var K=IND_KIND[k];
    return"<div class='ind-ask'>Is the "+indKindName(room,k).toLowerCase()+" still "+K.on.toLowerCase()+"? It’s been "+K.on.toLowerCase()+" since "+indClock(on[k].since)+"."
      +"<div class='ind-chips'><button onclick='indStill(\""+k+"\",true)'>Yes, still "+K.on.toLowerCase()+"</button><button onclick='indStill(\""+k+"\",false)'>No</button></div></div>";}).join("");
  return"<div class='ind-sec'>Right now</div><div class='ind-sws'>"+btns+"</div>"+ask+indFireRow(room,on)+indSetRow(room,on,tap)+(tap?indTapPanel(room,tap):"");
}
// Change the setting while it's running, such as turning it down for bed. Shown for as long as it's on.
function indCanSet(room,k,x){return!!(x&&x.on&&x.ev&&(k==="cool"||k==="heat"&&!indBurns(x.ev.dev||indHeaters(room)[0])));}
function indSetRow(room,on,tap){
  return["cool","heat"].filter(function(k){return indCanSet(room,k,on[k])&&!on[k].ask&&indKinds(room).indexOf(k)>=0;}).map(function(k){
    var x=on[k],nm=indKindName(room,k),low=nm.toLowerCase(),b=function(d,l,s){return"<button type='button' class='ind-step' aria-label='Turn the "+low+" "+l+"' onclick='indSetStep(\""+k+"\","+d+")'>"+s+"</button>";};
    return"<div class='ind-setrow'><span class='ind-setrow-n'>"+IND_KIND[k].e+" "+nm+" set to"+(!x.ev.id||tap&&tap.id===x.ev.id&&!tap.re?"":"<button type='button' class='ind-more' onclick='indTapAgain(\""+k+"\")'>Time and timer</button>")+"</span>"
      +"<span class='ind-stepper'>"+b(-1,"down","−")+"<b aria-live='polite'>"+(x.ev.set!=null?indDeg(x.ev.set):"—")+"</b>"+b(1,"up","+")+"</span></div>";}).join("");
}
function indSetStep(k,d){
  var room=indRoom(indSelId()),x=room&&indNow(room)[k];if(!indCanSet(room,k,x))return;
  var e=x.ev,now=Date.now(),was=e.set!=null?e.set:null,usual=k==="cool"?room.acSet:room.heatSet;
  var c=was==null?(usual!=null?usual:k==="cool"?24:20):useFahrenheit?Math.round(fromDisp(Math.round(toDisp(was))+d)*2)/2:Math.round(was)+d;
  if(c<10||c>32)return;
  // Several taps in a row are one change, and so is setting it just after it was switched on. Otherwise it's
  // saved as a change of its own, so the hours before keep the setting they had.
  // Only known from a reading so far: start keeping times
  if(!e.id)indSwitch(room,k,true,now,"g"+now.toString(36),{set:c,dev:e.dev,adj:1});
  else if(was==null||now-e.t<10*60000&&now>=e.t){
    e.set=c;e.m=now;
    var evs=indEvents(room).filter(function(q){return q.k===k&&q.t<=now&&q.id!==e.id;}),p=evs[evs.length-1];
    if(e.adj&&p&&p.on&&p.set===c){e.del=true;if(window._indTap&&window._indTap.id===e.id)window._indTap=null;}      // back where it was
  }else room.events.push(indEvNew(k,true,now,"g"+now.toString(36),{set:c,dev:e.dev,adj:1}));
  indPutEv(room);indRender();
}
// Open the panel again for something that's on, to fix when it went on or set a timer
function indTapAgain(k){
  var room=indRoom(indSelId()),x=room&&indNow(room)[k];if(!x||!x.on)return;
  if(window._indTap&&window._indTap.re&&window._indTap.k===k){indTapDone();return;}
  var e=indEvents(room).filter(function(q){return q.k===k&&q.on&&q.t<=Date.now()&&q.t>=x.since;})[0]||x.ev;
  window._indTap={room:room.id,id:e.id,g:e.g,re:1,k:k};indRender();
}
function indTapEv(room,tap){return(room.events||[]).filter(function(e){return e.id===tap.id&&!e.del;})[0]||null;}
function indTapPanel(room,tap){
  var e=indTapEv(room,tap);if(!e)return"";
  var K=IND_KIND[e.k],hs=indHeaters(room),word=(e.on?K.on:K.off).toLowerCase(),nm=e.load?(e.load==="big"?"Overnight load":"Wood added"):indKindName(room,e.k),nx=indNow(room)[e.k].next;
  var mins=Math.round((e.m0-e.t)/60000),chip=function(m,l){return"<button class='"+(!e.u&&mins===m?"on":"")+"' onclick='indTapAgo("+m+")'>"+l+"</button>";};
  var ago=!tap.re||Date.now()-e.m0<90*60000;
  var h="<div class='ind-tap'><div class='ind-tap-h'><b>"+(e.load?"🪵 "+nm:K.e+" "+nm+" "+word)+(e.u?"":" "+(Date.now()-e.t<90000?"now":(e.load?"at ":"from ")+indClock(e.t)))+"</b><button class='ind-x' onclick='indTapDone()'>Done</button></div>"
    +"<div class='ind-hint'>"+(e.u?"When did it go "+word+"? Leave it if you’re not sure.":"When was that?")+"</div><div class='ind-chips'>"+(ago?chip(0,tap.re?"When I tapped":"Now")+chip(15,"15 min "+(tap.re?"before":"ago"))+chip(30,"30 min "+(tap.re?"before":"ago"))+chip(60,"1 hour "+(tap.re?"before":"ago")):"")
    +"</div><div class='ind-row'><label for='ind-at'>Or choose</label><input type='datetime-local' id='ind-at' value='"+(e.u?"":indLocal(e.t))+"' max='"+indLocal(Date.now())+"' onchange='indTapAt(this.value)'/></div>";
  if(e.load)h+="<div class='ind-chips'><button class='"+(e.load==="norm"?"on":"")+"' onclick='indTapLoad(false)'>Normal load</button><button class='"+(e.load==="big"?"on":"")+"' onclick='indTapLoad(true)'>Overnight load</button></div>";
  else if(e.k==="heat"&&e.on&&hs.length>1)h+="<div class='ind-row'><label for='ind-tdev'>Which heating?</label>"+indDevSel(hs,e.dev||hs[0],"id='ind-tdev' onchange='indTapDev(this.value)'")+"</div>";
  if(e.k!=="window"&&e.k!=="wash"&&!(e.k==="heat"&&indBurns(e.dev||hs[0])))h+="<div class='ind-row'><label for='ind-tm'>Timer: goes "+(e.on?"off":"on")+" at</label><input type='time' id='ind-tm' value='"+(nx?indLocal(nx.t).slice(11):"")+"' onchange='indTapTimer(this.value)'/></div>";
  if(e.k==="dehum")h+="<div class='ind-row'><label for='ind-qrh'>Humidity now?</label><input type='number' id='ind-qrh' step='1' min='1' max='100' inputmode='numeric' placeholder='optional'/><span class='unit'>%</span></div>";
  h+="<div class='ind-row'><label for='ind-qt'>Room temperature now?</label><input type='number' id='ind-qt' step='0.1' inputmode='decimal' placeholder='optional'/><span class='unit'>"+unitSym()+"</span><button class='btn btn-p ind-qb' onclick='indLog(\"ind-qt\")'>Save</button></div>";
  h+="<div class='ind-chips'>"+(e.k==="window"&&indLoad().filter(function(r){return r.win;}).length>1?"<button onclick='indTapAll()'>Same in all rooms</button>":"")+dmpMoveBtn(room,e)+(tap.re?"":"<button onclick='indTapUndo()'>Undo</button>")+"</div></div>";
  return h;
}
// Keep the newest switches; ones that were removed go after a month, once every device has heard
function indPutEv(room){
  var cut=Date.now()-30*864e5;
  room.events=(room.events||[]).filter(function(e){return!e.del||e.m>cut;}).sort(function(a,b){return a.t-b.t||(a.id<b.id?-1:1);}).slice(-IND_EVMAX);
  indPut(room);
}
function indEvNew(k,on,t,g,x){var o={id:Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-3),k:k,on:on,t:t,m:Date.now(),m0:Date.now(),g:g};for(var q in x||{})if(x[q]!=null)o[q]=x[q];return o;}
function indEvDrop(room,f){(room.events||[]).forEach(function(e){if(!e.del&&f(e)){e.del=true;e.m=Date.now();}});}
// Switch k in this room; returns the new event
function indSwitch(room,k,on,t,g,x){
  var now=Date.now(),cur=indNow(room),last=(room.readings||[]).slice(-1)[0];
  room.events=room.events||[];
  // The first switch recorded: keep what the last reading said was on ("for the last hour or two")
  if(indTracked(room)==null)Object.keys(cur).forEach(function(q){if(cur[q].on)room.events.push(indEvNew(q,true,last.t-2*3600000,"start",{set:last.set,dev:last.dev}));});
  indEvDrop(room,function(e){return e.k===k&&e.t>now;});       // an old timer no longer applies
  var ev=indEvNew(k,on,t,g,x);room.events.push(ev);
  indClash(room,ev);
  return ev;
}
// A reverse-cycle unit can't heat and cool at once
function indClash(room,ev){
  if(!ev.on||(ev.k!=="cool"&&ev.k!=="heat"))return;
  var other=ev.k==="cool"?"heat":"cool",o=indNow(room)[other],both=function(d){return d==="rcac"||d==="portableHeat";};
  if(!o||!o.on||!both(ev.k==="heat"?ev.dev:(o.ev||{}).dev))return;
  room.events.push(indEvNew(other,false,ev.t,ev.g));
}
function indTap(k){
  var room=indRoom(indSelId());if(!room)return;
  var cur=indNow(room)[k],on=!cur.on,hs=indHeaters(room),x={};
  if(on&&k==="cool")x.set=room.acSet;
  if(on&&k==="heat"){var p=indEvents(room).filter(function(e){return e.k==="heat"&&e.dev&&hs.indexOf(e.dev)>=0;}).slice(-1)[0];x.dev=p?p.dev:hs[0];if(!indBurns(x.dev))x.set=room.heatSet;}
  var g="g"+Date.now().toString(36),ev=indSwitch(room,k,on,Date.now(),g,x);
  indPutEv(room);window._indTap={room:room.id,id:ev.id,g:g};indRender();
}
function indTapEdit(f){
  var tap=window._indTap,room=tap&&indRoom(tap.room),e=room&&indTapEv(room,tap);if(!e)return;
  if(f(e,room)===false){indRender();return;}
  e.m=Date.now();indPutEv(room);indRender();
}
// Move a switch, and anything switched with it, but not past the one before it
function indMove(room,e,t){
  if(isNaN(t))return false;
  if(t>Date.now()+60000){showToast("That’s in the future — use the timer instead");return false;}
  var bad=indEvents(room).some(function(p){return p.k===e.k&&p.id!==e.id&&p.g!==e.g&&((p.t<e.t&&p.t>=t)||(p.t>e.t&&p.t<=t));});
  if(bad){showToast("That’s on the other side of another "+IND_KIND[e.k].n.toLowerCase()+" change — fix that one in History first");return false;}
  room.events.forEach(function(p){if(p.g===e.g&&!p.del){p.t=t;p.m=Date.now();}});
  delete e.u;return true;
}
function indTapAgo(m){indTapEdit(function(e,room){return indMove(room,e,e.m0-m*60000);});}
function indTapAt(v){indTapEdit(function(e,room){return indMove(room,e,new Date(v).getTime());});}
function indTapDev(d){indTapEdit(function(e,room){e.dev=d;if(indBurns(d))delete e.set;else if(e.set==null&&room.heatSet!=null)e.set=room.heatSet;indClash(room,e);});}
function indTapTimer(v){indTapEdit(function(e,room){
  indEvDrop(room,function(p){return p.k===e.k&&p.t>Date.now();});
  var mm=/^(\d\d):(\d\d)/.exec(v||"");if(!mm)return;
  var d=new Date();d.setHours(+mm[1],+mm[2],0,0);if(d.getTime()<=Date.now())d.setDate(d.getDate()+1);
  var x={tm:1};if(!e.on){if(e.k==="cool")x.set=room.acSet;if(e.k==="heat"){var hs=indHeaters(room).filter(function(q){return!indBurns(q);});x.dev=hs[0];x.set=room.heatSet;}}
  room.events.push(indEvNew(e.k,!e.on,d.getTime(),"t"+e.g,x));});}
function indTapUndo(){var tap=window._indTap,room=tap&&indRoom(tap.room);if(!room)return;
  indEvDrop(room,function(e){return e.g===tap.g||e.g==="t"+tap.g;});window._indTap=null;indPutEv(room);indRender("Undone.");}
function indTapDone(){window._indTap=null;indRender();}
function indTapAll(){
  var tap=window._indTap,room=tap&&indRoom(tap.room),e=room&&indTapEv(room,tap),n=0;if(!e)return;
  indLoad().forEach(function(r){if(r.id===room.id||!r.win||indNow(r).window.on===e.on)return;indSwitch(r,"window",e.on,e.t,e.g);indPutEv(r);n++;});
  indTapDone();showToast(n?"Done in "+n+" other room"+(n>1?"s":""):"The other rooms already match");
}
// The answer to "Is it still on?"
function indStill(k,yes){
  var room=indRoom(indSelId()),x=room&&indNow(room)[k];if(!x||!x.on)return;
  var g="g"+Date.now().toString(36),ev=yes?indEvNew(k,true,Date.now(),g,{set:x.ev.set,dev:x.ev.dev,load:k==="heat"&&indBurns(x.ev.dev)?"norm":null,guess:k==="heat"&&indBurns(x.ev.dev)?1:null}):indEvNew(k,false,Date.now(),g,{u:1});
  room.events.push(ev);indPutEv(room);window._indTap=yes?null:{room:room.id,id:ev.id,g:g};indRender();
}
function indModelText(room,m,home,r){
  var lag=m.tau>=9?"slowly":m.tau>=4?"steadily":"quickly",src;
  if(r&&r.src==="wu"){
    var bz=r.fc._wuBias||{},bt=function(v,w){return Math.abs(v)<0.5?"":" It runs about "+(useFahrenheit?Math.abs(v*1.8).toFixed(1):Math.abs(v).toFixed(1))+"\u00B0 "+(v<0?"cooler":"warmer")+" than the forecast model "+w+".";};
    src="Outside temperatures come from your Weather Underground station"+(home.wu?" "+indEsc(home.wu.id):"")+": its readings for the past week, and the forecast ahead adjusted to match it."+bt(bz.night||0,"at night")+bt(bz.day||0,"in the afternoon");
  }else if(r&&(r.src==="wu-fail"||r.src==="wu-short")){
    src="Your Weather Underground station "+(r.src==="wu-fail"?"couldn\u2019t be reached":"hasn\u2019t enough recent readings")+", so outside temperatures are from the forecast model for "+indEsc(home.label)+" for now.";
  }else src="Outside temperatures are from the forecast for "+indEsc(home.label)+(home.home?" (your default location).":" \u2014 set home as your default location (\u2302) so this always uses home.");
  var sunTxt=m.face==="shade"?"":" Full sun on its "+(m.face==="unsure"?"":IND_FACE[m.face].toLowerCase()+"-facing ")+"windows adds about "+indDeg2(m.g)+(m.learned&&m.n>=4?"":" (a typical figure until it has more readings)")+".";
  if(!m.learned)return"<b>Using typical house figures.</b> Log a few readings with the room closed up \u2014 at different times of day \u2014 and it will learn how this room follows the weather."+sunTxt+" "+src;
  if(m.n<4)return"<b>Learning:</b> "+m.n+" closed-up reading"+(m.n>1?"s":"")+" so far. The level is fitted; a few more at different times of day \u2014 including a sunny afternoon \u2014 will teach it how fast the room follows outside and how much the sun adds."+sunTxt+" "+src;
  return"<b>Learned from "+m.n+" closed-up readings</b>"+(m.nW?" and "+m.nW+" with the window open":"")+". Closed up, this room takes in about "+Math.round(m.b*100)+"% of the outside swing and follows it "+lag+" (about "+m.tau+" hours behind)."+sunTxt+" Predictions have been within about \u00B1"+(useFahrenheit?(m.rmse*1.8).toFixed(1):m.rmse.toFixed(1))+"\u00B0. "+src;
}
function indLog(from){
  var id=indSelId(),room=indRoom(id);if(!room)return;
  var q=from==="ind-qt"&&document.getElementById("ind-qrh");
  var tv=parseFloat(document.getElementById(from||"ind-t").value),rh=parseFloat((q&&q.value?q:document.getElementById("ind-rh")).value);
  if(isNaN(tv)){showToast("Type the room temperature first");return;}
  var tin=useFahrenheit?fromDisp(tv):tv;
  if(tin<-5||tin>50){showToast("That temperature looks wrong");return;}
  if(!isNaN(rh)&&(rh<1||rh>100)){showToast("Humidity should be between 1 and 100%");return;}
  var on=indNow(room),st=indMain(on),ev=on[st]&&on[st].ev||{},hs=indHeaters(room),dev=st==="heat"?ev.dev||(hs.length===1?hs[0]:undefined):undefined;
  indForecast().then(function(r){
    var T=r.fc.hourly.temperature_2m,i=fcNowIdx(r.fc),e=null,es=null,lat=r.fc.latitude!=null?r.fc.latitude:-35;
    if(i>=0){
      e={};IND_TAUS.concat(IND_TAUW).forEach(function(tau){e[tau]=Math.round(indEma(T,i,tau)*100)/100;});
      es={};IND_FACES.forEach(function(f){var S=indSunSeries(r.fc,f,lat);es[f]={};IND_TAUS.forEach(function(tau){es[f][tau]=Math.round(indEma(S,i,tau)*1000)/1000;});});
    }
    var D=r.fc.hourly.dew_point_2m;
    return{e:e,es:es,out:i>=0?T[i]:null,od:i>=0&&D&&D[i]!=null?Math.round(D[i]*10)/10:undefined};
  },function(){return{e:null,es:null,out:null};}).then(function(o){
    room=indRoom(id);if(!room)return;
    room.readings=(room.readings||[]).concat([{t:Date.now(),tin:Math.round(tin*10)/10,rh:isNaN(rh)?null:Math.round(rh),od:isNaN(rh)?undefined:o.od,st:st,out:o.out,e:o.e,es:o.es,set:st==="cool"||(st==="heat"&&!indBurns(dev))?(ev.set!=null?ev.set:undefined):undefined,dev:dev}]).slice(-IND_MAX);
    indPut(room);
    indRender(o.e?"Saved. "+(st==="closed"?"Closed-up readings teach it the most.":st==="window"?"Compared with your other readings, this teaches it how fast an open window works.":"Compared with the readings either side, this teaches it how fast the "+(st==="cool"?"aircon cools":st==="evap"?"cooler cools":"heating warms")+" the room."):"Saved, but the forecast wasn’t available, so this one can’t be used for learning.");
  });
}
function indHistory(id){
  var room=indRoom(id);if(!room)return;
  var R=indReads(room).reverse(),hs=indHeaters(room),E=indEvents(room).reverse();
  document.getElementById("pop-body").innerHTML="<div class='washing-reason ind'><div class='ind-sec' style='margin-top:0'>"+indEsc(room.name)+": history</div>"
    +"<table class='ind-hist'><thead><tr><th>When</th><th>Room</th><th>Out</th><th>State</th><th></th></tr></thead><tbody>"
    +R.map(function(x){return"<tr><td>"+new Date(x.t).toLocaleString("en-AU",{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})+"</td><td>"+indDeg1(x.tin)+(x.rh!=null?"<br><small>"+x.rh+"%</small>":"")+"</td><td>"+(x.out!=null?indDeg(x.out):"—")+"</td><td>"+(x.st==="heat"&&hs.length>1&&!x.trk?indDevSel(hs,hs.indexOf(x.dev)>=0?x.dev:"","aria-label='Which heating' style='max-width:120px' onchange='indSetDev(\""+id+"\","+x.t+",this.value)'"):IND_ST[x.st])+"</td><td><button class='star-item-del' aria-label='Delete reading' onclick='indDelReading(\""+id+"\","+x.t+")'>&#10005;</button></td></tr>";}).join("")
    +"</tbody></table>"
    +(E.length?"<div class='ind-sec'>Windows, aircon and heating</div><div class='ind-hint'>Change a time if it isn’t right.</div><table class='ind-hist'><tbody>"
      +E.map(function(e){var K=IND_KIND[e.k];return"<tr><td>"+(e.load?"🪵 "+(e.load==="big"?"Overnight load":"Wood added"):K.e+" "+(e.k==="heat"&&e.dev?IND_DEVN[e.dev]:indKindName(room,e.k))+" "+(e.on?K.on:K.off).toLowerCase())+(e.set!=null?", "+indDeg(e.set):"")+(e.u?"<br><small>time not known</small>":e.t>Date.now()?"<br><small>timer</small>":"")+"</td><td><input type='datetime-local' class='ind-et' aria-label='When' value='"+indLocal(e.t)+"' onchange='indEvAt(\""+id+"\",\""+e.id+"\",this.value)'/></td><td><button class='share-btn' style='padding:2px 8px' aria-label='Delete' onclick='indEvDel(\""+id+"\",\""+e.id+"\")'>✕</button></td></tr>";}).join("")+"</tbody></table>":"")
    +"<div class='ind-actions'><button class='share-btn' onclick='indRender()'>← Back</button></div></div>";
}
function indEvAt(id,ev,v){
  var room=indRoom(id),e=room&&(room.events||[]).filter(function(x){return x.id===ev;})[0],t=new Date(v).getTime();if(!e||isNaN(t))return;
  if(e.tm&&t>Date.now()){e.t=t;e.m=Date.now();indPutEv(room);}else if(indMove(room,e,t)){e.m=Date.now();indPutEv(room);showToast("Saved");}
  indHistory(id);
}
function indEvDel(id,ev){var room=indRoom(id);if(!room)return;indEvDrop(room,function(e){return e.id===ev;});indPutEv(room);indHistory(id);}
function indDelReading(id,t){var room=indRoom(id);if(!room)return;room.readings=room.readings.filter(function(x){return x.t!==t;});indPut(room);indHistory(id);}

// ── Room setup ─────────────────────────────────────────────────────────────
function indEdit(id){
  document.querySelector("#pop-ov .pop").classList.add("pop-wide");
  var room=id?indRoom(id):null,isNew=!room;
  if(!room)room=indNewRoom(indLoad().length?"living":"bedroom");
  window._indEdit=room;
  var u=unitSym(),dv=function(c){return Math.round(toDisp(c));};
  var eq=Object.keys(IND_EQ).map(function(k){var E=IND_EQ[k];
    return"<label class='ind-eq"+(E.sub?" sub":"")+"' data-sub='"+(E.sub||"")+"'"+(E.sub&&!indHas(room,E.sub)?" style='display:none'":"")+"><input type='checkbox' id='ind-eq-"+k+"'"+((E.pref?room[k]!==false:indHas(room,k))?" checked":"")+" onchange='indEqSub()'/>"+E.n+"</label>";}).join("");
  var band=function(key,title,sub){var b=room[key];
    return"<div class='ind-band'><label class='ind-eq'><input type='checkbox' id='ind-"+key+"-on'"+(b.on?" checked":"")+" onchange='indEqSub()'/><b>"+title+"</b></label><div class='ind-hint'>"+sub+"</div>"
      +"<div class='ind-row'><label>From</label><input type='number' id='ind-"+key+"-lo' value='"+dv(b.lo)+"' step='1'/><span class='unit'>"+u+"</span><label style='flex:0 0 auto;margin-left:6px'>to</label><input type='number' id='ind-"+key+"-hi' value='"+dv(b.hi)+"' step='1'/><span class='unit'>"+u+"</span></div></div>";};
  document.getElementById("pop-ttl").textContent="Indoors 🏠";
  document.getElementById("pop-body").innerHTML="<div class='washing-reason ind'>"
    +"<div class='ind-sec' style='margin-top:0'>"+(isNew?"Add a room":"Edit "+indEsc(room.name))+"</div>"
    +(isNew&&!indLoad().length?"<div class='ind-hint' style='margin-bottom:8px'>Set up the room you’d like advice for. You can add more rooms later.</div>":"")
    +"<div class='ind-row'><label for='ind-name'>Name</label><input type='text' id='ind-name' value='"+indEsc(room.name)+"' maxlength='30'/></div>"
    +"<div class='ind-row'><label for='ind-type'>Type</label><select id='ind-type' onchange='indTypeChange()'>"+Object.keys(IND_TYPES).map(function(k){return"<option value='"+k+"'"+(room.type===k?" selected":"")+">"+IND_TYPES[k]+"</option>";}).join("")+"</select></div>"
    +"<div class='ind-row'><label for='ind-face'>Main windows face</label><select id='ind-face'>"+Object.keys(IND_FACE).map(function(k){return"<option value='"+k+"'"+(indFace(room)===k?" selected":"")+">"+IND_FACE[k]+"</option>";}).join("")+"</select></div>"
    +"<label class='ind-eq'><input type='checkbox' id='ind-win'"+(room.win?" checked":"")+"/>Windows can be opened</label>"
    +"<label class='ind-eq'><input type='checkbox' id='ind-dbl'"+(room.dbl?" checked":"")+"/>Double-glazed windows</label>"
    +"<div class='ind-sec'>Heating, cooling and drying</div>"+eq
    +"<div id='ind-fire'><div class='ind-hint' style='margin:8px 0 6px'><b>Only suggest lighting the fire when both are true.</b> Leave one blank for no limit.</div>"
    +"<div class='ind-row'><label for='ind-firemax'>The day’s high is under</label><input type='number' id='ind-firemax' step='1' placeholder='—' value='"+(indFireLim(room,"fireMax")!=null?dv(indFireLim(room,"fireMax")):"")+"'/><span class='unit'>"+u+"</span></div>"
    +"<div class='ind-row'><label for='ind-firein'>The room would drop under</label><input type='number' id='ind-firein' step='1' placeholder='—' value='"+(indFireLim(room,"fireIn")!=null?dv(indFireLim(room,"fireIn")):"")+"'/><span class='unit'>"+u+"</span></div>"
    +[["from","Light it no earlier than"],["warm","Have the room warm by"],["ask","Decide about overnight from"]].map(function(x){return"<div class='ind-row'><label for='ind-ft-"+x[0]+"'>"+x[1]+"</label><input type='time' id='ind-ft-"+x[0]+"' value='"+indHHMM(indFireT(room,x[0]))+"'/></div>";}).join("")+"</div>"
    +"<div id='ind-sets'>"
    +"<div class='ind-row' data-need='cool'><label for='ind-acset'>Aircon usually set to, cooling</label><input type='number' id='ind-acset' step='1' placeholder='—' value='"+(room.acSet!=null?dv(room.acSet):"")+"'/><span class='unit'>"+u+"</span></div>"
    +"<div class='ind-row' data-need='heat'><label for='ind-heatset'>Usually set to, heating</label><input type='number' id='ind-heatset' step='1' placeholder='—' value='"+(room.heatSet!=null?dv(room.heatSet):"")+"'/><span class='unit'>"+u+"</span></div>"
    +"<div class='ind-hint'>Optional. Leave blank and Indoors suggests a setting each time. If you fill it in, the chart follows what you actually use.</div></div>"
    +"<div class='ind-sec'>Comfortable range</div>"
    +"<div class='ind-hint'>The World Health Organization finds no health risk for healthy adults between "+indDeg(18)+" and "+indDeg(24)+": at least "+indDeg(18)+" in cold weather, and under "+indDeg(24)+" at night in hot weather. Babies, older people and anyone unwell need it warmer in winter. <button class='share-btn' style='padding:2px 8px' onclick='indWHO()'>Use "+indDeg(18)+"–"+indDeg(24)+"</button></div>"
    +band("day","Daytime","Outside your sleep hours.")
    +band("sleep","Sleeping","During your sleep hours, "+sleepFmt(SLEEP_FROM)+" – "+sleepFmt(SLEEP_TO)+" (set in Preferences, Sleep comfort).")
    +"<div class='ind-band' id='ind-nights-box'><b>Day sleep on night shift</b><div class='ind-hint'>Used when “On nights” is switched on in Indoors, on top of your usual sleep hours.</div>"
    +"<div class='ind-row'><label>From</label><input type='time' id='ind-n-from' value='"+indHHMM((room.nights||{}).from!=null?room.nights.from:480)+"'/><label style='flex:0 0 auto;margin-left:6px'>to</label><input type='time' id='ind-n-to' value='"+indHHMM((room.nights||{}).to!=null?room.nights.to:900)+"'/></div></div>"
    +"<button class='btn btn-p' style='width:100%;margin-top:10px' onclick='indSaveRoom("+(isNew?"true":"false")+")'>"+(isNew?"Add room":"Save")+"</button>"
    +"<div class='ind-actions'>"+(indLoad().length?"<button class='share-btn' onclick='indRender()'>Cancel</button>":"")+(isNew?"":"<button class='share-btn' style='color:#c03020' onclick='indDelRoom(\""+room.id+"\")'>Delete room</button>")+"</div>"
    +"</div>";
  document.getElementById("pop-ov").classList.add("open");
  indEqSub();
}
function indHHMM(m){var h=Math.floor(m/60),mi=m%60;return(h<10?"0":"")+h+":"+(mi<10?"0":"")+mi;}
function indWHO(){
  ["day","sleep"].forEach(function(k){
    document.getElementById("ind-"+k+"-lo").value=Math.round(toDisp(18));document.getElementById("ind-"+k+"-hi").value=Math.round(toDisp(24));});
}
function indEqSub(){
  document.querySelectorAll(".ind-eq.sub").forEach(function(el){
    var on=document.getElementById("ind-eq-"+el.getAttribute("data-sub")).checked;
    var box=el.querySelector("input"),pref=IND_EQ[box.id.slice(7)]&&IND_EQ[box.id.slice(7)].pref;
    if(on&&el.style.display==="none"&&pref)box.checked=true;   // a setting comes back ticked
    el.style.display=on?"":"none";if(!on)box.checked=false;
  });
  var ck=function(k){var e=document.getElementById("ind-eq-"+k);return!!(e&&e.checked);};
  var cool=ck("rcac")||ck("portable"),heat=ck("rcac")||ck("portableHeat");
  document.querySelectorAll("#ind-sets [data-need]").forEach(function(r){r.style.display=(r.getAttribute("data-need")==="cool"?cool:heat)?"":"none";});
  var sets=document.getElementById("ind-sets");if(sets)sets.style.display=cool||heat?"":"none";
  var fb=document.getElementById("ind-fire");if(fb)fb.style.display=ck("wood")||ck("fire")?"":"none";
  var sl=document.getElementById("ind-sleep-on"),nb=document.getElementById("ind-nights-box");if(nb&&sl)nb.style.display=sl.checked?"":"none";
}
function indTypeChange(){
  var t=document.getElementById("ind-type").value,n=document.getElementById("ind-name");
  var isDefault=Object.keys(IND_TYPES).some(function(k){return IND_TYPES[k]===n.value;});
  if(isDefault||!n.value.trim())n.value=IND_TYPES[t];
  document.getElementById("ind-sleep-on").checked=t==="bedroom";
  document.getElementById("ind-day-on").checked=t!=="bedroom";
}
function indSaveRoom(isNew){
  var room=window._indEdit;if(!room)return;
  var g=function(id){return document.getElementById(id);},num=function(id){var v=parseFloat(g(id).value);return isNaN(v)?null:Math.round((useFahrenheit?fromDisp(v):v)*2)/2;};
  room.name=(g("ind-name").value||"").trim()||IND_TYPES[g("ind-type").value];
  room.type=g("ind-type").value;room.win=g("ind-win").checked;room.dbl=g("ind-dbl").checked;room.face=g("ind-face").value;room.eq={};
  Object.keys(IND_EQ).forEach(function(k){if(IND_EQ[k].pref)room[k]=g("ind-eq-"+k).checked;else if(g("ind-eq-"+k).checked)room.eq[k]=true;});
  var bad=false;
  ["day","sleep"].forEach(function(key){
    var lo=num("ind-"+key+"-lo"),hi=num("ind-"+key+"-hi");
    if(lo==null||hi==null||lo>=hi-1)bad=true;
    else{room[key].lo=lo;room[key].hi=hi;}
    room[key].on=g("ind-"+key+"-on").checked;
  });
  if(bad){showToast("Each range needs a lower and a higher temperature");return;}
  var opt=function(id){var v=g(id)&&g(id).value!==""?parseFloat(g(id).value):NaN;return isNaN(v)?null:Math.round((useFahrenheit?fromDisp(v):v)*2)/2;};
  var cool=indHas(room,"rcac")||indHas(room,"portable"),heat=indHas(room,"rcac")||indHas(room,"portableHeat");
  room.acSet=cool?opt("ind-acset"):null;room.heatSet=heat?opt("ind-heatset"):null;
  if(indHas(room,"wood")||indHas(room,"fire")){room.fireMax=opt("ind-firemax");room.fireIn=opt("ind-firein");["from","warm","ask"].forEach(function(k){var v=/^(\d\d):(\d\d)/.exec(g("ind-ft-"+k).value||"");if(v)room["fire_"+k]=+v[1]*60+ +v[2];});}
  if(room.acSet!=null&&(room.acSet<14||room.acSet>32)){showToast("That aircon setting looks wrong");return;}
  if(room.heatSet!=null&&(room.heatSet<10||room.heatSet>30)){showToast("That heating setting looks wrong");return;}
  var tm=function(id){var v=(g(id)&&g(id).value)||"";var mm=/^(\d\d):(\d\d)/.exec(v);return mm?+mm[1]*60+ +mm[2]:null;};
  room.nights=room.nights||{on:false,from:480,to:900};
  var nf=tm("ind-n-from"),nt=tm("ind-n-to");if(nf!=null)room.nights.from=nf;if(nt!=null)room.nights.to=nt;
  indPut(room);indSetSel(room.id);window._indEdit=null;
  indRender(isNew?"Room added. Log a reading whenever you can — it learns from each one.":"Saved.");
}
function indDelRoom(id){
  if(!confirm("Delete this room and all its readings?"))return;
  var gone=indRoom(id),ids=[id].concat(gone&&gone.alias||[]);
  indSave(indLoad().filter(function(r){return r.id!==id;}));
  try{var d=JSON.parse(localStorage.getItem("indoor_deleted")||"[]");ids.forEach(function(x){if(d.indexOf(x)<0)d.push(x);});localStorage.setItem("indoor_deleted",JSON.stringify(d.slice(-50)));}catch(e){}
  try{localStorage.removeItem(IND_SEL);}catch(e){}
  if(indLoad().length)indRender();else closePop();
}
