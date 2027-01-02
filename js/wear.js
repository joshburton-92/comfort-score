// Comfort Score · wear.js — What to wear: the dialog, the hourly and day versions, and its preferences
// Loaded by index.html after air.js (classic script, deferred). All names are global.
//
// Clothes are picked hour by hour from temperature, humidity, wind, rain and snow, shifted by how you run and how hard
// you're working. The inner number that picks them (wearNeed) is never shown: people see air temperatures only.

// ── Preferences ────────────────────────────────────────────────────────────
// One saved setting, so it syncs and backs up with everything else. own holds only what differs from the defaults.
var WEAR_KEY="wear_prefs";
var WEAR_ITEMS=[["shorts","Shorts",1],["skirt","Dress or skirt",0],["singlet","Singlet",1],["jumper","Jumper or hoodie",1],["light","Light jacket",1],["wind","Windproof jacket",1],["rain","Raincoat",1],["umb","Umbrella",1],["coat","Warm coat",1],["puffer","Puffer jacket",1],["therm","Thermals",1],["beanie","Beanie",1],["scarf","Scarf",1],["gloves","Gloves",1],["hat","Sun hat",1],["sandal","Sandals or thongs",1],["boots","Waterproof boots",1]];
function wearPrefs(){
  var p={run:0,shorts:24,act:"walk",rain:"any",burn:false,own:{}};
  try{
    var o=JSON.parse(localStorage.getItem(WEAR_KEY)||"{}")||{};
    if(o.run===-1||o.run===1)p.run=o.run;
    if(typeof o.shorts==="number"&&o.shorts>=5&&o.shorts<=45)p.shorts=o.shorts;
    if(/^(still|walk|work)$/.test(o.act))p.act=o.act;
    if(/^(any|jacket|umb)$/.test(o.rain))p.rain=o.rain;
    p.burn=!!o.burn;if(o.own&&typeof o.own==="object")p.own=o.own;
  }catch(e){}
  return p;
}
function wearOwns(p,k){
  if(k in p.own)return!!p.own[k];
  for(var i=0;i<WEAR_ITEMS.length;i++)if(WEAR_ITEMS[i][0]===k)return!!WEAR_ITEMS[i][2];
  return true;
}
function wearSet(k,v){
  var p=wearPrefs();
  if(k==="own")p.own[v]=!wearOwns(p,v);else p[k]=v;
  try{localStorage.setItem(WEAR_KEY,JSON.stringify(p));}catch(e){showToast("Couldn’t save — storage is full or blocked");}
  wearPrefsRender();
}
function wearShorts(el){
  var v=parseFloat(el.value);if(isNaN(v))return wearPrefsRender();
  wearSet("shorts",Math.max(5,Math.min(45,Math.round((useFahrenheit?(v-32)/1.8:v)*2)/2)));
}
function wearSeg(k,cur,opts){
  return"<div class='set-seg' role='group'>"+opts.map(function(o){
    var v=typeof o[0]==="number"?o[0]:"\""+o[0]+"\"";
    return"<button type='button' class='unit-btn"+(o[0]===cur?" active":"")+"' aria-pressed='"+(o[0]===cur)+"' onclick='wearSet(\""+k+"\","+v+")'>"+o[1]+"</button>";}).join("")+"</div>";
}
function wearPrefsRender(){
  var el=document.getElementById("wear-prefs");if(!el)return;
  var p=wearPrefs(),row=function(l,sm,c){return"<div class='set-row'><div class='set-row-l'>"+l+(sm?"<small>"+sm+"</small>":"")+"</div>"+c+"</div>";};
  el.innerHTML=row("I run","",wearSeg("run",p.run,[[-1,"Cold"],[0,"Average"],[1,"Warm"]]))
    +"<div class='set-row'><label class='set-row-l' for='wear-shorts'>Shorts from<small>The air temperature you’d wear them at</small></label><span class='wear-num'><input type='number' id='wear-shorts' step='1' value='"+Math.round(toDisp(p.shorts))+"' onchange='wearShorts(this)'/>"+unitSym()+"</span></div>"
    +row("Usually I’m","",wearSeg("act",p.act,[["still","Still"],["walk","Walking"],["work","Working hard"]]))
    +row("In the rain","",wearSeg("rain",p.rain,[["any","Either"],["jacket","Jacket"],["umb","Umbrella"]]))
    +"<div class='set-row'><label class='set-row-l' for='wear-burn'>I burn easily<small>Suggests long sleeves and long pants when the UV is 3 or more</small></label><input type='checkbox' class='wear-ck' id='wear-burn'"+(p.burn?" checked":"")+" onchange='wearSet(\"burn\",this.checked)'/></div>"
    +"<div class='set-row-l wear-own-h'>Things I wear<small>Turn off anything you don’t own or wouldn’t wear, and it won’t be suggested</small></div><div class='wear-own'>"
    +WEAR_ITEMS.map(function(x){var on=wearOwns(p,x[0]);return"<button type='button' class='liv-map-btn"+(on?" active":"")+"' aria-pressed='"+on+"' onclick='wearSet(\"own\",\""+x[0]+"\")'>"+(on?"✓ ":"")+x[1]+"</button>";}).join("")+"</div>";
  if(typeof setSums==="function")setSums();
}
function wearSum(){
  var p=wearPrefs(),off=0;WEAR_ITEMS.forEach(function(x){if(x[2]&&!wearOwns(p,x[0]))off++;});
  return[p.run<0?"runs cold":p.run>0?"runs warm":"",wearOwns(p,"shorts")?"shorts from "+airDeg(p.shorts):"no shorts",p.burn?"burns easily":"",off?off+(off===1?" item":" items")+" off":""].filter(Boolean).join(", ");
}

