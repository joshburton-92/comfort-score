// Comfort Score · indoors-fire.js — wood heaters and open fires in Indoors: loads of wood, when to light, and overnight
// Loaded by index.html after indoors.js (classic script, deferred). All names are global.
//
// A fire isn't a thermostat. It gives off heat while there's wood in it, then fades over the coals. Each load of wood is a
// "heat on" switch with load:"norm" or "big" (overnight, with the air turned down); lighting it counts as a normal load.
// How long loads last starts as a guess and is learned from when more was added and from readings.
var IND_LIFE={norm:3,big:8},IND_COAL=1.5,IND_FT={from:900,warm:1050,ask:1080};     // minutes: light from 3pm, warm by 5:30pm, ask at 6pm
function indFireT(room,k){var v=room["fire_"+k];return v==null?IND_FT[k]:v;}
function indFireDev(room){var h=indHeaters(room);return h.indexOf("wood")>=0?"wood":h.indexOf("fire")>=0?"fire":null;}
// Loads in the fire that was burning at time t, as hours from t0. [] if it wasn't
function indLoads(evs,t,t0){
  var o=[],on=false;
  for(var i=0;i<evs.length&&evs[i].t<=t;i++){var e=evs[i];if(e.k!=="heat")continue;
    if(!e.on){on=false;o=[];}
    else if(!on||!indBurns(e.dev)){on=true;o=indBurns(e.dev)?[{h:(e.t-t0)/3600000,big:e.load==="big"}]:[];}
    else if(e.load)o.push({h:(e.t-t0)/3600000,big:e.load==="big"});}
  return o;
}
// When the wood runs out. Wood added to a fire that's still going counts for its own time, plus up to half as much again
function indFuelEnd(loads,h,life){
  var end=-1e9,lev=0;
  loads.forEach(function(l){if(l.h>h)return;var n=l.big?life.big:life.norm;end=Math.max(l.h,Math.min(end,l.h+n*0.5))+n;lev=l.big?0.5:1;});
  return{end:end,lev:lev};
}
// How hard it's burning at hour h, 0 to 1
function indFuel(loads,h,life,coal){var f=indFuelEnd(loads,h,life);return h<=f.end?f.lev:f.lev*Math.exp(-(h-f.end)/(coal||IND_COAL));}
// How long loads last here, from the gaps between them. The guess counts as two of your own
function indLife(room){
  var evs=indEvents(room).filter(function(e){return e.k==="heat"&&e.t<=Date.now();}),s={norm:2*IND_LIFE.norm,big:2*IND_LIFE.big},n={norm:2,big:2},on=false;
  evs.forEach(function(e,i){
    var lit=e.on&&!on&&indBurns(e.dev);on=e.on;
    if(!(lit||e.load)||e.guess||!evs[i+1])return;
    var k=e.load==="big"?"big":"norm",d=(evs[i+1].t-e.t)/3600000,q=evs[i+1];
    if(q.u||q.guess||q.on&&!q.load||!q.on&&d>s[k]/n[k]*1.5)return;       // going out is often noticed late
    if(k==="big"?d>=3&&d<=14:d>=0.75&&d<=7){s[k]+=d;n[k]++;}
  });
  return{norm:s.norm/n.norm,big:s.big/n.big,n:n.norm-2+n.big-2,nb:n.big-2};
}

