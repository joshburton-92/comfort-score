// Comfort Score · air.js — "The air" pop-up: what the temperature, dew point and wet bulb mean in practice
// Loaded by index.html after hazards.js and fire.js (classic script, deferred). All names are global.
//
// Opens from the temperature and humidity pills and the Dew point tile. Everything is worked out from what the app has
// already fetched. Only the parts that matter at the time are shown.
var AIR_PILL=/\bann-(bitter|freeze|vcold|cold|chilly|cool|warm|hot|vhot|xhot|steamy|humid|muggy|vdry|dry)\b/;
var AIR_EFF=0.8;            // an evaporative cooler in good order gets about 80% of the way from the air temperature to the wet bulb
var AIR_ROOM=21;            // indoors, for what outside air does once it's in, unless Indoors knows better
// ── Your own rooms ──
// At home, the average of the rooms in Indoors, as Indoors works them out from your readings (any in the last week).
// Worked out in the background, as it needs Indoors' own forecast: plans holds each room's next 36 hours.
var _airIn={at:0,plans:[]},_airShown=0;
function airAtHome(){
  var h=typeof indHome==="function"?indHome():null,a=window._currentLat,b=window._currentLon;
  return!!(h&&h.home&&a!=null&&haversineKm(+h.lat,+h.lon,+a,+b)<=2);
}
function airRooms(){
  var wk=Date.now()-7*864e5,rs=airAtHome()?indLoad().filter(function(r){return!r.del&&(r.readings||[]).some(function(x){return x.t>wk&&x.tin!=null;});}):[];
  if(!rs.length){_airIn={at:Date.now(),plans:[]};return Promise.resolve();}
  return indForecast().then(function(r){
    var o=[];rs.forEach(function(m){try{var p=indPlan(m,r.fc,r.aq);if(p&&p.hours.length)o.push(p.hours);}catch(e){}});
    _airIn={at:Date.now(),plans:o};
  }).catch(function(){});
}
// {t, n}: the average, over n rooms, now or at an hour of the forecast. n is 0 when it's only the 21° guess
function airIndoors(iso){
  var v=airAtHome()?_airIn.plans.map(function(h){if(!iso)return h[0].R;var x=h.filter(function(z){return z.t===iso;})[0];return x?x.R:null;}).filter(function(x){return x!=null&&isFinite(x);}):[];
  return v.length?{t:v.reduce(function(a,b){return a+b;},0)/v.length,n:v.length}:{t:AIR_ROOM,n:0};
}
function airEs(t){return 6.112*Math.exp(17.62*t/(243.12+t));}                 // saturation vapour pressure, hPa
function airRH(t,dp){return Math.max(1,Math.min(100,100*airEs(dp)/airEs(t)));}
function airDeg(c){return String(Math.round(toDisp(c))).replace("-","−")+"°";}
function airDiff(c){return Math.round(useFahrenheit?c*1.8:c)+"°";}
// The app's wet bulb formula holds from −20°. Colder than that, the three readings are within a degree or so anyway.
function airWB(t,dp){return Math.max(Math.min(t,dp),Math.min(t,t<-20?(2*t+dp)/3:wetBulb(t,dp)));}
function airGrams(t,e){return 216.7*e/(t+273.15);}                            // water in the air, g per cubic metre
function airCap(s){return s.charAt(0).toUpperCase()+s.slice(1);}

// How well evaporative cooling would do. n: 0 no use … 4 excellent
function airCooler(t,dp){
  var w=airWB(t,dp),drop=AIR_EFF*(t-w),n=dp>=21||drop<3?0:dp>=18||drop<5?1:drop<7.5?2:drop<11?3:4;   // humid air leaves the room clammy however far it cools
  return{out:t-drop,drop:drop,n:n,w:["Barely worth it","Takes the edge off","Works fairly well","Works well","Works very well"][n]};
}
function airTemp(t,s){return t<-15?"bitterly cold":t<0?"freezing":t<5?"very cold":t<10?"cold":t<15?"chilly":t<s.tlo?"cool":t<=s.thi?"mild":t<30?"warm":t<35?"hot":t<40?"very hot":"extremely hot";}
// 0 very dry, 1 dry, 2 comfortable, 3 damp, 4 muggy, 5 sticky, 6 oppressive
function airHum(t,dp,s){
  var rh=airRH(t,dp);
  if(dp>=24)return 6;if(dp>s.dp+5&&dp>16)return 5;if(dp>14)return 4;
  if(rh>=85)return 3;
  if(t>=10&&(dp<0||rh<20))return 0;if(t>=10&&(dp<4||rh<32)||t<10&&dp<-10)return 1;
  return 2;
}
var AIR_HUM=["very dry","dry","","damp","muggy","sticky","oppressive"];