// ── The hours ──────────────────────────────────────────────────────────────
function wearHour(fc,i){
  var H=fc.hourly,g=function(k){var a=H[k];return a&&a[i]!=null?a[i]:null;},t=g("temperature_2m"),dp=g("dew_point_2m");
  if(t==null||dp==null)return null;
  var q=window._AQ&&window._AQ.hourly,k=q&&q.time?q.time.indexOf(H.time[i]):-1,rs=fcRainSnow(g("precipitation")||0,fcSnowCm(H,i));
  return wearFill({i:i,iso:H.time[i],h:+H.time[i].slice(11,13),t:t,dp:Math.min(dp,t),w:g("wind_speed_10m")||0,g:g("wind_gusts_10m")||0,c:g("weather_code"),mm:rs.rain,cm:rs.snow,all:g("precipitation")||0,uv:g("uv_index")||0,aq:k>=0&&q.us_aqi?q.us_aqi[k]||0:0});
}
function wearFill(x){
  x.snow=x.cm>0||x.c>=71&&x.c<=77||x.c===85||x.c===86;
  x.ice=x.c===56||x.c===57||x.c===66||x.c===67;
  x.storm=x.c>=95;
  x.wet=!x.snow&&(x.mm>=0.2||x.ice);
  x.gusty=x.w>=25||x.g>=50;
  return x;
}
// From the hour that starts at i0. live: the first hour is what's being measured now, not the forecast
function wearRange(fc,i0,n,live){
  var o=[];
  for(var i=i0;i<i0+n&&i<fc.hourly.time.length;i++){var x=wearHour(fc,i);if(x)o.push(x);}
  var L=window._LW;
  if(live&&o.length&&L&&L.temp!=null&&!isNaN(L.temp)&&L.effDP!=null&&!isNaN(L.effDP)){
    var a=o[0];a.t=L.temp;a.dp=Math.min(L.effDP,L.temp);a.w=L.wind||0;a.g=L.gust||0;
    if(L.wxCode!=null)a.c=L.wxCode;
    if(L.rain!=null&&!isNaN(L.rain)&&a.cm<=0)a.mm=L.rain;
    // A shower between readings: the sky code says it's raining even though nothing has been measured yet
    if(a.mm<0.2&&(a.c>=61&&a.c<=67||a.c>=80&&a.c<=82||a.c>=95))a.mm=0.2;
    wearFill(a);
  }
  return o;
}
// How much clothing an hour calls for, 0 (as little as possible) to 7 (everything). It goes by the air temperature against
// your own "I feel cold below", shifted by how you run and how active you are: no layer is suggested at or above that.
// Wind and humidity don't make a mild hour count as colder: wearBreezy puts a light jacket over the T-shirt instead. Below
// your setting wind is met with something windproof (wearTops), and only under about 12° can it add one step. At the hot end humidity still counts, as it decides how loose and light to go.
function wearNeed(x,p,s){
  var a=x.t+0.33*airEs(x.dp)-0.7*Math.min(x.w,22)/3.6-4+p.run*2.5+(p.act==="still"?-1.5:p.act==="work"?4:0),d=wearOver(x,p,s);
  if(coldTier(x.t,x.w)>0)return 7;
  if(d>=0)return a>=s.thi+3?0:1;
  var n=d>=-1.5?2:d>=-6?3:d>=-11?4:d>=-18?5:d>=-33?6:7;
  return x.t<12&&n<6&&a-s.tlo<[0,0,-3,-8,-13,-20][n]-2?n+1:n;
}
// Degrees above your "I feel cold below", allowing for how you run and what you're doing
function wearOver(x,p,s){return x.t+p.run*2.5+(p.act==="still"?-1.5:p.act==="work"?4:0)-s.tlo;}
// Warm enough for a T-shirt, but windy enough to feel cool in one
function wearBreezy(x,p,s){var d=wearOver(x,p,s);return!x.wet&&!x.snow&&wearNeed(x,p,s)===1&&(x.w>=30?d<4:x.w>=20&&d<3);}
function wearShell(p){return wearOwns(p,"light")?"light jacket":wearOwns(p,"wind")?"windproof jacket":wearOwns(p,"jumper")?"light jumper":"light layer";}