// ── Planning the fire ──────────────────────────────────────────────────────
// c: the room and forecast as indPlan has them. Gives the heat from the fire for each hour (X), the same with no more wood
// (X0), which hours it's being fed, and what's decided for each evening.
function indFirePlan(room,c){
  var dev=indFireDev(room);if(!dev)return null;
  var m=c.m,T=c.T,S=c.S,H=c.H,i0=c.i0,N=c.N,th=m.th,P=th.heat[dev]||IND_P0[dev],life=th.life||IND_LIFE,coal=th.glow||IND_COAL,known=!!th.heat[dev];
  var hrOf=function(s){return+H.time[i0+s].slice(11,13);},day=function(s){return H.time[i0+s].slice(0,10);};
  function sim(segs,more){
    var o={X:[],R:[],fed:[]},ls=c.loads.slice(),r=c.R,f=c.F,lit=c.live?c.lit:null;
    for(var s=0;s<=N;s++){
      var out=T[i0+s];if(out==null)break;
      var eq=m.a+m.b*out+m.g*S[i0+s]+(m.recent||0)*Math.exp(-s/12),b=indBand(room,H.time[i0+s])||(room.day&&room.day.hi?room.day:IND_WHO),sg=null,load=false;
      segs.forEach(function(z){if(s>=z.a&&s<z.bed)sg=z;if(s===z.bed&&z.keep)load=true;});
      var top=b.hi;if(sg&&s>=sg.bed-2&&room.sleep&&room.sleep.on)top=Math.min(top,room.sleep.hi+1);     // easing off towards bedtime
      if((sg||load)&&(lit===null||indFuel(ls,s,life,coal)<0.05))lit=s;
      if(load)ls.push({h:s,big:true});
      else if(sg&&indFuelEnd(ls,s,life).end<s+0.75&&(s<sg.bed-2||s===sg.a))ls.push({h:s});     // nobody stokes it up just before letting it go out
      var u=ls.length?indFuel(ls,s+0.5,life,coal):0,big=ls.length&&ls[ls.length-1].big&&s+0.5<=indFuelEnd(ls,s,life).end,fed=!!sg||!!big;
      var X=P*u*(lit===null?0:Math.max(0.3,1-Math.exp(-(s+0.5-lit)/0.75)))*(r>=top-0.5?(sg?0.4:0.6):1);     // turned down once it's warm enough
      X=Math.max(X,c.live?0:c.G*Math.exp(-(s+0.5)/coal));
      r=indStep(m,r,f,eq,X,th.kr,1);f+=fed?(r-f)*(1-Math.exp(-1/IND_TF)):(eq-f)*(1-Math.exp(-1/m.tau));
      o.X.push(X);o.R.push(r);o.fed.push(fed);
    }
    return o;
  }
  var segs=[],base=sim([]),cur=base,eves=[],seen={};
  var cold=function(p,a,b){var z={n:0,first:null,low:99,out:99};for(var s=a;s<Math.min(b,p.R.length);s++){var bd=indBand(room,H.time[i0+s]);z.low=Math.min(z.low,p.R[s]);if(bd&&p.R[s]<bd.lo-0.3){z.n++;if(z.first===null)z.first=s;z.out=Math.min(z.out,T[i0+s]);}}return z;};
  for(var q=0;q<=N;q++){
    var D=day(q);if(seen[D])continue;seen[D]=1;
    var f=null,w=null,bed=null,up=null;
    for(var s=q;s<=N&&bed===null;s++){
      if(day(s)===D&&hrOf(s)*60>=indFireT(room,"from")-59&&f===null)f=s;
      if(day(s)===D&&hrOf(s)*60>=indFireT(room,"warm")-30&&w===null)w=s;
      var late=day(s)!==D;
      if((c.asleep(i0+s)&&(late||hrOf(s)>=18))||hrOf(s)===23&&!late&&!room.sleep.on)bed=s;
    }
    // Still burning from last night isn't today's fire: that gets lit again this afternoon, if it's needed
    var lastL=c.loads[c.loads.length-1],left=c.live&&q===0&&(c.asleep(i0)||lastL&&lastL.big&&hrOf(0)<12),live=c.live&&q===0&&!left;if(live)f=0;
    if(bed===null&&f!==null&&f<N)bed=N+1;                               // past the end of the plan
    if(f===null||bed===null||bed<=0||bed<f)continue;
    for(s=bed+1;s<=N&&up===null;s++)if(!c.asleep(i0+s))up=s;
    if(up===null)up=N+1;
    var e={key:D,bed:bed,up:up,live:live,no:"",high:indDayHigh(c.fc,i0+f)};eves.push(e);
    var z=cold(cur,f,up);
    if(!z.n){e.no="warm";continue;}
    if(!live){
      var mx=indFireLim(room,"fireMax"),mi=indFireLim(room,"fireIn");
      if(mx!=null&&e.high!=null&&e.high>=mx){e.no="day";continue;}
      if(mi!=null&&z.low>=mi){e.no="room";continue;}
      if(c.others&&(z.n<4||z.out>=12)){e.no="other";continue;}         // a short or mild spell is what the other heater is for
    }
    var seg={a:live?0:f,bed:bed,keep:false};
    if(!live){
      // Work back from when it should be warm: the latest start that gets there, but not before the earliest time you light it
      var t=Math.max(z.first,w===null?f:w),lo=(indBand(room,H.time[i0+Math.min(N,t)])||room.day).lo,gap=known?1:2;
      seg.a=Math.max(f,Math.min(t-gap,bed-1));
      while(seg.a>f){var tr=sim(segs.concat([seg]));if(tr.R[Math.max(0,t-1)]>=lo+0.5)break;seg.a--;}
      e.warm=t;
    }
    e.a=seg.a;
    var off=sim(segs.concat([seg])),sl=cold(off,bed,up);
    seg.keep=true;var on=sim(segs.concat([seg]));
    e.lowOff=Math.min.apply(null,off.R.slice(bed,up));e.lowOn=Math.min.apply(null,on.R.slice(bed,up));e.hiOn=Math.max.apply(null,on.R.slice(bed,up));
    e.full=up<=N;e.need=sl.n>0&&bed<=N;
    e.pick=room.fireNight&&room.fireNight.d===D?!!room.fireNight.keep:null;
    e.keep=seg.keep=e.pick!==null?e.pick:e.need;
    segs.push(seg);cur=e.keep?on:off;
    e.peak=Math.max.apply(null,cur.R.slice(seg.a,bed));
  }
  return{dev:dev,X:cur.X,X0:base.X,fed:cur.fed,eves:eves,live:c.live,known:known,life:life,loads:c.loads,end:c.loads.length?indFuelEnd(c.loads,0,life).end:null,
    // Why there's no fire for a cold hour
    why:function(s){
      var h=hrOf(s),D=h<12&&c.asleep(i0+s)||h<5?new Date(Date.parse(day(s))-864e5).toISOString().slice(0,10):day(s),e=null;
      eves.forEach(function(x){if(x.key===D)e=x;});
      if(e&&e.no&&e.no!=="warm"&&e.no!=="other")return e.no;
      if(e&&e.pick===false&&s>=e.bed)return"choice";
      return h>=5&&h*60<indFireT(room,"from")&&!c.asleep(i0+s)?"time":e&&e.a!=null&&s>=e.bed?"out":"late";
    }};
}

