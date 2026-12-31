// Comfort Score · scene.js — the Dynamic theme: a sky that follows the sun and the weather at the place on screen
// Loaded by index.html after sky.js and before init.js (classic script, deferred). All names are global.
//
// Only runs while Settings › Display is on Dynamic. Everything is drawn with CSS and small inline SVGs, and only position
// and opacity ever move, so the phone's graphics chip does the work. To save battery it comes to rest after half a minute
// without a touch, and anything that can't be seen (stars by day, the sun at night) is switched off. The browser stops it when the app isn't showing, and
// app.css holds it still for anyone who has asked for less motion.
var _scene=null,_sceneKeys={};
// Sky colours (top, middle, horizon) by the sun's height in degrees. Mornings are cooler, evenings warmer.
var SCENE_AM=[[-18,"050f2a","0b2348","143f63"],[-12,"0a1838","1c2f62","3a4a7c"],[-6,"2b3f78","7a72a8","e3a6a4"],[-2,"4a74b4","c79ab0","ffbf98"],[1,"5aa5dc","ffd39a","ffab7c"],[6,"4fa9e4","a9daf3","ffe6c0"],[15,"2f98e4","7accf5","d9f4ff"],[40,"1d8fe0","6cc7f5","d6f4ff"]];
var SCENE_PM=[[-18,"050f2a","0b2348","143f63"],[-12,"101c48","2f2f68","5a4a80"],[-6,"2a3672","75599a","d98490"],[-2,"47569c","c9789a","ff9f78"],[1,"4a74c0","f7a880","ffc870"],[6,"4c9add","b5d3e8","ffdca0"],[15,"2f98e4","7accf5","d9f4ff"],[40,"1d8fe0","6cc7f5","d6f4ff"]];
// Hills, far to near
var SCENE_HILL=[[-14,"17405a","12384a","0b2a36"],[-5,"5a7492","46706a","2f5a52"],[1,"b3b79a","93b553","5c9a40"],[10,"9fd8cc","8ad648","46ab30"]];
function sceneHex(h){return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];}
function sceneMix(a,b,f){return[0,1,2].map(function(i){return a[i]+(b[i]-a[i])*f;});}
function sceneCss(c){return"rgb("+c.map(Math.round).join(",")+")";}
function sceneAt(keys,alt){
  var i=0,n=keys.length-1;
  if(alt<=keys[0][0])return keys[0].slice(1).map(sceneHex);
  if(alt>=keys[n][0])return keys[n].slice(1).map(sceneHex);
  while(alt>keys[i+1][0])i++;
  var f=(alt-keys[i][0])/(keys[i+1][0]-keys[i][0]);
  return[1,2,3].map(function(k){return sceneMix(sceneHex(keys[i][k]),sceneHex(keys[i+1][k]),f);});
}
// Where something at this height and direction sits on screen, looking towards the equator: the midday sun is in the
// middle, and it crosses right to left in the southern hemisphere, left to right in the northern
function scenePos(p,lat){
  var r=((p.az-(lat<0?0:180)+540)%360)-180;
  return{x:Math.max(4,Math.min(96,50+r/110*50)),y:Math.max(9,62-p.alt/70*54)};
}
// What the sky is doing now, from the current conditions, with the forecast filling any gaps
function sceneState(){
  if(window._sceneFake)return window._sceneFake;
  var fc=window._FC,L=window._LW||{},ms=Date.now(),lat,lon;
  if(fc&&fc.latitude!=null){lat=fc.latitude;lon=fc.longitude;}
  else{
    try{var d=JSON.parse(localStorage.getItem("default_loc")||"{}");lat=+d.lat;lon=+d.lon;}catch(e){}
    if(!isFinite(lat)||!isFinite(lon)||lat===0&&lon===0){lat=-30;lon=-new Date().getTimezoneOffset()/4;}   // nothing loaded yet: the device's own clock is close enough
  }
  var sun=skySun(ms,lat,lon),i=fc&&fc.hourly?fcNowIdx(fc):-1,H=i>=0?fc.hourly:{},g=function(k){return H[k]&&H[k][i]!=null?H[k][i]:null;};
  var c=L.wxCode!=null?L.wxCode:g("weather_code"),cc=g("cloud_cover"),mm=L.rain!=null&&!isNaN(L.rain)?L.rain:g("precipitation")||0;
  if(c==null)c=mm>0.1?61:1;
  // Your own weather station says whether it's raining; the forecast only fills in the sky
  if(L.wxCode==null&&L.rain===0&&(c>=51&&c<=67||c>=80&&c<=82))c=3;
  var S={lat:lat,sun:sun,moon:skyMoon(ms,lat,lon),lit:skyMoonLit(ms),am:skySun(ms+300000,lat,lon).alt>sun.alt,wax:skyMoonLit(ms+21600000)>skyMoonLit(ms),wind:L.wind||0};
  S.storm=c>=95;S.fog=c===45||c===48;S.snow=c>=71&&c<=77||c===85||c===86;
  var wetCode=c>=51&&c<=67||c>=80&&c<=82||S.storm;
  S.rate=S.snow||wetCode||mm>=0.2?Math.max(mm,c===65||c===67||c===82||c===75||c===86?4:c===63||c===81||c===73||S.storm?1.5:0.3):0;
  // The code speaks for the sky right now; cloud cover only refines a dry one
  var by=c===0?0.03:c===1?0.2:c===2?0.5:S.fog?0.6:0.95;
  S.cloud=c<=3&&cc!=null?Math.max(by-0.2,Math.min(by+0.2,cc/100)):by;
  S.haze=typeof airAQI==="function"?Math.max(0,Math.min(1,(airAQI(fc)-90)/140)):0;
  return S;
}
function sceneBuild(){
  var e=document.getElementById("scene");if(e)return e;
  e=document.createElement("div");e.id="scene";e.setAttribute("aria-hidden","true");
  var r=function(n){var x=Math.sin(n*127.1)*43758.5453;return x-Math.floor(x);},st=["",""];   // the same stars every time
  for(var i=0;i<150;i++)st[i%2]+="<circle cx='"+(r(i)*1000).toFixed(0)+"' cy='"+(r(i+500)*600).toFixed(0)+"' r='"+(0.5+r(i+900)*r(i+901)*1.5).toFixed(2)+"' opacity='"+(0.45+r(i+300)*0.55).toFixed(2)+"'/>";
  var sv="viewBox='0 0 1000 600' preserveAspectRatio='xMidYMid slice' fill='#fff'";
  var tree=function(x,y,s){return"<g transform='translate("+x+" "+y+") scale("+s+")'><rect x='-1.6' y='-6' width='3.2' height='9' rx='1.4' fill='var(--sh3)' style='filter:brightness(.6)'/><ellipse cx='0' cy='-16' rx='10' ry='12' fill='url(#sc-t)'/><ellipse cx='-3' cy='-21' rx='4.5' ry='4' fill='#fff' opacity='.22'/></g>";};
  e.innerHTML="<div class='sc-sky' id='sc-a'></div><div class='sc-sky' id='sc-b'></div>"
    +"<div id='sc-stars'><svg class='sc-tw' "+sv+">"+st[0]+"</svg><svg class='sc-tw b' "+sv+">"+st[1]+"</svg></div>"
    +"<div id='sc-moon'></div><div id='sc-sun'><i class='bloom'></i><i class='rays'></i><i class='streak'></i><i class='core'></i></div>"
    +"<div id='sc-clouds'></div><div id='sc-bolt'></div>"
    // The hills: three ridges with light catching their tops, and a few trees for scale. A mirrored copy either side
    // carries them across a wide screen.
    +"<svg id='sc-hills' viewBox='-1200 0 3600 460' preserveAspectRatio='xMidYMax slice'><defs>"
    +"<linearGradient id='sc-f' x1='0' y1='0' x2='0' y2='1'><stop offset='0' style='stop-color:var(--sh1)'/><stop offset='1' style='stop-color:var(--sh2)'/></linearGradient>"
    +"<linearGradient id='sc-m' x1='0' y1='0' x2='0' y2='1'><stop offset='0' style='stop-color:var(--sh2)'/><stop offset='1' style='stop-color:var(--sh3)'/></linearGradient>"
    +"<linearGradient id='sc-n' x1='0' y1='0' x2='0' y2='1'><stop offset='0' style='stop-color:var(--sh2)'/><stop offset='.4' style='stop-color:var(--sh3)'/><stop offset='1' style='stop-color:var(--sh4)'/></linearGradient>"
    +"<linearGradient id='sc-t' x1='0' y1='0' x2='.4' y2='1'><stop offset='0' style='stop-color:var(--sh2)'/><stop offset='1' style='stop-color:var(--sh4)'/></linearGradient>"
    +"<linearGradient id='sc-g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#fff' stop-opacity='.6'/><stop offset='.16' stop-color='#fff' stop-opacity='.2'/><stop offset='.42' stop-color='#fff' stop-opacity='0'/></linearGradient></defs>"
    +"<g id='sc-h'><path d='M0 110C140 110 200 96 320 130C430 160 520 170 600 150C740 112 780 66 900 66C1040 66 1080 100 1200 100V460H0Z' fill='url(#sc-f)' opacity='.82'/>"
    +"<path d='M0 190C130 190 180 150 300 150C470 150 520 236 680 236C860 236 960 160 1200 160V460H0Z' fill='url(#sc-m)'/><path d='M0 190C130 190 180 150 300 150C470 150 520 236 680 236C860 236 960 160 1200 160V460H0Z' fill='url(#sc-g)' opacity='.5'/>"
    +tree(240,157,0.9)+tree(448,179,0.9)+tree(470,187,1.15)+tree(492,195,0.8)+tree(742,236,1)+tree(762,234,0.75)+tree(960,191,1.1)
    +"<path d='M0 292C180 292 340 336 560 336C800 336 960 270 1200 270V460H0Z' fill='url(#sc-n)'/><path d='M0 292C180 292 340 336 560 336C800 336 960 270 1200 270V460H0Z' fill='url(#sc-g)' opacity='.7'/>"
    +tree(632,338,1.7)+tree(664,336,1.35)+tree(150,305,1.8)+tree(1040,283,1.6)+"</g><use href='#sc-h' transform='translate(.3 0) scale(-1 1)'/><use href='#sc-h' transform='translate(2399.7 0) scale(-1 1)'/></svg>"
    +"<div id='sc-flare'></div><div id='sc-fall'></div><div id='sc-veil'></div>";
  document.body.insertBefore(e,document.body.firstChild);
  return e;
}
// The moon as it really is tonight. Seen from the south, a waxing moon is lit on the left; from the north, on the right.
function sceneMoon(S){
  var right=S.wax!==(S.lat<0),k=Math.abs(1-2*S.lit)*23,big=S.lit>0.5;
  return"<svg viewBox='0 0 60 60'><defs><radialGradient id='sc-mo' cx='.4' cy='.35' r='.75'><stop offset='0' stop-color='#fff'/><stop offset='.6' stop-color='#e2ebf4'/><stop offset='1' stop-color='#b3c6da'/></radialGradient></defs><circle cx='30' cy='30' r='23' fill='#9db8da' opacity='.13'/>"
    +"<g"+(right?"":" transform='translate(60 0) scale(-1 1)'")+"><path d='M30 7A23 23 0 0 1 30 53A"+k.toFixed(1)+" 23 0 0 "+(big?1:0)+" 30 7Z' fill='url(#sc-mo)'/></g></svg>";
}
function sceneClouds(S){
  var n=S.cloud<0.1?0:S.cloud<0.3?2:S.cloud<0.6?4:S.cloud<0.85?6:8,o="",T=Math.max(70,260-S.wind*4);
  for(var i=0;i<n;i++){
    var w=170+(i*83)%190,dur=T*(0.8+(i*37%50)/100);
    o+="<svg class='sc-cl' viewBox='0 0 200 90' style='width:"+w+"px;top:"+(4+(i*29)%40)+"%;left:"+((i*61)%100-15)+"%;animation-duration:"+dur.toFixed(0)+"s;animation-delay:-"+(dur*((i*0.618)%1)).toFixed(0)+"s'>"
      +"<path d='M34 78C10 78 6 50 30 47C28 24 60 14 74 32C86 4 134 6 138 38C166 28 192 52 174 70C168 78 160 78 150 78Z' fill='url(#sc-c)'/><path d='M80 30C92 12 124 12 132 34C118 22 98 22 80 30Z' fill='#fff' opacity='.45'/></svg>";
  }
  return n?"<svg width='0' height='0' style='position:absolute'><linearGradient id='sc-c' x1='0' y1='0' x2='0' y2='1'><stop offset='0' style='stop-color:var(--sc1)'/><stop offset='1' style='stop-color:var(--sc2)'/></linearGradient></svg>"+o:"";
}
// Rain and snow: a few layers of a repeating tile, each sliding down by exactly one tile
function sceneTile(snow,seed){
  var W=260,H=360,o="",r=function(n){var x=Math.sin((n+seed*31)*91.7)*24634.63;return x-Math.floor(x);};
  for(var i=0;i<(snow?15:15);i++){
    var x=(8+r(i)*(W-16)).toFixed(0),y=8+r(i+50)*(H-50);
    o+=snow?"<circle cx='"+x+"' cy='"+y.toFixed(0)+"' r='"+(1.2+r(i+90)*1.9).toFixed(1)+"' fill='white' fill-opacity='"+(0.6+r(i+70)*0.4).toFixed(2)+"'/>"
      :"<rect x='"+x+"' y='"+y.toFixed(0)+"' width='1.5' height='"+(13+r(i+90)*17).toFixed(0)+"' rx='.8' fill='#e6f4ff' fill-opacity='"+(0.35+r(i+70)*0.45).toFixed(2)+"'/>";
  }
  return"url(\"data:image/svg+xml,"+encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='"+W+"' height='"+H+"'>"+o+"</svg>")+"\")";
}
function sceneFall(S){
  if(!S.rate)return"";
  var n=S.rate<1?1:S.rate<4?2:3,o="",tilt=Math.min(24,S.wind*0.45);
  for(var i=0;i<n;i++)o+="<div class='"+(S.snow?"sn":"rn")+"' style='background-image:"+sceneTile(S.snow,i+1).replace(/'/g,"&#39;")+";background-size:"+(260-i*50)+"px "+(360-i*70)+"px;--t:"+(360-i*70)+"px;opacity:"+(S.snow?0.95-i*0.2:0.85-i*0.18)+";animation-duration:"+(S.snow?(11+i*5)*(S.wind>35?0.6:1):0.72+i*0.24)+"s'></div>";
  return"<div class='tilt' style='transform:rotate("+(S.snow?tilt*0.8:tilt).toFixed(0)+"deg)'>"+o+"</div>";
}
// Light scattering in a lens: soft patches strung along the line from the sun through the middle of the screen
function sceneFlare(p){
  var o="",F=[[0.35,70,"255,240,200",.20],[0.62,26,"255,255,255",.26],[0.85,120,"190,235,255",.13],[1.15,44,"255,225,170",.20],[1.42,190,"210,255,235",.11],[1.75,64,"255,255,255",.14]];
  F.forEach(function(f,i){
    var x=p.x+(50-p.x)*f[0]+(i%2?5:-5),y=p.y+(52-p.y)*f[0];
    o+="<i style='left:"+x.toFixed(1)+"%;top:"+y.toFixed(1)+"%;width:"+f[1]+"px;height:"+f[1]+"px;margin:-"+f[1]/2+"px;background:radial-gradient(circle,rgba("+f[2]+","+f[3]+") 0,rgba("+f[2]+","+(f[3]*0.75).toFixed(3)+") 45%,rgba("+f[2]+",0) 72%);animation-duration:"+(17+i*4)+"s;animation-delay:-"+i*5+"s'></i>";
  });
  return o;
}
function sceneSet(id,key,make){if(_sceneKeys[id]===key)return;_sceneKeys[id]=key;document.getElementById(id).innerHTML=make();}
// Fade something in or out, and take it off the page entirely once it's gone, so its animation stops too
function sceneFade(el,o){
  clearTimeout(el._off);
  if(o>0.01){if(el.style.display==="none"){el.style.display="";void el.offsetWidth;}el.style.opacity=o;}
  else{el.style.opacity=0;if(el.style.display!=="none")el._off=setTimeout(function(){el.style.display="none";},_sceneKeys.sky?2600:0);}
}
// ── Coming to rest ─────────────────────────────────────────────────────────
var SCENE_REST_MS=30000,_sceneRest=false,_sceneIdle=null,_sceneRamp=null;
function sceneAnims(){var e=document.getElementById("scene");return e&&e.getAnimations?e.getAnimations({subtree:true}).filter(function(a){return a.animationName;}):[];}
function sceneSpeed(to,ms){                                      // ease every movement to this speed, 0 being a stop
  clearInterval(_sceneRamp);
  var from=to?0:1,k=0,n=Math.round(ms/100);
  if(to)sceneAnims().forEach(function(a){a.playbackRate=0.02;a.play();});
  _sceneRamp=setInterval(function(){
    k++;var v=from+(to-from)*k/n,end=k>=n;
    sceneAnims().forEach(function(a){if(end&&!to)a.pause();else if(a.playState!=="paused")a.playbackRate=Math.max(0.02,v);});
    if(end){clearInterval(_sceneRamp);_sceneRamp=null;}
  },100);
}
function sceneWake(){
  clearTimeout(_sceneIdle);
  if(!sceneOn())return;
  if(_sceneRest){_sceneRest=false;sceneSpeed(1,600);}
  _sceneIdle=setTimeout(function(){if(sceneOn()&&!_sceneRest){_sceneRest=true;sceneSpeed(0,2000);}},SCENE_REST_MS);
}
["pointerdown","scroll","keydown","wheel"].forEach(function(t){
  var last=0;window.addEventListener(t,function(){var n=Date.now();if(n-last>1000||_sceneRest){last=n;sceneWake();}},{passive:true,capture:true});
});
function sceneDraw(S){
  var e=sceneBuild(),R=document.documentElement,alt=S.sun.alt,dark=alt<-2.5||S.storm,day=Math.max(0,Math.min(1,(alt+4)/9));
  // Cloud drains the colour out of the sky; smoke and dust turn it tan
  var grey=S.storm?0.8:S.rate?0.74:S.fog?0.66:S.cloud>0.85?0.64:S.cloud*S.cloud*0.45;
  var gc=sceneMix([18,28,50],S.storm?[74,90,112]:[166,188,204],day),hz=sceneMix([70,60,52],[214,178,130],day);
  var paint=function(c){return sceneMix(sceneMix(c,gc,grey),hz,S.haze*0.6);},C=sceneAt(S.am?SCENE_AM:SCENE_PM,alt).map(paint);
  var g="linear-gradient(180deg,"+sceneCss(C[0])+" 0%,"+sceneCss(C[1])+" 46%,"+sceneCss(C[2])+" 74%)";
  if(_sceneKeys.sky!==g){                                      // fade from one sky to the next
    var a=document.getElementById("sc-a"),b=document.getElementById("sc-b"),up=_sceneKeys.top==="b"?a:b;
    up.style.background=g;b.style.opacity=up===b?1:0;if(!_sceneKeys.sky)a.style.background=g;
    _sceneKeys.top=up===b?"b":"a";_sceneKeys.sky=g;
  }
  var hs=sceneAt(SCENE_HILL,alt),snowy=S.snow,sw=sceneMix([110,132,164],[240,247,252],day);
  hs=hs.map(function(c,i){if(snowy)c=sceneMix(c,sw,[0.75,0.9,0.86][i]);return paint(sceneMix(c,gc,0)).map(function(v,k){return v+(c[k]-v)*0.62;});});
  var set=function(k,v){e.style.setProperty(k,v);};
  set("--sh1",sceneCss(hs[0]));set("--sh2",sceneCss(hs[1]));set("--sh3",sceneCss(hs[2]));set("--sh4",sceneCss(sceneMix(hs[2],snowy?sceneMix(gc,sw,.4):[6,46,52],0.38)));
  var c1=S.storm?sceneMix([48,58,80],[112,126,148],day):S.rate?sceneMix([60,74,104],[204,216,226],day):sceneMix([84,102,142],[255,255,255],day),c2=S.storm?sceneMix([28,36,56],[70,84,106],day):S.rate?sceneMix([36,48,76],[158,176,192],day):sceneMix([42,58,94],[214,234,247],day);
  if(!S.storm&&!S.rate&&alt>-6&&alt<7){var tw=1-Math.abs(alt-0.5)/6.5;c2=sceneMix(c2,S.am?[255,196,160]:[255,168,140],0.6*tw);c1=sceneMix(c1,[255,232,214],0.45*tw);}
  set("--sc1",sceneCss(c1));set("--sc2","rgba("+c2.map(Math.round).join(",")+",.72)");
  // Sun, glare, moon and stars
  var shine=(alt>-3?1:0)*(S.rate?0.08:S.fog?0.15:S.cloud<0.3?1:S.cloud<0.6?0.8:S.cloud<0.85?0.4:0.12)*(1-S.haze*0.4),sp=scenePos(S.sun,S.lat),sn=document.getElementById("sc-sun");
  sn.style.left=sp.x+"%";sn.style.top=sp.y+"%";sceneFade(sn,shine);
  sn.style.setProperty("--sun",S.haze>0.3?"255,170,90":alt<6?"255,214,140":"255,244,200");
  var fl=document.getElementById("sc-flare");sceneFade(fl,alt>1&&shine>0.35?shine:0);
  sceneSet("sc-flare",Math.round(sp.x/2)+"|"+Math.round(sp.y/2),function(){return sceneFlare(sp);});
  var clear=S.rate||S.fog?0:Math.max(0,1-S.cloud*1.15)*(1-S.haze*0.8),mn=document.getElementById("sc-moon"),mp=scenePos(S.moon,S.lat);
  mn.style.left=mp.x+"%";mn.style.top=mp.y+"%";sceneFade(mn,S.moon.alt>-1&&S.lit>0.02?(alt<-6?0.25+0.75*clear:alt<0?0.8*clear:0.35*clear):0);
  sceneSet("sc-moon",S.lit.toFixed(2)+S.wax,function(){return sceneMoon(S);});
  sceneFade(document.getElementById("sc-stars"),clear*Math.max(0,Math.min(1,(-alt-5)/8)));
  sceneSet("sc-clouds",[S.cloud<0.1?0:S.cloud<0.3?1:S.cloud<0.6?2:S.cloud<0.85?3:4,Math.round(S.wind/12)].join(),function(){return sceneClouds(S);});
  sceneSet("sc-fall",[S.snow,S.rate?S.rate<1?1:S.rate<4?2:3:0,Math.round(S.wind/12)].join(),function(){return sceneFall(S);});
  document.getElementById("sc-bolt").className=S.storm?"on":"";
  var vc=S.fog?sceneMix([120,136,160],[236,243,247],day):sceneMix([90,70,56],[222,186,140],day),va=S.fog?(day>0.5?0.8:0.5):S.haze*0.5;
  document.getElementById("sc-veil").style.background=va?"linear-gradient(180deg,rgba("+vc.map(Math.round)+","+va*0.35+"),rgba("+vc.map(Math.round)+","+va+"))":"none";
  _sceneKeys.edge=[sceneCss(C[0]),sceneCss(hs[2])];
  if(R.getAttribute("data-scene")!==(dark?"dark":"light")||SCENE_DARK!==dark){
    var flip=SCENE_DARK!==dark;SCENE_DARK=dark;applyTheme();
    if(flip&&window._LW)reRenderAll();                        // colours chosen in code, such as forecast tiles, follow
  }
  sceneEdge();
  if(_sceneRest&&!_sceneRamp)sceneAnims().forEach(function(a){a.pause();});   // new clouds or rain while resting stay still too
  if(!_sceneIdle)sceneWake();
}
// The strip behind the phone's clock: iPhones tint it with the page's background colour, so that matches the top of the sky
function sceneEdge(){
  var on=sceneOn()&&_sceneKeys.edge,ms=document.querySelectorAll("meta[name=theme-color]");
  for(var i=0;i<ms.length;i++){if(ms[i].dataset.c==null)ms[i].dataset.c=ms[i].content;ms[i].content=on?_sceneKeys.edge[0]:ms[i].dataset.c;}
  document.documentElement.style.backgroundColor=on?_sceneKeys.edge[0]:"";
}
function sceneUpdate(){
  if(!sceneOn()){var e=document.getElementById("scene");if(e){e.remove();_sceneKeys={};}clearTimeout(_sceneIdle);_sceneIdle=null;_sceneRest=false;sceneEdge();return;}
  if(document.hidden)return;
  try{sceneDraw(sceneState());}catch(x){if(window.console)console.warn("scene",x);}
}
(function(){
  var rs=renderScore,due=null;
  renderScore=function(a){var r=rs.apply(this,arguments);if(a==="live-score-area"&&sceneOn()){clearTimeout(due);due=setTimeout(sceneUpdate,30);}return r;};
  setInterval(function(){if(sceneOn())sceneUpdate();},60000);
  document.addEventListener("visibilitychange",function(){if(!document.hidden&&sceneOn()){sceneWake();sceneUpdate();}});
})();
sceneUpdate();