// ── Clothes ────────────────────────────────────────────────────────────────
function wearA(n){return/^(your|something|an? |the )/i.test(n)||/s$/.test(n)?n:(/^[aeiou]/i.test(n)?"an ":"a ")+n;}
function wearAnd(a){return a.length<2?a[0]||"":a.slice(0,-1).join(", ")+" and "+a[a.length-1];}
function wearUp(s){return s.charAt(0).toUpperCase()+s.slice(1);}
function wearPick(a,seed){return a[Math.abs(seed)%a.length];}
function wearRainGear(p,x){
  var j=wearOwns(p,"rain"),u=wearOwns(p,"umb"),blow=x.w>=35||x.g>=60;
  if(u&&!blow&&!x.storm&&!x.ice&&(p.rain==="umb"||!j))return"umbrella";
  if(j)return p.rain==="any"&&u&&x.w<20&&!x.storm&&!x.ice?"raincoat or umbrella":"raincoat";
  return"something waterproof";
}
function wearWarm(p){return wearOwns(p,"puffer")&&!wearOwns(p,"coat")?"puffer jacket":wearOwns(p,"coat")?"warm coat":"your warmest jacket";}
// Upper body for an hour, inside out. Each piece: {k kind, n name}
function wearTops(x,n,p,cover){
  var o=[],mid=wearOwns(p,"jumper")?"jumper":"an extra layer",wind=x.gusty&&!x.wet&&!x.snow;
  if(n===0)o.push({k:"base",n:cover?"loose long sleeves":wearOwns(p,"singlet")?"singlet or loose T-shirt":"loose T-shirt"});
  else if(n===1){o.push({k:"base",n:cover?"light long sleeves":"T-shirt"});if(wearBreezy(x,p,gs()))o.push({k:"jacket",n:wearShell(p)});}
  else if(n===2)o.push({k:"base",n:"long sleeves"});
  else{
    if(n>=6)o.push(wearOwns(p,"therm")?{k:"therm",n:"thermals"}:{k:"base",n:"long sleeves"});
    o.push({k:"mid",n:mid});
    if(n===4&&!wind&&!x.wet&&!x.snow)o.push({k:"jacket",n:wearOwns(p,"light")?"light jacket":wearWarm(p)});
    if(n>=5||x.snow)o.push({k:"coat",n:x.snow&&wearOwns(p,"coat")?"warm waterproof coat":wearWarm(p)});
  }
  if(wind&&n>=2&&n<=4)o.push({k:"wind",n:wearOwns(p,"wind")?"windproof jacket":wearOwns(p,"rain")?"raincoat":"your most windproof jacket"});
  else if(wind&&n>=5&&wearOwns(p,"wind")&&x.w>=30)o.push({k:"wind",n:"windproof layer"});
  if(x.wet)o.push({k:"wet",n:wearRainGear(p,x)});
  else if(x.snow&&!wearOwns(p,"coat"))o.push({k:"wet",n:wearOwns(p,"rain")?"raincoat":"something waterproof"});
  return o;
}
function wearLegs(x,n,p,cover){
  if(n>=6)return wearOwns(p,"therm")?"Warm pants over thermals":"Your warmest pants";
  if(n>=4||x.snow)return"Warm long pants";
  if(n>=2&&!wearOwns(p,"skirt"))return x.t>=20?"Light long pants":"Long pants";   // long sleeves on top: never with shorts
  var sh=n<2&&wearOwns(p,"shorts"),sk=wearOwns(p,"skirt");
  if(x.t>=p.shorts&&!cover&&(sh||sk))return sh&&sk?"Shorts, dress or skirt":sh?"Shorts":"Dress or skirt";
  return x.t>=22||cover?"Light, loose long pants":sk&&x.t>=18?"Long pants, dress or skirt":"Long pants";
}
function wearFeet(x,n,p,wetAll){
  var bt=wearOwns(p,"boots");
  if(x.snow)return bt?"Waterproof boots, warm socks":"Waterproof shoes with grip, warm socks";
  if(x.ice)return"Shoes with good grip";
  if(wetAll)return p.act==="work"&&bt?"Waterproof boots":x.t>=24?"Shoes that can get wet":bt&&x.t<14?"Waterproof boots":"Waterproof shoes";
  if(n>=5)return"Warm socks and boots";
  if(p.act==="work")return"Sturdy closed shoes";
  return x.t>=Math.max(p.shorts,22)&&wearOwns(p,"sandal")?"Sandals or light shoes":"Closed shoes";
}