// ── Advice ─────────────────────────────────────────────────────────────────
// add(k, icon, headline, body, colour): one card, k being the hour it's about
function indFireAdvice(room,plan,fc,add){
  var F=plan.fire,H=plan.hours,hr=function(k){return indHr(fc,H[Math.min(H.length-1,k)].i+(k>=H.length?1:0));},wood=F.dev==="wood",it=wood?"wood heater":"fire",COL="#b05010";
  var hot=function(e,b){return b&&e.live&&H[0].R>b.hi+1?" That’s warmer than you like it, so turn the air down.":b&&e.peak>b.hi+1?" It could get up to "+indDeg(e.peak)+", so turn the air down once it’s warm.":"";};
  var b0=function(b){return H[0].R>b.hi+1;};
  F.eves.forEach(function(e){
    if(e.a==null||e.a>=H.length)return;
    var bd=null;for(var k=e.a;k<H.length&&!bd;k++)bd=H[k].band;
    if(!bd)return;
    if(e.live){
      var rem=F.end;
      add(0,"🪵","Keep the "+it+" going until bedtime"+(e.bed<H.length?" ("+hr(e.bed)+")":""),
        "The room’s about "+indDeg(H[0].R)+"."+(b0(bd)?hot(e,bd):"")+" "+(rem==null||rem<0.4?"It’s probably ready for more wood.":rem<e.bed?"It’ll want more wood around "+hr(Math.max(1,Math.round(rem)))+".":"What’s in there should last until then.")+(b0(bd)?"":hot(e,bd)),COL);
      indFireNightCard(room,plan,fc,e,add,hr);
      return;
    }
    var low=99;for(k=e.a;k<Math.min(H.length,e.up);k++)low=Math.min(low,H[k].Rc);
    add(e.a,"🪵","Light the "+it+" "+(e.a===0?"now":"about "+hr(e.a)),
      "Without it the room would drop to about "+indDeg(low)+", under your "+indDeg(bd.lo)+". "+(e.a===0&&e.warm<=1?"It takes an hour or two to warm the room"+(indHas(room,"woodFan")?"; run its fan to spread the heat.":"."):"That gives it time to warm the room by "+hr(e.warm)+(indHas(room,"woodFan")?", with its fan on.":"."))
      +(wood?"":" An open fire mostly warms the area in front of it, so close the doors to other rooms.")+hot(e,bd)
      +(e.need&&e.full?" Around dinner, Indoors will show whether it’s worth keeping it going overnight.":""),COL);
  });
}
// The dinner-time decision: both outcomes side by side
function indFireNightCard(room,plan,fc,e,add,hr){
  var F=plan.fire,H=plan.hours,mn=fcMin(H[0].t)+(new Date().getMinutes()),sl=null;
  for(var k=e.bed;k<Math.min(H.length,e.up)&&!sl;k++)sl=H[k].band;
  if(mn<indFireT(room,"ask")&&e.pick===null||!e.full||!sl)return;
  if(F.loads.some(function(l){return l.big&&l.h>-6;}))return;           // already loaded for the night
  if(!e.need&&e.pick===null){
    add(0.1,"🌙","No need to keep the fire going overnight","Let it burn down after you go to bed, and the room should still be about "+indDeg(e.lowOff)+" by morning, inside your "+indDeg(sl.lo)+" to "+indDeg(sl.hi)+" for sleeping.","#5060c0");return;
  }
  var b=function(keep,t,v){var on=e.keep===keep;return"<button type='button' class='"+(on?"on":"")+"' aria-pressed='"+on+"' onclick='indFireNight(\""+e.key+"\","+keep+")'><b>"+t+"</b><span>down to about "+indDeg(v)+"</span></button>";};
  add(0.1,"🌙","Keep the fire going tonight?","<div class='ind-fork'>"+b(false,"Let it burn down",e.lowOff)+b(true,"Keep it going",e.lowOn)+"</div>"
    +(e.pick===null?"Your lower limit for sleeping is "+indDeg(sl.lo)+". Tap one and the graph follows it."
      :e.pick?"Load it up before bed, about "+hr(e.bed)+", and tap Overnight load when you do."+(e.hiOn>sl.hi+1?" It could be as warm as "+indDeg(e.hiOn)+" at first, so turn the air down.":"")
      :"Leave it to go out."+(e.lowOff<sl.lo-0.3?" That’s "+(indDeg(e.lowOff)===indDeg(sl.lo)?"just ":"")+"under your "+indDeg(sl.lo)+", so an extra blanket might help.":"")),"#5060c0");
}
function indFireNight(d,keep){var room=indRoom(indSelId());if(!room)return;room.fireNight={d:d,keep:keep};indPut(room);indRender();}