// Two or three sentences on the air itself
function airWords(o){
  var s=o.s,h=airHum(o.t,o.dp,s),rh=o.rh,has=airGrams(o.t,airEs(o.dp)),room=Math.max(0,airGrams(o.t,airEs(o.t))-has),vpd=(airEs(o.t)-airEs(o.dp))/10;
  var g=function(x){return x<1?"under 1 g":"about "+Math.round(x)+" g";},T=airTemp(o.t,s),txt=airCap(T)+(AIR_HUM[h]?(h===6?" and ":", ")+AIR_HUM[h]:"")+" air. ";
  if(o.fog)txt+="There’s fog, so the air is as full of water as it can get. ";
  else if(rh>=95)txt+="It’s as full of moisture as it can get. ";
  else txt+="Each cubic metre holds "+g(has)+" of water and could take on "+(room<1?"hardly any more. ":g(room)+" more. ");
  var dry=o.wet?0:vpd<0.25?1:vpd<0.7?2:vpd<1.5?3:vpd<2.8?4:5;
  txt+=["With rain or snow falling, nothing outside will dry.","Almost nothing dries in this.","Puddles and wet clothes dry slowly.","Puddles and wet clothes dry at a steady pace.","Puddles and wet clothes dry quickly.","Puddles and wet clothes dry very quickly."][dry];
  if(dry>=2&&o.w>=20)txt=txt.replace(/\.$/,"")+(dry===2?", though the wind helps.":", and the wind speeds it up.");
  if(o.t<10&&rh>=60&&o.dp<5)txt+=" The humidity looks high, but cold air can’t hold much, so there’s little water in it.";
  return txt;
}
function airBody(o){
  var t=o.t,dp=o.dp,w=o.wb,rh=o.rh,out=[];
  if(w>=WB_DANGER)out.push("<b>Sweating can’t cool you properly in this.</b> Heat illness can come on quickly. <button type='button' class='air-a' onclick='showWetBulbPop("+t+","+dp+","+(o.back?"\""+o.back+"\"":"null")+")'>What to do ›</button>");
  else if(t>=25){
    if(dp>=20)out.push("Sweat evaporates slowly and stays on your skin, so it’s harder to cool down. A fan or breeze helps a lot.");
    else if(w<20&&rh<35)out.push("Sweat evaporates almost as fast as you make it. That cools you well, but you can lose a lot of water without noticing, so drink regularly.");
    else out.push("Sweat evaporates well enough to keep you cool if you take it easy.");
    if(t>=36&&o.w>=15)out.push("The air is hotter than your skin, so wind and fans add heat unless your skin is wet.");
  }
  if(t>=10&&(dp<2||rh<28))out.push("It’s dry enough to bother skin, lips, eyes and noses, especially if you have eczema, asthma or contact lenses.");
  else if(t<10&&airRH(o.room.t,dp)<30)out.push("Once it’s warmed up indoors this air is very dry (about "+Math.round(airRH(o.room.t,dp))+"% humidity), which can bother skin, lips, eyes and noses.");
  else if(t<12&&rh>=85&&t>-5)out.push("Clothes that get damp lose a lot of their warmth, so a waterproof layer matters more than usual.");
  if(!out.length)out.push(t<10?"Neither too dry nor too damp, so the cold is all you need to dress for.":"Easy on the body: neither dry enough to irritate nor humid enough to stop sweat drying.");
  return out.join(" ");
}
function airHouse(o){
  var t=o.t,dp=o.dp,s=o.s,rm=o.room.t,ind=Math.round(airRH(rm,dp)),out=[],said=false,rooms=o.room.n>1?"your rooms are":o.room.n?"your room is":"the house is";
  if(o.wet&&dp<14)out.push("Opening up still airs the place, but rain can get in.");
  else if(dp>=16)out.push("Opening up will make the house damper. "+(t>s.thi?"If you’re running an aircon, keep it shut: it dries the air as it cools.":(airAtHome()&&indLoad().some(function(r){return!r.del&&indHas(r,"dehum");})?"Keep it shut, and run your dehumidifier if it feels damp.":"Keep it shut, or run a dehumidifier if you have one.")));
  else if(ind>=60&&dp<12){                                            // the house is too cool for the air to dry out as it warms
    said=true;
    out.push("Opening up won’t dry the house out much. "+airCap(rooms)+" only about "+airDeg(rm)+(t<rm-1?", so the air doesn’t warm up enough to get drier":"")+": it would still be about "+ind+"% humidity once it’s in.");
  }
  else if(dp>=12)out.push("Opening up won’t do much to dry the house out.");
  else if(t>s.thi+3)out.push("This air would dry the house out, but it brings the heat in too. Wait until it’s cooler outside.");
  else if(ind<30)out.push("Opening up clears damp quickly, but leave it open too long and the house gets drier than is comfortable.");
  else if(o.rh>=70){
    said=true;
    out.push("Good for airing the house, even at "+Math.round(o.rh)+"% humidity. It’s cool air, so there isn’t much water in it: warmed to "+airDeg(rm)+" indoors, it’s only about "+ind+"%. A few minutes with the windows open will clear out damp from showers, cooking and sleeping.");
  }
  else out.push("Good for airing the house. A few minutes with the windows open will clear out damp from showers, cooking and sleeping.");
  if(!said&&dp<16&&t<s.thi+3)out.push("At "+airDeg(rm)+" indoors it settles at about "+ind+"% humidity"+(ind>=40&&ind<=60?", right in the healthy range.":ind<40?", on the dry side.":", on the damp side."));
  // Single glazing sits roughly 70% of the way from the room's temperature to the outside's
  var lo=o.back||!o.night?t:Math.min(t,o.night.t),glass=rm-0.7*(rm-lo);
  if(glass<10)out.push((lo<t-2?"Tonight, condensation":"Condensation")+" is likely on single-glazed windows, most of all in bedrooms, kitchens and bathrooms.");
  return out.join(" ");
}
function airEvap(o){
  var c=airCooler(o.t,o.dp),s=o.s,hot=o.t>s.thi,txt;
  if(!hot)txt=(c.n>=3?"It would work well":c.n===2?"It would work":"It wouldn’t do much")+", blowing about "+airDeg(c.out)+", but it’s not warm enough to need it.";
  else if(c.n===0)txt="A cooler could only blow about "+airDeg(c.out)+", and it would make the room muggier. "+(o.wb>=WB_DANGER?"Use an aircon, or go somewhere that has one.":"Use an aircon or a fan instead.");
  else{
    txt="A cooler in good order could blow about "+airDeg(c.out)+", "+airDiff(c.drop)+" below outside.";
    if(c.out>s.thi+3)txt+=" That’s still warm, so sit in its path and shut off rooms you’re not using.";
    txt+=" Leave a window or two open so the damp air can get out.";
    if(c.n<=2)txt+=" It adds moisture too, so the room will get more humid.";
    if(o.aqi>100)txt+=" <b>But air quality is poor and a cooler pulls in outside air</b>, so use an aircon on recirculate if you can.";
  }
  return{head:hot?c.w:"Not needed "+(o.back?"then":"right now"),txt:txt,n:hot?c.n:-1};
}
// Dry air and fire: shown when the danger is up, or the air is dry enough to matter
function airFire(o){
  var fc=window._FC;if(!fc||o.back)return"";
  var p=typeof firePill==="function"?firePill(fc):null;if(!p)return"";
  var dry=o.rh<35&&o.t>=10;if(!p.alert&&!dry)return"";
  var m=/onclick='([^']+)'/.exec(p.html),lab=p.html.replace(/<[^>]*>/g,"").replace(/^\s*🔥\s*(Fire danger:\s*)?/,"");
  return(dry?"Air this dry pulls the moisture out of grass and leaves, so fires start more easily and spread faster"+(o.w>=30?", and the wind makes that worse.":"."):"The fire danger is up today, even though the air isn’t especially dry right now.")
    +(m?" <button type='button' class='air-a' onclick='"+m[1]+"'>Today’s fire danger: "+lab+" ›</button>":"");
}
function airHr(iso){var h=+iso.slice(11,13);return h===0?"midnight":h===12?"midday":(h%12)+(h<12?"am":"pm");}
// Changes over the next day: the humidity turning, and the best hours for a cooler
function airNext(o,fc,i0){
  var H=fc.hourly,out=[],s=o.s,day=H.time[i0].slice(0,10),now=airHum(o.t,o.dp,s),grp=function(h){return h<=1?0:h<=3?1:2;},when=function(i){return(H.time[i].slice(0,10)!==day&&+H.time[i].slice(11,13)>=5?"tomorrow ":"")+airHr(H.time[i]);};
  var ok=function(i){return i<H.time.length&&H.temperature_2m[i]!=null&&H.dew_point_2m[i]!=null;};
  for(var i=i0+1;i<i0+24&&ok(i+1);i++){
    var h=airHum(H.temperature_2m[i],H.dew_point_2m[i],s),d=H.dew_point_2m[i]-o.dp;
    if(grp(h)!==grp(now)&&grp(airHum(H.temperature_2m[i+1],H.dew_point_2m[i+1],s))===grp(h)&&Math.abs(d)>=3){
      out.push((d>0?"Turning "+(AIR_HUM[h]||"more humid"):"Turning drier")+" from about "+when(i)+", with the dew point "+(d>0?"up":"down")+" to "+airDeg(H.dew_point_2m[i])+".");break;
    }
  }
  if(!out.length)out.push("The humidity stays much the same for the next day.");
  var a=null,b=null;
  for(i=i0;i<H.time.length&&H.time[i].slice(0,10)===day&&ok(i);i++){
    var c=airCooler(H.temperature_2m[i],H.dew_point_2m[i]);
    if(H.temperature_2m[i]>=s.thi+3&&c.n>=2){if(a===null)a=i;b=i;}else if(a!==null)break;
  }
  var late=b!==null&&+H.time[b].slice(11,13)>=22;
  if(a!==null&&b>a)out.push("Evaporative cooling is useful "+(late?(a===i0?"for the rest of the day":"from about "+airHr(H.time[a])):a===i0?"until about "+airHr(H.time[Math.min(b+1,H.time.length-1)]):"from about "+airHr(H.time[a])+" to "+airHr(H.time[Math.min(b+1,H.time.length-1)]))+".");
  return out.join(" ");
}
// The coldest point of the coming night, 6pm to 8am
function airNight(fc,i0){
  var H=fc.hourly,n=null,fog=null,wet=0;
  for(var i=i0;i<Math.min(i0+24,H.time.length);i++){
    var h=+H.time[i].slice(11,13);if(h<18&&h>=8){if(n)break;continue;}
    var t=H.temperature_2m[i],d=H.dew_point_2m[i],c=(H.weather_code||[])[i];if(t==null||d==null)continue;
    if(c>=45&&c<=48&&fog===null)fog=i;wet+=(H.precipitation||[])[i]||0;
    if(!n||t<n.t)n={i:i,t:t,d:d,w:H.wind_speed_10m[i],c:c};
  }
  if(n){n.fog=fog;n.wet=wet;}return n;
}
function airTonight(n,fc,t){
  if(!n||t<0&&n.fog===null)return"";                    // already freezing: frost is no news
  var at=" It gets down to "+airDeg(n.t)+" around "+airHr(fc.hourly.time[n.i])+", with a dew point of "+airDeg(n.d)+".",calm=n.w<13,clear=n.c==null||n.c<=2,grass=n.t-3;   // grass on a clear, still night is a few degrees colder than the air
  if(n.fog!==null)return"Fog is forecast from about "+airHr(fc.hourly.time[n.fog])+"."+at;
  if(n.wet>=0.5)return"";
  if(calm&&clear&&grass<=0&&n.t-n.d<6)return(n.t<=1?"Frost is likely":"Frost is possible on grass and car windscreens")+"."+at;
  if(calm&&n.t-n.d<=1)return"Mist or fog could form as the air cools to its dew point."+at;
  if(calm&&clear&&grass<=n.d&&grass>0)return"Expect dew on the grass by morning."+at;
  return"";
}
function airAQI(fc){
  var q=window._AQ&&window._AQ.hourly;if(!q||!q.time||!fc)return 0;
  var i=fcNowIdx(fc),k=i>=0?q.time.indexOf(fc.hourly.time[i]):-1;return k>=0&&q.us_aqi?q.us_aqi[k]||0:0;
}
// t, dp, w: the reading. back: "h" when opened from an hour in the forecast, idx its place in the forecast
function showAirPop(t,dp,w,back,idx,again){
  var fc=window._FC,L=window._LW||{},s=gs();
  if(t==null){t=L.temp;dp=L.effDP;w=L.wind;}
  if(t==null||dp==null||isNaN(t)||isNaN(dp))return;
  dp=Math.min(dp,t);
  var i0=fc&&!back?fcNowIdx(fc):-1,code=back?((fc&&fc.hourly.weather_code)||[])[idx]:L.wxCode,mm=back?((fc&&fc.hourly.precipitation)||[])[idx]:L.rain;
  var o={t:t,dp:dp,w:w||0,s:s,rh:airRH(t,dp),wb:airWB(t,dp),back:back||"",fog:code>=45&&code<=48,wet:code>=51||mm>=0.1,aqi:back?0:airAQI(fc)};
  o.night=i0>=0?airNight(fc,i0):null;
  o.room=airIndoors(back&&fc?fc.hourly.time[idx]:null);
  var tile=function(l,v,u){return"<div class='air-t'><small>"+l+"</small><b>"+hzDeg(v)+"</b><span>"+u+"</span></div>";};
  var sec=function(e,h,b){return b?"<section class='air-s'><h4>"+e+" "+h+"</h4><p>"+b+"</p></section>":"";};
  var ev=airEvap(o),evap=t>=10?sec("💧","Evaporative cooling: "+ev.head.charAt(0).toLowerCase()+ev.head.slice(1),ev.txt):"";
  var body=sec("🧍","Your body",airBody(o)),house=sec("🏠","Your house",airHouse(o)),fire=sec("🔥","Fire",airFire(o));
  var next=i0>=0?sec("🕒","What’s next",airNext(o,fc,i0)):"",tn=i0>=0?sec("🌙","Tonight",airTonight(o.night,fc,t)):"";
  var hr=back?airHr(fc.hourly.time[idx]):"";
  document.getElementById("pop-ttl").textContent=back?"The air at "+hr:"The air right now";
  document.getElementById("pop-body").innerHTML="<div class='air'><div class='air-g'>"
    +tile("Temperature",t,"what a thermometer reads")+tile("Dew point",dp,"where dew or fog forms")+tile("Wet bulb",o.wb,"the coolest evaporation can get")+"</div>"
    +"<div class='air-h'>"+Math.round(o.rh)+"% humidity</div>"
    +"<p class='air-lead'>"+airWords(o)+"</p>"
    +(o.wb>=WB_DANGER?body+fire+evap:t>s.thi?evap+body+fire:fire+body)+house+(t>s.thi||o.wb>=WB_DANGER?"":evap)+next+tn
    +"<div class='air-f'>"+(back?"":"<button type='button' class='air-a' onclick='checkWashing()'>Will washing dry? ›</button> ")
    +"<button type='button' class='air-a' onclick='closePop();learnGo(\""+(t>=25&&dp>=16?"humid-heat":"humidity")+"\")'>"+(t>=25&&dp>=16?"Learn about humid heat":"Learn about humidity and dew point")+" ›</button>"
    +"<p>Wet bulb is worked out from the temperature and dew point"+(t>=10?". The cooler figure assumes one that gets 80% of the way there; an old or undersized one will do less":"")+". "+(o.room.n?"Indoor figures use "+(o.room.n>1?"the average of your "+o.room.n+" rooms":"your room’s temperature")+" from Indoors, about "+airDeg(o.room.t)+".":"Indoor figures assume "+airDeg(AIR_ROOM)+" inside"+(airAtHome()?". Add a reading in Indoors to use your own.":"."))+"</p></div>"
    +(back?"<div class='air-back' onclick='hourBack()'>← Back</div>":"")+"</div>";
  document.getElementById("pop-ov").classList.add("open");
  // Bring your rooms up to date, then redraw if this is still what's showing and the figure moved
  if(again!==true){
    var tok=++_airShown,el=document.querySelector("#pop-body .air");
    airRooms().then(function(){
      var n=airIndoors(back&&fc?fc.hourly.time[idx]:null);
      if(tok!==_airShown||!document.body.contains(el)||!document.getElementById("pop-ov").classList.contains("open"))return;
      if(n.n===o.room.n&&Math.abs(n.t-o.room.t)<0.3)return;
      var b=document.getElementById("pop-body"),y=b.scrollTop;showAirPop(t,dp,w,back,idx,true);b.scrollTop=y;
    });
  }
}