// ── The plan ───────────────────────────────────────────────────────────────
// hs: the hours you're out. b: the one to dress for. ahead: the hours after, looked at but not planned for.
// how: "out" (a stretch from now), "hour" (one hour) or "day"
function wearPlan(hs,b,ahead,how){
  var p=wearPrefs(),s=gs(),x=hs[b],n=wearNeed(x,p,s),seed=+x.iso.slice(8,10)*3+x.h,deg=airDeg,day0=hs[0].iso.slice(0,10);
  var at=function(y){return(how!=="day"&&y.iso.slice(0,10)!==day0&&y.h>=5?"tomorrow ":"")+airHr(y.iso);};
  var i,y,uv=null,aq=x,wetN=0,wetMM=0,first=null,peak=null,storm=null,cold=x,cn=n,snow=null,gust=x,wb=x,lo=x,hyp=null;
  for(i=0;i<hs.length;i++){
    y=hs[i];
    if(!uv||y.uv>uv.uv)uv=y;if(y.aq>aq.aq)aq=y;if(y.w>gust.w)gust=y;
    if(airWB(y.t,y.dp)>airWB(wb.t,wb.dp))wb=y;
    if(coldTier(y.t,y.w)>coldTier(lo.t,lo.w))lo=y;
    if(!hyp&&hypoHour(y.t,y.w,y.c,y.all))hyp=y;
    if(y.storm&&!storm)storm=y;if(y.snow&&!snow)snow=y;
    if(y.wet){wetN++;wetMM+=y.mm;if(!first)first=y;if(!peak||y.mm>peak.mm)peak=y;}
    var m=wearNeed(y,p,s);if(m>cn||m===cn&&m>n&&y.t<cold.t){cn=m;cold=y;}
  }
  if(first&&!first.ice&&wetMM<0.5&&!x.wet)first=null;             // a stray spot isn't worth dressing for
  var danger="",link=function(html,tx){var a=/onclick='([^']+)'/.exec(html);return a?"<button type='button' class='air-a' onclick='"+a[1]+"'>"+tx+" ›</button>":"";},bk=how==="hour"?"h":null;
  if(airWB(wb.t,wb.dp)>=WB_DANGER)danger="<b>Too hot and humid for clothing to fix.</b> Sweat can’t cool you properly"+(wb===x?"":" around "+at(wb))+", so keep out of it if you can. "+link(wetBulbPill(wb.t,wb.dp,bk),"What to do");
  else if(coldTier(lo.t,lo.w))danger="<b>Bare skin can freeze"+(lo===x?"":" from about "+at(lo))+".</b> Cover every bit of it, face included, and keep trips outside short. "+link(coldPill(lo.t,lo.w,bk),"What to do");
  else if(hyp)danger="<b>Cold, wet and windy"+(hyp===x?"":" from about "+at(hyp))+".</b> Staying dry matters more than anything else here, and cotton is the wrong choice once it’s wet. "+link(hypoPill(hyp.t,hyp.w,hyp.c,hyp.all,bk),"What to do");
  else if(x.t>=40)danger="<b>Dangerous heat.</b> Go out early or late if you can, carry water, and find shade or air conditioning for breaks.";

  // The last of the afternoon sun shouldn't dress you for a whole night out: mention it, don't pack for it
  var uvN=0,uvEnd=null;hs.forEach(function(y,i){if(y.uv>=3){uvN++;uvEnd=hs[i+1]||null;}});
  var lastSun=how==="out"&&uv.uv>=3&&uv.uv<6&&uvN<=2&&hs.length>=4&&hs[0].h>=12&&!p.burn;
  // Sleeves in the sun are for people who say they burn easily, and always with long pants. Everyone else gets sunscreen
  // advice instead, so an hour and its whole day agree however high the UV peaks.
  var sunny=uv.uv>=3&&!lastSun,cover=sunny&&p.burn,wetNow=x.wet||x.snow;
  // Warm rain on a muggy day: a raincoat only makes you wet from the inside
  var soak=x.wet&&x.t>=26&&x.dp>=22&&!storm&&x.w<40&&!danger;
  var dress=soak?Object.assign({},x,{wet:false}):x;
  var tops=wearTops(dress,n,p,cover&&n<=1),legs=wearLegs(dress,n,p,cover&&n<=1),feet=wearFeet(x,n,p,wetNow||(first&&wetMM>=2));
  var tooHot=n===0&&(x.t>45||x.t>35&&x.dp>25),names=tops.map(function(o,j){return j?wearA(o.n):o.n;});
  var head=tooHot&&!sunny?"As little as you can get away with":n>=7?"Everything warm you’ve got":wearAnd(names)+(n<=1&&/^(Shorts|Dress)/.test(legs)&&!wetNow&&names.length===1?" with "+legs.charAt(0).toLowerCase()+legs.slice(1):"");
  if(soak)head="T-shirt, and honestly, just get wet 🌧️";
  head=wearUp(head);

  // Why: the main thing about this hour
  var mug=x.dp>=18&&x.t>=22,dry=airRH(x.t,x.dp),T=deg(x.t),why;
  var opening=how==="day"?"Around "+at(x)+" it’s ":how==="hour"?"":"It’s ";
  var say=function(a){var z=wearPick(a,seed);return opening?opening+z.charAt(0).toLowerCase()+z.slice(1):z;};
  if(soak)why=say([T+" with warm, muggy rain. A raincoat would just make you wet from the inside."]);
  else if(n>=7)why=say([T+(x.w>=10?" with wind on top":"")+". Wear several thinner layers under the thickest coat you own, and leave no gaps at the neck, wrists or ankles."]);
  else if(x.ice)why=say([T+" with freezing rain, so paths and steps will be like glass. Go slowly, or wait it out."]);
  else if(tooHot&&airWB(x.t,x.dp)<WB_DANGER)why=say([T+(mug?" and dripping with humidity":"")+". Honestly, it’s too hot for any clothes at all"+(sunny?", but the sun has other ideas. Keep them loose, light and pale.":".")]);
  else if(x.snow)why=say([T+" with snow. A dry outer layer matters as much as a warm one: melted snow soaks through wool and denim."]);
  else if(x.wet&&x.gusty)why=say([T+" with wind driving the rain sideways, so "+(wearOwns(p,"umb")&&p.rain!=="jacket"?"leave the umbrella at home.":"do up the hood.")]);
  else if(x.wet)why=say(n<=1?[T+" and wet, but warm enough that you only need to keep the rain off.",T+" with rain. Light clothes that dry fast will do."]:[T+" and wet. "+(n>=4?"Put the waterproof on the outside and keep the warm layer dry.":"You’ll warm up under a waterproof, so go easy on the layers.")]);
  else if(x.gusty&&n>=2)why=say(x.w>=40?[T+", but it’s blowing hard enough to strip the warmth off you. Do everything up."]:[T+", but the wind will go straight through a knit.",T+", and the wind is the real problem. Block that and you’ll be fine."]);
  else if(n>=6)why=say([T+". Trap warm air with layers, and don’t forget your hands and ears."]);
  else if(n>=4)why=say(dry>=85&&x.t<12?[T+" and damp, which gets into your clothes and chills you. Wool beats cotton today."]:[T+". Proper jacket weather, though you may shed a layer once you’re moving.",T+". Warm on the outside with a layer you can peel off underneath works best."]);
  else if(n===3)why=say([T+". Too cool for short sleeves, not cold enough for a coat.",T+". Jumper weather, plain and simple."]);
  else if(n===2)why=say([T+". Fine in the sun, a bit fresh in the shade.",T+". Nearly T-shirt weather, but not quite for you."].slice(x.uv>=1?0:1));
  else if(mug)why=say([T+" and muggy, so sweat hangs around. Loose and breathable beats anything fitted.",T+" and sticky. Linen or light cotton will feel far better than anything synthetic."]);
  else if(n===0)why=say(dry<30?[T+" and dry, so sweat dries off quickly. Loose, light-coloured clothes keep the sun off without trapping heat."]:[T+". Keep it loose, light and pale."]);
  else if(wearBreezy(x,p,s))why=say([T+", but the breeze takes the warmth out of it. A light layer over your T-shirt is enough."]);
  else why=say(x.gusty?[T+" with a good breeze. Warm enough not to need a layer, though you’ll notice it in the shade."]:[T+". Easy weather to dress for.",T+". Nothing to think about here: wear what you like.",T+". T-shirt weather."]);
  if(how==="hour"&&!opening)why=wearUp(why);

  // What changes while you're out
  var next=[],take=[],have=tops.map(function(o){return o.k;}),after=hs.indexOf(cold)>b,add=function(z){if(take.indexOf(z)<0)take.push(z);};
  var brz=n<=1&&cn<=1&&!wearBreezy(x,p,s)?hs.filter(function(y){return wearBreezy(y,p,s);}):[],bz=brz.filter(function(y){return hs.indexOf(y)>b;})[0]||brz[0]||null;
  if(bz)add(wearShell(p));
  if(cn>n||bz){
    var ct=wearTops(Object.assign({},cold,{wet:false,snow:false}),cn,p,false).filter(function(o){return have.indexOf(o.k)<0&&o.k!=="base"&&o.k!=="therm"&&!(o.k==="jacket"&&have.indexOf("coat")>=0);}).map(function(o){return o.k==="jacket"&&(have.indexOf("wind")>=0||have.indexOf("wet")>=0)?{k:"mid",n:"extra warm layer"}:o;});
    if(cn===2)ct=n<=1?[{k:"jacket",n:wearShell(p)}]:[{k:"mid",n:wearOwns(p,"jumper")?"light jumper":"long-sleeved layer"}];
    ct.forEach(function(o){add(o.n);});
    var bi=hs.indexOf(cold),jump=null;
    for(i=Math.max(b,0)+1;i<hs.length;i++){var k=Math.max(b,i-3);if(hs[k].t-hs[i].t>=7&&(hs[i].w>=18||hs[i].t<hs[b].t-7)&&hs[i].h>=10&&hs[i].h<=22){jump=[hs[k],hs[i]];break;}}
    var chg=jump?"A cool change takes it from "+deg(jump[0].t)+" to "+deg(jump[1].t)+" by about "+at(jump[1]):"";
    if(bz){
      var lay=wearA(wearShell(p)),late=hs.indexOf(bz)>b;
      next.push(!late?"It starts cool and breezy, at "+deg(bz.t)+" around "+at(bz)+", so begin with "+lay+" over your T-shirt."
        :jump?chg+", and the breeze will make that feel cool, so take "+lay+" to put over your T-shirt."
        :"It’s "+deg(bz.t)+" and breezy by "+at(bz)+", so take "+lay+" to put over your T-shirt.");
    }else if(cn<2){if(jump)next.push(chg+", which is still warm enough without a layer.");}
    else if(jump&&after)next.push(chg+(cold.t<jump[1].t-0.9?", then "+deg(cold.t)+" by "+at(cold):"")+(ct.length?", so take "+wearAnd(ct.map(function(o){return wearA(o.n);}))+" for later.":", so do everything up."));
    else if(after)next.push((x.t-cold.t>=2?wearPick(["It drops to "+deg(cold.t)+" by "+at(cold),"It’s down to "+deg(cold.t)+" by "+at(cold)],seed):"It gets "+(cold.w>x.w+8?"windier":"colder")+" by "+at(cold))+(ct.length?", so take "+wearAnd(ct.map(function(o){return wearA(o.n);}))+" for later.":", so do everything up."));
    else next.push("It starts cooler, at "+deg(cold.t)+" around "+at(cold)+(ct.length?", so begin with "+wearAnd(ct.map(function(o){return wearA(o.n);}))+" and shed it as the day warms.":"."));
  }else if(how!=="hour"&&hs.length>2){
    var hot=hs.reduce(function(a,c,j){return j>b&&c.t>a.t?c:a;},x),hn=wearNeed(hot,p,s);
    if(n-hn>=2)next.push("It warms up to "+deg(hot.t)+" by "+at(hot)+", so wear layers you can take off and carry.");
  }
  if(first&&!x.wet&&!soak){
    var gear=wearRainGear(p,Object.assign({},peak,{w:Math.max(first.w,peak.w),g:Math.max(first.g,peak.g),storm:!!storm})),warmWet=first.t>=26&&first.dp>=22&&!storm&&first.w<40;
    var amt=wetMM<2?"Light rain":wetMM<10?"Rain":"Heavy rain";
    next.push(amt+(hs.indexOf(first)<b?" early, around ":" from about ")+at(first)+(peak!==first&&peak.mm>=2?", heaviest around "+at(peak):"")+(wetMM>=1?" (about "+Math.round(wetMM)+" mm in all)":"")+(warmWet?". It’s warm rain, so honestly, just get wet.":gear==="something waterproof"?".":gear==="raincoat"&&peak.w>=35&&p.rain!=="jacket"&&wearOwns(p,"umb")?", and too windy for an umbrella.":"."));
    if(!warmWet)add(gear);
  }
  if(snow&&!x.snow){next.push("Snow from about "+at(snow)+".");add(wearOwns(p,"boots")?"waterproof boots":"something waterproof");}
  if(p.act==="work"&&n>=3&&n<7)next.push("You’ll heat up once you’re working, so open up or drop a layer before you sweat.");
  if(ahead&&ahead.length&&!next.length){
    var A=ahead.reduce(function(a,c){return wearNeed(c,p,s)>wearNeed(a,p,s)?c:a;},x),R=null;
    for(i=0;i<ahead.length&&!R;i++)if(ahead[i].mm>=0.5&&ahead[i].wet)R=ahead[i];
    var bits=[];if(wearNeed(A,p,s)>Math.max(n,1)&&x.t-A.t>=2)bits.push("it’s "+deg(A.t)+" by "+at(A));else if(n<=1&&!wearBreezy(x,p,s)){var bA=ahead.filter(function(y){return wearBreezy(y,p,s);})[0];if(bA)bits.push("it’s "+deg(bA.t)+" and breezy by "+at(bA));}if(R&&!x.wet)bits.push("rain is due from about "+at(R));
    if(bits.length)next.push("If you’re staying out, "+bits.join(" and ")+".");
  }

  // Extras
  var ex=[],notes=[],o=function(k,nm){if(wearOwns(p,k))ex.push(nm);};
  if(n>=5||n===4&&(x.t<8||x.t<11&&x.gusty)){o("beanie","beanie");if(n>=5||x.t<5)o("gloves","gloves");if(x.gusty||n>=6)o("scarf","scarf");}
  else if(cn>=5&&how!=="hour"){if(wearOwns(p,"beanie"))add("beanie");if(wearOwns(p,"gloves"))add("gloves");}
  if(sunny){
    o("hat","sun hat");ex.push("sunnies");ex.push("sunscreen");
    var act="showUVPop(\""+uv.iso.slice(0,10)+"\","+(how==="hour"?uv.uv+",\"h\"":"null")+")";
    notes.push("<button type='button' class='wear-n' onclick='"+act+"'><i>☀️</i><span><b>UV "+Math.round(uv.uv)+(uv===x||how==="hour"?"":" around "+at(uv))+".</b> "+(uv.uv>=11?"Skin burns within minutes. Stay in the shade, and cover your arms and legs if you can’t.":p.burn?"You burn easily, so sleeves beat sunscreen alone. Reapply every two hours.":uv.uv>=8?"SPF 50 on your arms, legs, neck and ears, topped up every two hours. Shade when you can.":uv.uv>=6?"Hat, SPF 50 and shade when you can.":x.t<18?"It can burn even though it isn’t hot.":"Enough to burn, so sunscreen and a hat.")+" ›</span></button>");
  }
  if(lastSun)notes.push("<button type='button' class='wear-n' onclick='showUVPop(\""+uv.iso.slice(0,10)+"\",null)'><i>☀️</i><span><b>UV "+Math.round(uv.uv)+" for now.</b> Sunscreen if you’re heading out straight away"+(uvEnd?". It’s low enough to ignore by "+at(uvEnd):"")+". ›</span></button>");
  var plain=function(e,h){notes.push("<div class='wear-n'><i>"+e+"</i><span>"+h+"</span></div>");};
  if(storm)plain("⛈️","<b>Storms possible"+(storm===x?"":" from about "+at(storm))+".</b> No clothing helps with lightning, so be ready to go inside.");
  if(aq.aq>100){if(aq.aq>150)ex.push("P2 mask");plain("😷","<b>"+(aq.aq>150?"The air is unhealthy":"Air quality is poor")+(aq===x?"":" around "+at(aq))+".</b> "+(aq.aq>150?"Wear a well-fitted P2 mask outside. Cloth and surgical masks don’t stop smoke.":"If you have asthma or a heart or lung condition, wear a P2 mask or stay in."));}
  if(how!=="hour"&&typeof firePill==="function"&&window._FC){
    var fp=x.iso.slice(0,10)===fireDateIn(window._FC.timezone,Date.now())?firePill(window._FC):null;
    if(fp&&fp.alert&&x.h>=5&&!wetNow)notes.push("<button type='button' class='wear-n' onclick='"+/onclick='([^']+)'/.exec(fp.html)[1]+"'><i>🔥</i><span><b>High fire danger.</b> Working outside? Long sleeves and pants in cotton or wool, and leather boots. Synthetics melt. ›</span></button>");
  }
  if(x.t>=10&&(x.dp<2||dry<28)){ex.push("lip balm");plain("🌵","<b>Dry air.</b> Lips and skin will notice, so bring water too.");}
  if(!x.wet&&!x.snow&&x.t<=2&&x.h<10&&x.w<13&&n<7)plain("❄️","<b>Icy underfoot is possible.</b> Shoes with grip, and leave time to clear the windscreen.");
  take=take.filter(function(z){return ex.indexOf(z)<0;});
  return{n:n,head:head,why:why,next:next.join(" "),danger:danger,tops:wearUp(tops.map(function(q){return q.n.replace(/^an? /,"");}).join(", ")),legs:legs,feet:feet,ex:wearUp(ex.join(", ")),take:wearUp(take.join(", ")),notes:notes.join("")};
}
function wearCol(n){return["var(--wear-hot)","var(--wear-ok)","var(--wear-ok)","var(--wear-cool)","var(--wear-cool)","var(--wear-cool)","var(--wear-cold)","var(--wear-cold)"][n];}
function wearRows(P){
  var r=function(e,l,v){return v?"<div class='wear-r'><i>"+e+"</i><small>"+l+"</small><b>"+v+"</b></div>":"";};
  return"<div class='wear-rs'>"+r("👕","Top",P.tops)+r(/^Shorts/.test(P.legs)?"🩳":/^Dress/.test(P.legs)?"👗":"👖","Legs",P.legs)+r("👟","Feet",P.feet)+r("🧢","Extras",P.ex)+r("🎒","Take",P.take)+"</div>";
}