// ── Right now: adding wood ─────────────────────────────────────────────────
function indFireLive(room,on){var x=on.heat;return!!(x&&x.on&&indBurns(x.ev&&x.ev.dev||(indHeaters(room).length===1?indHeaters(room)[0]:null)));}
function indFireRow(room,on){
  if(!indFireLive(room,on)||on.heat.ask)return"";
  var now=Date.now(),ls=indLoads(indEvents(room),now,now),life=indLife(room),l=ls[ls.length-1],end=ls.length?indFuelEnd(ls,0,life).end:null;
  var txt=!l?"Tap when you add wood":(ls.length>1?(l.big?"Overnight load":"Wood added"):"Lit")+" "+indClock(now+l.h*3600000)+"<small>"+(end<=0.25?"probably ready for more":"about "+(end<0.75?"half an hour":end<1.25?"an hour":Math.round(end)+" hours")+" left")+"</small>";
  return"<div class='ind-setrow ind-wood'><span class='ind-setrow-n'>🪵 "+txt+"</span><span class='ind-chips'><button type='button' onclick='indAddWood(false)'>Added wood</button><button type='button' onclick='indAddWood(true)'>Overnight load</button></span></div>";
}
function indAddWood(big){
  var room=indRoom(indSelId());if(!room)return;
  var now=Date.now(),g="g"+now.toString(36),x=indNow(room).heat,dev=x&&x.ev&&x.ev.dev||indFireDev(room),ev;
  room.events=room.events||[];
  if(indTracked(room)==null)indSwitch(room,"heat",true,now-1000,"start",{dev:dev});    // only known from a reading until now
  ev=indEvNew("heat",true,now,g,{dev:dev,load:big?"big":"norm"});room.events.push(ev);
  indPutEv(room);window._indTap={room:room.id,id:ev.id,g:g};indRender();
}
function indTapLoad(big){indTapEdit(function(e){e.load=big?"big":"norm";});}
function indLifeText(room){
  if(!indFireDev(room))return"";
  var l=indLife(room),h=function(v){v=Math.round(v*2)/2;return v+" hour"+(v===1?"":"s");};
  return"<b>Wood:</b> a load lasts about "+h(l.norm)+" and an overnight one about "+h(l.big)+(l.n?" (from "+l.n+" of yours).":". That’s a guess until you’ve logged a few.");
}
