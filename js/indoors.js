// Comfort Score · indoors.js — Indoors: room temperature forecasts and heating/cooling advice
// Loaded by index.html (classic script, deferred, before init.js). All names are global.
//
// Each room learns how it follows the weather from readings typed in by hand. A closed-up room
// is modelled as a first-order lag behind the outside air: it drifts towards a + b × outside
// temperature, with a time constant of tau hours. a, b and tau are fitted from readings taken with
// the room closed (b is pulled towards a typical value until there are enough readings to trust).
// With the windows open it follows outside faster (tauW hours), offset by c.
// The advice simulates the next 36 hours hour by hour: windows open whenever that brings the room
// closer to the range it should be in, and weather allows; then cooling or heating covers what's left.
// How fast each heater and the aircon change the room, and how it drifts back once they're off, is
// worked out from consecutive readings (indTherm).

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
  fire:{n:"Open fireplace",heat:1,lead:1,e:"🔥"}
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
  var R=room.readings||[],cl=R.filter(function(x){return x.st==="closed"&&x.e;}),wn=R.filter(function(x){return x.st==="window"&&x.e;});
  // Soon after heating or cooling the room is still drifting back, so those readings teach the drift
  // (indTherm) rather than the closed-up level, once there are enough others
  var on=R.filter(function(x){return indOnSt(x.st);}),calm=cl.filter(function(x){return !on.some(function(y){return x.t>y.t&&x.t-y.t<4*3600000;});});
  if(calm.length>=4)cl=calm;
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
  var ck=R.filter(function(x){return x.st==="cool"&&x.set!=null&&x.out!=null&&x.out>28;});
  m.lag=0;m.nCool=ck.length;
  if(ck.length>=2){var num=0,den=0;ck.forEach(function(x){var d=x.out-28,ex=Math.max(0,x.tin-x.set);num+=ex*d;den+=d*d;});
    m.lag=den?Math.max(0,Math.min(0.6,num/den)):0;}
  m.th=indTherm(room,m);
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
// Each is pulled towards a typical figure, and used once there are two readings to go on.
var IND_TF=8,IND_P0={cool:3,rcac:3,portableHeat:2.5,heater:2.5,wood:3,fire:1.5};
function indBurns(d){return d==="wood"||d==="fire";}
// One step of dt hours: the closed-up drift, the pull of the walls, and X degrees an hour of heating (+) or cooling (−)
function indStep(m,R,F,eq,X,kr,dt){
  var k=1/m.tau+kr,to=(eq/m.tau+F*kr+X)/k;
  return R+(to-R)*(1-Math.exp(-k*dt));
}
function indOnSt(st){return st==="cool"||st==="heat";}
function indTherm(room,m){
  var th={cool:null,heat:{},kr:0,nR:0,glow:0,nG:0,F:null,nCool:0,nHeat:{}},face=indFace(room);
  var R=(room.readings||[]).filter(function(x){return x.e&&x.out!=null;}).sort(function(a,b){return a.t-b.t;});
  if(R.length<2)return th;
  var hs=indHeaters(room),dev=function(x){return x.dev||(hs.length===1?hs[0]:null);};
  var eqOf=function(x){return m.a+m.b*x.out+(face==="shade"||!x.es||!x.es[face]?0:m.g*(x.es[face][2]||0));};
  var gap=function(a,b){return(b.t-a.t)/3600000;};
  // The walls at each reading, following the readings through in order
  var F=[],sinceOn=99;
  R.forEach(function(x,i){
    var p=R[i-1],d=p?gap(p,x):99,base=x.e[m.tau]!=null?m.a+m.b*x.e[m.tau]+(face==="shade"||!x.es||!x.es[face]?0:m.g*(x.es[face][m.tau]||0)):x.tin;
    if(d>12){F.push(indOnSt(x.st)?base:x.tin);sinceOn=indOnSt(x.st)?0:99;return;}
    var f=F[i-1];
    if(indOnSt(x.st)){
      var on=indOnSt(p.st)?d:Math.min(d,2),r=(p.tin+x.tin)/2;
      f=r+(f-r)*Math.exp(-on/IND_TF);sinceOn=0;
    }else{
      sinceOn+=d;var q=(eqOf(p)+eqOf(x))/2;f=q+(f-q)*Math.exp(-d/m.tau);
      f+=(x.tin-f)*Math.min(1,sinceOn/IND_TF);      // long after switching off, the walls and the room agree again
    }
    F.push(f);
  });
  th.F=F[F.length-1];
  // Run the room from reading i to reading j; power(h since i) is the heating or cooling at that time
  function run(i,j,kr,on,power,cap,dir){
    var a=R[i],b=R[j],H=gap(a,b),n=Math.max(1,Math.round(H*4)),dt=H/n,r=a.tin,f=F[i],ea=eqOf(a),eb=eqOf(b);
    for(var s=0;s<n;s++){
      var h=(s+0.5)*dt,eq=ea+(eb-ea)*h/H,X=power(h,H),nx=indStep(m,r,f,eq,X,kr,dt);
      if(cap!=null&&X&&on)nx=dir<0?Math.min(indStep(m,r,f,eq,0,kr,dt),Math.max(cap,nx)):Math.max(indStep(m,r,f,eq,0,kr,dt),Math.min(cap,nx));
      r=nx;f=on?r+(f-r)*Math.exp(-dt/IND_TF):eq+(f-eq)*Math.exp(-dt/m.tau);
    }
    return r;
  }
  // The value on a grid that misses the readings by least, starting from a typical one
  function fit(grid,typ,span,pairs,err){
    var best=null;grid.forEach(function(v){var se=Math.pow((v-typ)/span,2);pairs.forEach(function(p){var e=Math.max(-3,Math.min(3,err(v,p)));se+=e*e;});if(!best||se<best.se)best={v:v,se:se};});
    return best.v;
  }
  // Drifting back, for anything but a fire: closed-up readings in the hours after one with it on
  var off=[],burn=[];
  R.forEach(function(x,i){
    if(!indOnSt(x.st))return;
    for(var j=i+1;j<R.length;j++){
      var H=gap(x,R[j]);if(R[j].st!=="closed"||H>8||(j===i+1&&H>4))break;
      if(H>=0.4)(x.st==="heat"&&indBurns(dev(x))?burn:x.st==="heat"&&!dev(x)&&hs.some(indBurns)?[]:off).push([i,j]);
    }
  });
  th.nR=off.length;
  var none=function(){return 0;};
  if(off.length>=2)th.kr=fit([0,0.05,0.1,0.15,0.2,0.3,0.4,0.55,0.75,1],0.25,0.35,off,function(v,p){return run(p[0],p[1],v,false,none)-R[p[1]].tin;});
  // Speed. Readings where the room was already at its setting say nothing about it.
  var pc=[],ph={},any=[];
  R.forEach(function(x,j){
    if(!j||!indOnSt(x.st))return;
    var i=j-1,p=R[i],H=gap(p,x);if(H<0.3||H>3||(indOnSt(p.st)&&p.st!==x.st))return;
    if(x.st==="cool"){
      var cap=x.set!=null?x.set:null;
      if(cap!=null&&p.tin<cap+1)return;
      pc.push({i:i,j:j,cap:cap,on:indOnSt(p.st)});
    }else{
      var d=dev(x),hc=!indBurns(d)&&x.set!=null?x.set:null;
      if(hc!=null&&p.tin>hc-1)return;
      var o={i:i,j:j,cap:hc,on:indOnSt(p.st),dev:d};any.push(o);if(d)(ph[d]=ph[d]||[]).push(o);
    }
  });
  function speed(list,typ,dir){
    var g=[];for(var v=0.25;v<=10;v+=0.25)g.push(v);
    return fit(g,typ,typ,list,function(v,p){
      return run(p.i,p.j,th.kr,true,function(h,H){
        if(!p.on&&h<H-2)return 0;                      // "on for the last hour or two"
        var t=p.on?9:h-Math.max(0,H-2),up=indBurns(p.dev)?1-Math.exp(-t/0.75):1;   // a fire takes a while to get going
        return dir*v*up;},p.cap,dir)-R[p.j].tin;});
  }
  th.nCool=pc.length;if(pc.length>=2)th.cool=speed(pc,IND_P0.cool,-1);
  hs.forEach(function(d){var l=ph[d]||[];th.nHeat[d]=l.length;if(l.length>=2)th.heat[d]=speed(l,IND_P0[d]||2.5,1);});
  // How long a fire keeps warming the room once it's left
  var fd=hs.indexOf("wood")>=0?"wood":"fire";th.nG=burn.length;
  if(burn.length>=2&&th.heat[fd])th.glow=fit([0,0.5,1,1.5,2,3,4,6],1.5,2,burn,function(v,p){
    return run(p[0],p[1],th.kr,false,function(h){return v?th.heat[fd]*Math.exp(-h/v):0;})-R[p[1]].tin;});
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
  // What's running now, from your latest reading: the plan carries on from there
  var curSt=null;
  if(last&&Date.now()-last.t<3*3600000){R=last.tin;from="reading";curSt=last.st;}
  // Walls and furniture (F), any glow left from a fire (G), and how long the heating has been on
  var th=m.th,kr=th.kr,hts=indHeaters(room),F=curSt&&th.F!=null?th.F:R,G=0,onH=curSt==="heat"?3:0,hDev=null;
  if(curSt==="heat"){hDev=last.dev||(hts.length===1?hts[0]:null);if(indBurns(hDev)&&th.glow)G=th.heat[hDev]||0;}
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
  function pickFor(s,b){var n=0,mn=99;for(var j=s;j<=Math.min(N,s+14);j++){if(T[i0+j]==null)break;if(T[i0+j]<b.lo-2){n++;mn=Math.min(mn,T[i0+j]);}else if(n)break;}return indPickHeat(room,Math.max(1,n),mn);}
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
  for(var s=0;s<=N;s++){
    var i=i0+s,out=T[i];if(out==null)break;
    var band=indBand(room,H.time[i]),aim=band;
    if(!aim)for(var j=1;j<=6&&i+j<T.length;j++){aim=indBand(room,H.time[i+j]);if(aim)break;}
    var eqm=m.a+m.b*out+m.g*S[i]+(m.recent||0)*Math.exp(-s/12);
    var C=indStep(m,R,F,eqm,G,kr,1),W=R+(out+m.c-R)*kW,act="closed",note=null;
    var prevAct=hours.length?hours[hours.length-1].act:(curSt==="cool"||curSt==="heat"?curSt:null),asleep=asleepAt(i);
    Rc=indStep(m,Rc,Fc,eqm,Gc,kr,1);Fc+=(eqm-Fc)*relax;Gc*=fade;
    if(asleep&&s>nightEnd){
      night=planNight(s,R);nightEnd=night.end;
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
      if(cost(W)<cost(C)-0.05||flush||(keepOpen&&!why)){if(why)note=why;else act="window";}
    }
    var Rn=act==="window"?W:C;
    if(night&&night.mode==="window"){hours.push({i:i,t:H.time[i],out:out,R:R,Rn:Rn,Rc:Rc,band:band,act:act,note:note,sun:S[i],asleep:true,
      fan:!!(band&&indHas(room,"fan")&&Rn>band.hi+0.2&&out<Rn)});F+=(Rn-F)*soak;G*=fade;onH=0;R=Rn;continue;}
    // What's left for the equipment, in hours someone needs the room
    // Once on, it stays on while the room would drift past your limit with it off. A room that's
    // already cool doesn't mean it's time to switch off; the unit's own thermostat idles it.
    if(band&&prevAct==="cool"&&act!=="window"&&indCanCool(room)&&wouldRebound(s,R,1)){act="cool";Rn=coolHour(R,F,eqm,C,indCoolHold(room,m,band,out));}
    else if(band&&prevAct==="heat"&&act!=="window"&&indHeaters(room).length&&wouldRebound(s,R,-1)){act="heat";Rn=heatHour(R,F,eqm,C,indHeatHold(room,band),hDev=hDev||pickFor(s,band),onH);}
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
      act=indHeaters(room).length?"heat":"cold";
      if(act==="heat"){if(prevAct!=="heat")hDev=pickFor(s,band);Rn=heatHour(R,F,eqm,C,indHeatHold(room,band),hDev,onH);}
    }
    // Not needed yet, but it will be, and this is how long it takes
    if(act==="closed"&&!asleep&&prevAct==="heat"&&hDev&&indBurns(hDev)&&th.heat[hDev]&&onH<3&&s>0&&Rn<(aim||room.day||IND_WHO).hi){
      act="heat";Rn=heatHour(R,F,eqm,C,(aim||room.day||IND_WHO).hi,hDev,onH);     // a fire, once lit, burns for a few hours
    }
    if(act==="closed"&&!asleep){
      var nb=null;for(var nj=1;nj<=6&&i+nj<T.length&&!nb;nj++)nb=indBand(room,H.time[i+nj]);
      if(nb&&th.cool&&indCanCool(room)&&startNow(s,R,-1,prevAct==="cool")){act="cool";Rn=coolHour(R,F,eqm,C,indCoolHold(room,m,nb,out));}
      else{var hd=nb&&hts.length?startNow(s,R,1,prevAct==="heat"):false;
        if(hd){act="heat";if(prevAct!=="heat")hDev=hd;Rn=heatHour(R,F,eqm,C,indHeatHold(room,nb),hDev,onH);}}
    }
    var fanToo=act==="window"&&band&&indHas(room,"fan")&&Rn>band.hi+0.2&&out<Rn;
    hours.push({i:i,t:H.time[i],out:out,R:R,Rn:Rn,Rc:Rc,band:band,act:act,note:note,sun:S[i],asleep:asleep,fan:fanToo,
      dev:act==="heat"?hDev:null,hot:!!(aim&&hotDay(i,aim)),care:act==="window"&&out<R?indWinOk(fc,aq,i,true):null});
    if(act==="heat"){onH++;if(indBurns(hDev)&&th.glow)G=(th.heat[hDev]||0)*(1-Math.exp(-onH/0.75));}else{onH=0;G*=fade;}
    if(act==="closed"||act==="fan"||act==="hot"||act==="cold")F+=(eqm-F)*relax;else F+=(Rn-F)*soak;
    R=Rn;
  }
  return{m:m,hours:hours,from:from,last:last,curSt:curSt};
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
// Which heater to suggest for a cold spell: wood for long cold evenings and nights, reverse
// cycle for short top-ups, the open fire only when there's nothing else
function indPickHeat(room,hrs,minOut){
  var h=indHeaters(room);if(!h.length)return null;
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
  var fanBit=function(p){
    var f=H.slice(p.s,p.e+1).filter(function(h){return h.fan;});if(!f.length)return"";
    var last=f[f.length-1],ov=f.some(function(h){return h.asleep;});
    return" Run the fan too"+(ov?" when you go to bed, and leave it on":"")+" until about "+indHr(fc,last.i+1)+": moving the cooler air through the room cools it faster than the windows alone.";
  };
  wj.forEach(function(p){cur=p.s;
    var a=H[p.s],b=H[p.e],lo=Math.min.apply(null,H.slice(p.s,p.e+1).map(function(h){return h.out;}));
    var T=fc.hourly.temperature_2m,was=Math.max.apply(null,[1,2,3].map(function(n){return T[a.i-n]==null?-99:T[a.i-n];}));
    // Outside has dropped 6° or more within three hours
    var chg=a.hot&&was-a.out>=6,acOn=p.s===0?plan.curSt==="cool":H[p.s-1].act==="cool";
    var cool=a.out<a.R,overnight=H.slice(p.s,p.e+1).some(function(h){return h.asleep;});
    if(overnight){
      var sl=H.slice(p.s,p.e+1),nap=sl.filter(function(h){return h.asleep;}),day=isDay(nap),rs=nap.map(function(h){return h.Rn;});
      var pkN=Math.max.apply(null,rs),loN=Math.min.apply(null,rs),pkC=Math.max.apply(null,nap.map(function(h){return h.Rc;})),limN=(nap.filter(function(h){return h.band;})[0]||{band:{hi:99}}).band.hi;
      var outs=nap.map(function(h){return h.out;}),oLo=Math.min.apply(null,outs),oHi=Math.max.apply(null,outs),rng=function(x,y){return indDeg(x)===indDeg(y)?"about "+indDeg(x):indDeg(x)+" to "+indDeg(y);};
      var start=p.s===0?"now":a.asleep?"at "+indHr(fc,a.i)+", when you go to bed":"from "+indHr(fc,a.i),end=indHr(fc,b.i+1),open=p.e+1>=H.length;
      line("🪟",(chg?"Cool change: ":"")+((acOn?"Turn the aircon off and open the windows ":"Open the windows ")+start+(b.asleep||!day?(day?", and leave them open while you sleep":", and leave them open overnight"):", and leave them open until "+end)).replace(/^./,function(x){return chg?x.toLowerCase():x;}),
        "It’s "+rng(oLo,oHi)+" outside while you sleep, which "+(pkN>limN+0.2?"brings the room to "+rng(loN,pkN)+". That’s a little over your "+indDeg(limN)+" for a while.":"keeps the room at "+rng(loN,pkN)+".")
        +(pkC>limN+0.5&&pkC>pkN+0.7?" Shut, it would reach about "+indDeg(pkC)+".":"")
        +(acOn?" It also saves running the aircon.":"")+fanBit(p)
        +(open?"":b.asleep?" Close up when you get up, at "+end+".":day?(H[p.e+1].asleep?" Close up before bed.":""):" Close up by "+end+"."),"#2a8fb4");
    }else if(cool&&a.hot){
      // The cool change, or the evening after a hot day
      var when=p.s===0?" now":" from "+indHr(fc,a.i);
      var seg=H.slice(p.s,p.e+1),care=function(w){return seg.some(function(h){return h.care===w;});};
      line("🪟",(chg?"Cool change: ":"")+(acOn?"turn the aircon off and open up the house":"open up the house").replace(/^./,function(c){return chg?c:c.toUpperCase();})+when+" until "+indHr(fc,b.i+1),
        "It’s "+(p.s===0?"":"due to be ")+indDeg(a.out)+" outside"+(p.s===0?"":" then")+" and about "+indDeg(a.R)+" in this room"+(lo<a.out-1?", with outside dropping to "+indDeg(lo):"")+". The walls and ceiling hold heat from the day, so let it out while you can. Windows open on opposite sides of the house work best."
        +(care("wind")?" It’s gusty, so use the sheltered side and wedge the doors.":"")+(care("rain")?" There may be a shower, so keep to the side the rain isn’t blowing onto.":"")
        +fanBit(p)+" Close up by "+indHr(fc,b.i+1)+(H[p.e+1]&&H[p.e+1].asleep?", before you go to sleep.":"."),"#2a8fb4");
    }else
    line("🪟",(p.s===0?"Open the windows now":"Open the windows from "+indHr(fc,a.i))+" until "+indHr(fc,b.i+1),
      cool?"Outside drops to "+indDeg(lo)+", cooler than the room."+fanBit(p)+" Close up by "+indHr(fc,b.i+1)+" to keep the cool in."
          :"Outside is warmer than the room then — let it in, and close up again by "+indHr(fc,b.i+1)+".","#2a8fb4");
  });
  // Shut when it's hotter outside, if the windows aren't the advice right now
  cur=0;
  if(room.win&&H[0].act!=="window"&&H[0].out>H[0].R+1&&H[0].band){
    var k=0;while(k<H.length&&H[k].out>H[k].R&&H[k].act!=="window")k++;
    line("🚪","Keep the windows and blinds shut"+(k<H.length?" until "+indHr(fc,H[Math.min(k,H.length-1)].i):""),"It’s "+indDeg(H[0].out)+" outside, warmer than the room.","#7a7000");
  }
  // Windows wanted but the weather said no
  var blocked=H.filter(function(h){return h.note;});
  if(blocked.length&&!indPeriods(H,"window",0).some(function(p){return p.s<=H.indexOf(blocked[0])+3;})){cur=H.indexOf(blocked[0]);
    var w={rain:"it’s due to rain",wind:"it’s too windy",humid:"the outside air is humid",smoke:"the air quality is poor"}[blocked[0].note];
    line("🪟","Opening up would help from "+indHr(fc,blocked[0].i)+", but "+w,"Keep the windows shut then.","#7a7000");
  }
  // Blinds: when sun on the windows would push the room over its limit
  if(plan.m.face!=="shade"&&plan.m.g>0.5){
    var sunny=H.map(function(h,k){return k;}).filter(function(k){var h=H[k];return plan.m.g*h.sun>=1&&h.Rc>((h.band||room.day||{}).hi||25)-1.5;});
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
    var lagMax=Math.max.apply(null,seg.map(function(h){return h.Rn-(room.acSet!=null?room.acSet:recC);}));
    if(room.acSet==null||room.acSet<=lim)setTxt+=cut(p)?"":reach(p,-1,lim,plan.m.th.cool);
    var tmr=midSleep(p.s),bd0=tmr?bedBefore(p.s):0,fin=indHr(fc,H[p.e].i+1);
    if(lagMax>=0.8&&!plan.m.th.cool&&!cut(p))setTxt+=" On the hottest afternoons it can’t quite keep up: expect about "+indDeg(Math.max.apply(null,seg.map(function(h){return h.Rn;})))+".";
    if(p.s===0&&plan.curSt==="cool"){
      var tOff=H.slice(0,p.e+1).reduce(function(a,h){return Math.max(a,h.out);},-99);
      line("❄️","Keep the "+nm+" on"+(cut(p)?"":" until "+fin),
        "It’s brought the room to "+indDeg(H[0].R)+", but outside "+(H[0].out>=H[0].R?"is still "+indDeg(H[0].out):"stays warm")+(tOff>H[0].out+0.5?", peaking at "+indDeg(tOff):"")+". Switched off now, the room would climb back to about "+indDeg(pk)+"."
        +setTxt+timerOff(p,"its"),"#2a7fb4","Keep it on: off now, the room would climb back to about "+indDeg(pk)+".");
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
  indPeriods(H,"heat",4).forEach(function(p){cur=p.s;
    var seg=H.slice(p.s,p.e+1),lowR=Math.min.apply(null,seg.map(function(h){return h.Rc;})),minOut=Math.min.apply(null,seg.map(function(h){return h.out;}));
    var bd=firstBand(p),th=plan.m.th,dev=(p.s===0&&plan.curSt==="heat"&&plan.last.dev&&indHeaters(room).indexOf(plan.last.dev)>=0?plan.last.dev:null)||(seg[0].dev&&th.heat[seg[0].dev]?seg[0].dev:indPickHeat(room,seg.length,minOut)),E=IND_EQ[dev],lim=bd.lo,start=p.s===0?"now":addH(p.s,th.heat[dev]?0:E.lead);
    if(p.s===0&&plan.curSt==="heat"){
      line(E.e||"🔥","Keep the heating going until "+indHr(fc,H[p.e].i+1),
        "The room’s at "+indDeg(H[0].R)+" with it on. Off now, it would "+(indDeg(lowR)===indDeg(lim)?"drop just under your ":"drop to about "+indDeg(lowR)+", under your ")+indDeg(lim)+(bd.sleep?" for sleeping":"")+"."+(cut(p)||(room.heatSet!=null&&room.heatSet<lim&&!indBurns(dev))?"":reach(p,1,lim,th.heat[dev]))+(dev==="wood"||dev==="fire"?(midSleep(p.e+1)?" Load it so it burns down around "+indHr(fc,H[p.e].i+1)+"; the room holds its warmth from then until you get up.":""):timerOff(p,"its",true)),"#b05010");
      return;
    }
    // A fire can't be lit in your sleep: light it before bed instead
    if((dev==="wood"||dev==="fire")&&midSleep(p.s)){var bb=bedBefore(p.s);start="bedtime ("+indHr(fc,H[Math.max(0,bb-1)].i+1)+")";}
    var head,body="Without it the room would "+(indDeg(lowR)===indDeg(lim)?"drop just under your ":"drop to about "+indDeg(lowR)+", under your ")+indDeg(lim)+(bd.sleep?" for sleeping":"")+"."+(cut(p)||(room.heatSet!=null&&room.heatSet<lim&&!indBurns(dev))?"":reach(p,1,lim,th.heat[dev]));
    if(dev==="wood"){head=(p.s===0?"Light the wood heater now":"Light the wood heater by "+start)+" — cold until "+indHr(fc,H[p.e].i+1);
      body+=th.heat.wood?(indHas(room,"woodFan")?" Run its fan to spread the heat.":""):" It takes an hour or two to warm the room"+(indHas(room,"woodFan")?"; run its fan to spread the heat.":".");}
    else if(dev==="fire"){head=(p.s===0?"Light the fire now":"Light the fire by "+start)+" — cold until "+indHr(fc,H[p.e].i+1);
      body+=" An open fire mostly warms the area in front of it and draws cold air in elsewhere, so close doors to other rooms.";}
    else{var nm=dev==="rcac"?"Air conditioner on heat":dev==="portableHeat"?"Portable unit on heat":"Heater";
      var recH=indHeatRec(bd);
      body+=room.heatSet==null?" Set it to "+indDeg(recH)+".":room.heatSet<lim?" Your usual "+indDeg(room.heatSet)+" is below that, so set it to "+indDeg(recH)+".":"";
      head=midSleep(p.s)?nm+": set its timer to come on at "+indHr(fc,H[p.s].i)+(cut(p)||!H[p.e+1].asleep?"":" and off at "+indHr(fc,H[p.e].i+1)):nm+" from "+start+(cut(p)?"":" to "+indHr(fc,H[p.e].i+1));
      body+=timerOff(p,"its",true);
      if(dev==="rcac"&&indHas(room,"wood")&&seg.length<4)body+=" Reverse cycle suits a short top-up like this; for a long cold evening the wood heater is better value.";}
    line(E.e||"🔥",head,body,"#b05010","Without it the room would drop to about "+indDeg(lowR)+".");
  });
  indPeriods(H,"cold").forEach(function(p){cur=p.s;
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

// ── Chart: next 36 hours ───────────────────────────────────────────────────
var IND_ACT={window:{c:"#1f9bb8",e:"🪟",n:"Windows open"},cool:{c:"#2a6fd0",e:"❄️",n:"Aircon on"},evap:{c:"#2aa0b0",e:"💧",n:"Evaporative cooler"},
  fan:{c:"#62a8d6",e:"🌀",n:"Fan on"},heat:{c:"#d06020",e:"🔥",n:"Heating on"},hot:{c:"#c03020",e:"🥵",n:"Too warm"},cold:{c:"#5060c0",e:"🥶",n:"Too cold"}};
// The chart: the last 24 hours (outside, and the readings you logged) and the next 36 (the plan).
// It scrolls sideways; it opens at "Now", with history to the left.
var IND_RCOL={closed:"#6a7f95",window:"#1f9bb8",cool:"#2a6fd0",heat:"#d06020"};
function indChart(plan,fc,room){
  var H=plan.hours;if(H.length<3)return"";
  var T=fc.hourly.temperature_2m,i0=H[0].i,PAST=Math.min(24,i0),P=[];
  for(var k=-PAST;k<0;k++){var t=fc.hourly.time[i0+k];if(T[i0+k]==null)continue;P.push({k:k,i:i0+k,t:t,out:T[i0+k],band:indBand(room,t),asleep:indAsleep(room,t)});}
  var now=Date.now(),rd=(room.readings||[]).filter(function(r){return now-r.t<=PAST*3600000+1800000;})
    .map(function(r){return{h:(r.t-now)/3600000,tin:r.tin,st:r.st,t:r.t};});
  var all=P.concat(H.map(function(h,k){return{k:k,i:h.i,t:h.t,out:h.out,band:h.band,asleep:h.asleep,f:h};}));
  var vals=[];all.forEach(function(h){vals.push(h.out);if(h.band)vals.push(h.band.lo,h.band.hi);if(h.f)vals.push(h.f.Rn,h.f.Rc);});
  rd.forEach(function(r){vals.push(r.tin);});
  var lo=Math.floor(Math.min.apply(null,vals))-1,hi=Math.ceil(Math.max.apply(null,vals))+1;
  var pxh=9,x0=16,n=H.length,Wp=x0+(PAST+n-1)*pxh+8,top=26,Ht=176,pb=30,yB=Ht-pb;
  var x=function(k){return x0+(k+PAST)*pxh;},y=function(v){return top+(yB-top)*(hi-v)/(hi-lo);};
  var s="<svg viewBox='0 0 "+Wp+" "+Ht+"' class='ind-chart' id='ind-chart' role='img' aria-label='Room temperature: the last 24 hours and the next 36'>";
  // nights, comfortable range, history tint
  all.forEach(function(h){if(h.asleep)s+="<rect x='"+x(h.k).toFixed(1)+"' y='"+top+"' width='"+(pxh+0.3)+"' height='"+(yB-top)+"' class='ind-night'/>";});
  all.forEach(function(h){if(h.band)s+="<rect x='"+x(h.k).toFixed(1)+"' y='"+y(h.band.hi).toFixed(1)+"' width='"+(pxh+0.3)+"' height='"+(y(h.band.lo)-y(h.band.hi)).toFixed(1)+"' class='ind-band'/>";});
  if(PAST)s+="<rect x='"+x0+"' y='"+top+"' width='"+(x(0)-x0)+"' height='"+(yB-top)+"' class='ind-past'/><text x='"+(x(0)-4)+"' y='"+(top+9)+"' class='tk' text-anchor='end'>Earlier</text>";
  for(var v=Math.ceil(lo/5)*5;v<=hi;v+=5)s+="<line x1='"+x0+"' x2='"+(Wp-8)+"' y1='"+y(v).toFixed(1)+"' y2='"+y(v).toFixed(1)+"' class='gl'/>";
  all.forEach(function(h){var hr=parseInt(h.t.slice(11,13),10);if(hr%6!==0)return;
    var lab=hr===0?new Date(Date.parse(h.t.slice(0,10))).toLocaleDateString("en-AU",{weekday:"short",timeZone:"UTC"}):fcHourLabel(fc,h.i);
    s+="<line x1='"+x(h.k).toFixed(1)+"' x2='"+x(h.k).toFixed(1)+"' y1='"+yB+"' y2='"+(yB+3)+"' class='gl'/><text x='"+x(h.k).toFixed(1)+"' y='"+(yB+13)+"' class='tk"+(hr===0?" day":"")+"' text-anchor='middle'>"+lab+"</text>";});
  // what to do, along the top (future only)
  Object.keys(IND_ACT).forEach(function(a){var A=IND_ACT[a];
    indPeriods(H,a,a==="heat"?4:a==="window"?0:2).forEach(function(p){
      var xa=x(p.s),xb=x(Math.min(n-1,p.e+1)),wd=xb-xa;if(wd<18){xa=Math.max(x(0),(xa+xb)/2-9);wd=18;}
      s+="<rect x='"+xa.toFixed(1)+"' y='4' width='"+wd.toFixed(1)+"' height='16' rx='5' fill='"+A.c+"' opacity='0.92'/><text x='"+(xa+wd/2).toFixed(1)+"' y='15.5' class='ind-strip' text-anchor='middle'>"+A.e+(wd>=74?" "+A.n:"")+"</text>";});});
  // outside, past and future
  s+="<path d='"+all.map(function(h,j){return(j?"L":"M")+x(h.k).toFixed(1)+" "+y(h.out).toFixed(1);}).join("")+"' class='ind-out'/>";
  var path=function(key,cls){return"<path d='"+H.map(function(h,k){return(k?"L":"M")+x(k).toFixed(1)+" "+y(h[key]).toFixed(1);}).join("")+"' class='"+cls+"'/>";};
  s+=path("Rc","ind-rc")+path("Rn","ind-rn");
  // your readings, joined up, coloured by what was running
  if(rd.length){
    if(rd.length>1)s+="<path d='"+rd.map(function(r,j){return(j?"L":"M")+(x(0)+r.h*pxh).toFixed(1)+" "+y(r.tin).toFixed(1);}).join("")+"' class='ind-rdl'/>";
    rd.forEach(function(r){s+="<circle cx='"+(x(0)+r.h*pxh).toFixed(1)+"' cy='"+y(r.tin).toFixed(1)+"' r='3.6' fill='"+(IND_RCOL[r.st]||"#6a7f95")+"' class='ind-rd'/>";});
  }
  s+="<line x1='"+x(0)+"' x2='"+x(0)+"' y1='"+top+"' y2='"+yB+"' class='ind-nowl'/><text x='"+(x(0)+3)+"' y='"+(top+9)+"' class='tk now'>Now</text>";
  s+="<text x='"+(Wp-8)+"' y='"+(yB+26)+"' class='tk moon' text-anchor='end'>shaded = sleep hours</text>";
  s+="<g id='ind-cur' style='display:none'><line y1='"+top+"' y2='"+yB+"' class='ind-curl'/><circle r='3.5' class='ind-curd'/></g></svg>";
  // temperatures stay put on the left while the chart scrolls
  var ax="<svg viewBox='0 0 26 "+Ht+"' class='ind-axis' id='ind-axis'>";
  for(var v2=Math.ceil(lo/5)*5;v2<=hi;v2+=5)ax+="<text x='24' y='"+(y(v2)+3).toFixed(1)+"' class='tk' style='fill:var(--text-muted)' text-anchor='end'>"+indDeg(v2)+"</text>";
  ax+="</svg>";
  window._indChart={H:H,P:P,rd:rd,fc:fc,x0:x0,pxh:pxh,PAST:PAST,n:n,Wp:Wp,Ht:Ht,y:y};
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
    var g=document.getElementById("ind-cur"),gx=C.x0+(k+C.PAST)*C.pxh,txt,cy;
    if(k>=0){
      var h=C.H[k],A=IND_ACT[h.act];cy=C.y(h.Rn);
      txt="<b>"+(k===0?"Now":indHr(C.fc,h.i))+"</b> · room <b>"+indDeg(h.Rn)+"</b>"+(Math.abs(h.Rn-h.Rc)>=0.5?" ("+indDeg(h.Rc)+" if you do nothing)":"")
        +" · outside "+indDeg(h.out)+(A?" · "+A.e+" "+A.n.toLowerCase():h.act==="closed"?" · shut":"")+(h.fan?" + 🌀 fan":"")+(h.asleep?" · 🌙":"");
    }else{
      var ph=null;C.P.forEach(function(q){if(q.k===k)ph=q;});
      var near=null;C.rd.forEach(function(q){if(Math.abs(q.h-k)<=0.75&&(!near||Math.abs(q.h-k)<Math.abs(near.h-k)))near=q;});
      cy=near?C.y(near.tin):ph?C.y(ph.out):null;
      var lab=ph?fcHourLabel(C.fc,ph.i)+(fcMin(ph.t)>placeMinNow(C.fc)?" yesterday":""):"";
      txt="<b>"+lab+"</b>"+(ph?" · outside "+indDeg(ph.out):"")
        +(near?" · you logged <b>"+indDeg1(near.tin)+"</b> at "+new Date(near.t).toLocaleTimeString("en-AU",{hour:"numeric",minute:"2-digit"}).replace(" ","")+" ("+((IND_ST[near.st]||"").toLowerCase()||"closed up")+")":"")+(ph&&ph.asleep?" · 🌙":"");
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
var IND_ST={closed:"Closed up",window:"Window open",cool:"Air con cooling",heat:"Heating on"};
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
    var m=plan.m,adv=indAdvice(room,plan,r.fc),now=plan.hours[0];
    var startTxt=plan.from==="reading"?"measured "+indAgo(plan.last.t):"estimated";
    var html="<div class='washing-reason ind'>"+tabs
      +(msg?"<div class='ind-msg'>"+msg+"</div>":"")
      +(room.sleep&&room.sleep.on?indNightsChip(room):"")
      +"<div class='ind-now'><div><div class='ind-now-v'>"+indDeg1(now.R)+"</div><div class='ind-now-s'>"+indEsc(room.name)+" now, "+startTxt+"</div></div>"
      +"<div class='ind-now-o'>"+indDeg1(now.out)+"<span>outside"+(r.src==="wu"?" (station)":r.home.home?"":" here")+"</span></div></div>"
      +adv.map(function(a){return"<div class='ind-adv' style='border-color:"+hzRgba(a.col,0.45)+";background:"+hzRgba(a.col,0.08)+"'><div class='ind-adv-h' style='color:"+a.col+"'>"+a.icon+" "+a.head+"</div><div class='ind-adv-b'>"+a.body+"</div></div>";}).join("")
      +indChart(plan,r.fc,room)
      +"<div class='ind-sec'>Log a reading</div>"+indLogForm(room)
      +"<div class='ind-model'>"+indModelText(room,m,r.home,r)+indThermText(room,m)+"</div>"
      +"<div class='ind-actions'><button class='share-btn' onclick='indEdit(\""+room.id+"\")'>Edit room</button>"+((room.readings||[]).length?"<button class='share-btn' onclick='indHistory(\""+room.id+"\")'>Readings ("+room.readings.length+")</button>":"")+"</div>"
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
function indDevShow(){var r=document.getElementById("ind-dev-row"),s=document.querySelector("input[name=ind-st]:checked");if(r)r.style.display=s&&s.value==="heat"?"":"none";}
// Say which heater an older reading was with
function indSetDev(id,t,d){var room=indRoom(id);if(!room||!d)return;room.readings.forEach(function(x){if(x.t===t)x.dev=d;});indPut(room);showToast("Saved");}
function indLogForm(room){
  var hs=indHeaters(room),lh=(room.readings||[]).filter(function(x){return x.st==="heat"&&x.dev&&hs.indexOf(x.dev)>=0;}).slice(-1)[0];
  return"<div class='ind-log'><div class='ind-row'><label for='ind-t'>Room temperature</label><input type='number' id='ind-t' step='0.1' inputmode='decimal'/><span class='unit'>"+unitSym()+"</span></div>"
    +"<div class='ind-row'><label for='ind-rh'>Humidity (optional)</label><input type='number' id='ind-rh' step='1' min='1' max='100' inputmode='numeric'/><span class='unit'>%</span></div>"
    +"<div class='ind-st' role='radiogroup' aria-label='How the room has been for the last hour or two'>"
    +Object.keys(IND_ST).map(function(k,i){return"<label><input type='radio' name='ind-st' value='"+k+"'"+(i===0?" checked":"")+" onchange='indDevShow()'/>"+IND_ST[k]+"</label>";}).join("")+"</div>"
    +(hs.length>1?"<div class='ind-row' id='ind-dev-row' style='display:none'><label for='ind-dev'>Which heating?</label>"+indDevSel(hs,(lh||{}).dev||hs[0],"id='ind-dev'")+"</div>":"")
    +"<div class='ind-hint'>Choose how the room has been for the last hour or two. Logging it when you turn something on or off, and again an hour or two later, teaches how fast the room changes.</div>"
    +"<button class='btn btn-p' style='width:100%' onclick='indLog()'>Save reading</button></div>";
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
function indLog(){
  var id=indSelId(),room=indRoom(id);if(!room)return;
  var tv=parseFloat(document.getElementById("ind-t").value),rh=parseFloat(document.getElementById("ind-rh").value);
  if(isNaN(tv)){showToast("Type the room temperature first");return;}
  var tin=useFahrenheit?fromDisp(tv):tv;
  if(tin<-5||tin>50){showToast("That temperature looks wrong");return;}
  var st=(document.querySelector("input[name=ind-st]:checked")||{}).value||"closed";
  var hs=indHeaters(room),de=document.getElementById("ind-dev"),dev=st!=="heat"?undefined:hs.length>1&&de&&de.value?de.value:hs[0];
  indForecast().then(function(r){
    var T=r.fc.hourly.temperature_2m,i=fcNowIdx(r.fc),e=null,es=null,lat=r.fc.latitude!=null?r.fc.latitude:-35;
    if(i>=0){
      e={};IND_TAUS.concat(IND_TAUW).forEach(function(tau){e[tau]=Math.round(indEma(T,i,tau)*100)/100;});
      es={};IND_FACES.forEach(function(f){var S=indSunSeries(r.fc,f,lat);es[f]={};IND_TAUS.forEach(function(tau){es[f][tau]=Math.round(indEma(S,i,tau)*1000)/1000;});});
    }
    return{e:e,es:es,out:i>=0?T[i]:null};
  },function(){return{e:null,es:null,out:null};}).then(function(o){
    room=indRoom(id);if(!room)return;
    room.readings=(room.readings||[]).concat([{t:Date.now(),tin:Math.round(tin*10)/10,rh:isNaN(rh)?null:Math.round(rh),st:st,out:o.out,e:o.e,es:o.es,set:st==="cool"?room.acSet:st==="heat"&&!indBurns(dev)?room.heatSet:undefined,dev:dev}]).slice(-IND_MAX);
    indPut(room);
    indRender(o.e?"Saved. "+(st==="closed"?"Closed-up readings teach it the most.":st==="window"?"Window readings teach it how fast the room follows outside air.":"Compared with the readings either side, this teaches it how fast the "+(st==="cool"?"aircon cools":"heating warms")+" the room."):"Saved, but the forecast wasn’t available, so this one can’t be used for learning.");
  });
}
function indHistory(id){
  var room=indRoom(id);if(!room)return;
  var R=(room.readings||[]).slice().reverse(),hs=indHeaters(room);
  document.getElementById("pop-body").innerHTML="<div class='washing-reason ind'><div class='ind-sec' style='margin-top:0'>"+indEsc(room.name)+": readings</div>"
    +"<table class='ind-hist'><thead><tr><th>When</th><th>Room</th><th>Out</th><th>State</th><th></th></tr></thead><tbody>"
    +R.map(function(x){return"<tr><td>"+new Date(x.t).toLocaleString("en-AU",{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})+"</td><td>"+indDeg1(x.tin)+(x.rh!=null?"<br><small>"+x.rh+"%</small>":"")+"</td><td>"+(x.out!=null?indDeg(x.out):"—")+"</td><td>"+(x.st==="heat"&&hs.length>1?indDevSel(hs,hs.indexOf(x.dev)>=0?x.dev:"","aria-label='Which heating' style='max-width:120px' onchange='indSetDev(\""+id+"\","+x.t+",this.value)'"):IND_ST[x.st])+"</td><td><button class='star-item-del' aria-label='Delete reading' onclick='indDelReading(\""+id+"\","+x.t+")'>&#10005;</button></td></tr>";}).join("")
    +"</tbody></table><div class='ind-actions'><button class='share-btn' onclick='indRender()'>← Back</button></div></div>";
}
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
    +"<div class='ind-sec'>Heating and cooling</div>"+eq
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
  room.type=g("ind-type").value;room.win=g("ind-win").checked;room.face=g("ind-face").value;room.eq={};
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