// ── The dialog ─────────────────────────────────────────────────────────────
var _wearOut="now";
function wearOuts(h){   // how long you might be out, given the hour now: [key, label, until hour (24+ is tomorrow)]
  var o=[["now","Just now",h+1]];
  if(h>=5&&h<15)o.push(["day","This afternoon",18]);
  if(h>=5&&h<21)o.push(["eve","Tonight",23]);
  if(h>=12)o.push(["late","Overnight",31]);
  if(h<5)o.push(["late","Until morning",8]);
  return o;
}
function wearOut(k){_wearOut=k;showWearPop();}
function showWearPop(idx){
  var fc=window._FC,L=window._LW,hour=idx!=null;
  if(!fc||!fc.hourly||!hour&&!L)return;
  var P,outs="",i0=hour?idx:fcNowIdx(fc),ttl="What to wear",o=null;
  if(i0<0)return;
  if(hour){var x=wearHour(fc,idx);if(!x)return;P=wearPlan([x],0,null,"hour");ttl="What to wear at "+airHr(x.iso);}
  else{
    var h=+fc.hourly.time[i0].slice(11,13),os=wearOuts(h);o=os.filter(function(z){return z[0]===_wearOut;})[0]||os[0];_wearOut=o[0];
    var hs=wearRange(fc,i0,Math.max(1,o[2]-h+(o[0]==="now"?0:1)),true);if(!hs.length)return;
    P=wearPlan(hs,0,o[0]==="now"?wearRange(fc,i0+1,6):null,"out");
    outs="<div class='wear-out' role='group' aria-label='How long are you out?'>"+os.map(function(z){return"<button type='button' class='liv-map-btn"+(z===o?" active":"")+"' aria-pressed='"+(z===o)+"' onclick='wearOut(\""+z[0]+"\")'>"+z[1]+"</button>";}).join("")+"</div>";
  }
  document.getElementById("pop-ttl").textContent=ttl;
  document.getElementById("pop-body").innerHTML="<div class='wear'>"
    +(P.danger?"<div class='wear-d'>"+P.danger+"</div>":"")
    +"<div class='wear-h' style='color:"+wearCol(P.n)+"'>"+P.head+"</div><p>"+P.why+(P.next?" "+P.next:"")+"</p>"
    +(outs?"<div class='wear-q'>How long will you be out?</div>"+outs:"")+wearRows(P)+P.notes
    +"<div class='air-f'>"+(hour?"":"<button type='button' class='air-a' onclick='showAirPop()'>What the air is like ›</button>")+"<button type='button' class='air-a' onclick='closePop();openSettings(\"wear\")'>What to wear preferences ›</button></div>"
    +(hour?"<div class='air-back' onclick='hourBack()'>← Back</div>":"")+"</div>";
  document.getElementById("pop-ov").classList.add("open");
}
function checkWhatToWear(){_wearOut="now";showWearPop();}
// Inside the hourly pop-up
function wearHourBox(idx){
  var x=window._FC?wearHour(window._FC,idx):null;if(!x)return"";
  var P=wearPlan([x],0,null,"hour");
  return"<div class='wear-box'><div class='wear-lbl'>What to wear</div><button type='button' class='wear-hb' onclick='showWearPop("+idx+")'><b style='color:"+wearCol(P.n)+"'>"+P.head+" ›</b><span>"+P.why+"</span></button></div>";
}
// Inside the day pop-up: 8am to 9pm, or what's left of today, dressed for the warmest part and carrying for the rest
function wearDayBox(slots,di){
  var fc=window._FC,hs=[],now=fcNowIdx(fc);   // hours already gone today don't count
  slots.forEach(function(sl){var x=sl.idx!=null?wearHour(fc,sl.idx):null;if(x&&x.h>=8&&x.h<=21&&x.i>=now)hs.push(x);});
  if(!hs.length)return"";
  var b=0,p=wearPrefs(),s=gs();
  hs.forEach(function(x,i){var a=wearNeed(x,p,s),c=wearNeed(hs[b],p,s);if(a<c||a===c&&x.t>hs[b].t)b=i;});
  var P=wearPlan(hs,b,null,"day"),id="wd"+di;
  return"<details class='wear-day'><summary><span><small>What to wear 🧥 "+airHr(hs[0].iso)+" to "+airHr(hs[hs.length-1].iso)+"</small><b>"+P.head+"</b>"+(P.take?"<em>🎒 "+P.take+"</em>":"")+"</span></summary><div class='wear' id='"+id+"'>"
    +(P.danger?"<div class='wear-d'>"+P.danger+"</div>":"")+"<p>"+P.why+(P.next?" "+P.next:"")+"</p>"+wearRows(P)+P.notes+"</div></details>";
}

// ── Settings sections ──────────────────────────────────────────────────────
// Each section folds away and says what it's set to, so you can check without opening it
function setSums(){
  var put=function(id,t){var e=document.getElementById("ssv-"+id);if(e)e.textContent=t;},s=gs();
  put("display",unitSym()+", "+(THEME==="auto"?"auto":THEME)+" theme");
  put("comfort","Cold below "+airDeg(s.tlo)+", hot above "+airDeg(s.thi));
  put("sleep",SLEEP_ON?sleepFmt(SLEEP_FROM)+" to "+sleepFmt(SLEEP_TO):"Off");
  put("wear",wearUp(wearSum()));
  washPrefsRender();put("wash",washSum());
  var lv=function(d){var e=document.getElementById("sl-liv-"+d);return e?+e.value:0;};
  var B=typeof LIV_HEAT_BANDS!=="undefined"?LIV_HEAT_BANDS[lv("heat")]:null,W=typeof LIV_WINTER_BANDS!=="undefined"?LIV_WINTER_BANDS[lv("winter")]:null;
  if(B&&W)put("liv","Summer days "+livBandLabel("heat",B,lv("heat")===LIV_HEAT_BANDS.length-1).toLowerCase().replace(/°[cf]/g,"°")+", winter days "+livBandLabel("winter",W).toLowerCase().replace(/°[cf]/g,"°"));
  var k="";try{k=localStorage.getItem("wu_api_key")||"";}catch(e){}
  put("wu",k?"Key saved":"Not set up");
  put("adv","Fine-tune the score");
  put("sync",syncCode()?"Sync is on":"Sync is off");
}
document.addEventListener("change",function(e){if(e.target.closest&&e.target.closest("#set-body"))setTimeout(setSums,0);});
document.addEventListener("input",function(e){if(e.target.type==="range"&&e.target.closest("#set-body"))setTimeout(setSums,0);});
