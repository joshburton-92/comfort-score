// Comfort Score · indoors-damp.js — humidity in Indoors: damp rooms, airing, window condensation and the dehumidifier
// Loaded by index.html after indoors.js (classic script, deferred). All names are global.
//
// Works in vapour pressure (hPa), which doesn't change as air warms or cools the way relative humidity does. A room's
// humidity starts from the last reading that had one, and is carried forward: a shut room drifts towards outside plus
// whatever the people in it add (learned from your readings), an open window brings it towards outside quickly, and a
// dehumidifier or aircon takes water out. Only a room with a recent humidity reading is ever called damp.
var DMP_HI=65,DMP_OK=55,DMP_LOW=45;      // damp from here; dried enough at; a dehumidifier does little below
var DMP_ADD=2.5;                         // typical extra moisture indoors, hPa, until there are readings to go on
var DMP_FRESH=12;                        // hours a humidity reading is good for
function dmpRH(R,e){return Math.max(1,Math.min(100,100*e/airEs(R)));}
function dmpDew(e){var g=Math.log(e/6.112);return 243.12*g/(17.62-g);}
function dmpPct(x){return Math.round(x)+"%";}
function dmpOut(fc,i){var H=fc.hourly,d=(H.dew_point_2m||[])[i],t=H.temperature_2m[i];return d==null||t==null?null:airEs(Math.min(d,t));}
function dmpIdx(fc,t){return Math.round((t-(Date.parse(fc.hourly.time[0]+":00Z")-(fc.utc_offset_seconds||0)*1000))/3600000);}
function dmpReads(room){return(room.readings||[]).filter(function(x){return x.rh!=null&&x.tin!=null;}).sort(function(a,b){return a.t-b.t;});}
function dmpMed(a){a=a.slice().sort(function(x,y){return x-y;});var n=a.length;return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2;}
// How much more water the shut room holds than outside
function dmpAdd(room,fc){
  var evs=indEvents(room),o=[];
  dmpReads(room).forEach(function(x){
    var st=indStateAt(evs,x.t);if(x.st==="window"||x.st==="cool"||x.st==="evap"||["window","cool","evap","dehum","wash"].some(function(k){return st[k]&&st[k].on;}))return;
    var e=x.od!=null?airEs(x.od):dmpOut(fc,dmpIdx(fc,x.t));if(e!=null)o.push(x.rh/100*airEs(x.tin)-e);});
  if(!o.length)return DMP_ADD;
  return Math.max(-3,Math.min(8,(DMP_ADD*2+dmpMed(o)*o.length)/(2+o.length)));
}
// How fast the dehumidifier dries this room, in points of humidity an hour. Each humidity reading is compared with the one
// before it, when the machine ran for at least half the time between and no window or aircon was on. null until there are two.
function dmpRate(room){
  var R=dmpReads(room),evs=indEvents(room),o=[];
  for(var i=1;i<R.length;i++){
    var a=R[i-1],b=R[i],h=(b.t-a.t)/3600000;if(h<0.5||h>10||a.rh<50)continue;
    var on=0,bad=false,n=20;
    for(var j=0;j<n;j++){var s=indStateAt(evs,a.t+(j+0.5)/n*(b.t-a.t));if(s.dehum&&s.dehum.on)on+=h/n;if(["window","cool","evap","wash"].some(function(k){return s[k]&&s[k].on;}))bad=true;}
    if(!bad&&on>=h*0.5)o.push(Math.max(0,a.rh-b.rh)/on);
  }
  return o.length>=2?dmpMed(o):null;
}
// One step of dt hours. s: what's on {window, cool, evap, dehum, wash (a load of washing drying)}
function dmpStep(e,R,out,add,s,rate,dt){
  if(s.wash)add+=4;
  var to=s.window?out+add*0.2:out+add,tau=s.window?0.4:4;
  e+=(to-e)*(1-Math.exp(-dt/tau));
  if(s.evap)e+=(0.7*airEs(R)-e)*(1-Math.exp(-dt/0.7));
  if(s.cool&&e>airEs(12))e+=(airEs(12)-e)*(1-Math.exp(-dt/1.5));          // an aircon wrings water out on its cold coil
  if(s.dehum&&!s.window){var lo=DMP_LOW/100*airEs(R);if(e>lo)e=Math.max(lo,e-(rate!=null?rate:5)/100*airEs(R)*dt);}
  return Math.min(e,airEs(R));
}
// The room's humidity now and through the plan, if nothing is done about it
function dmpState(room,plan,fc){
  var H=plan.hours,rd=dmpReads(room),last=rd[rd.length-1]||null,now=Date.now(),age=last?(now-last.t)/3600000:999,add=dmpAdd(room,fc),rate=dmpRate(room),evs=indEvents(room);
  var o0=dmpOut(fc,H[0].i);if(o0==null)return null;
  var e=null,known=age<=DMP_FRESH;
  if(known){
    e=last.rh/100*airEs(last.tin);
    for(var h=0;h<age;h+=0.25){
      var dt=Math.min(0.25,age-h),t=last.t+h*3600000,st=indStateAt(evs,t),s={},x=dmpOut(fc,dmpIdx(fc,t)),R=last.tin+(H[0].R-last.tin)*h/age;
      ["window","cool","evap","dehum","wash"].forEach(function(k){s[k]=!!(st[k]&&st[k].on);});
      e=dmpStep(e,R,x==null?o0:x,add,s,rate,dt);
    }
  }else e=Math.min(airEs(H[0].R),o0+add);
  var run=[],c=e,wsh=indStateAt(evs,now).wash,wOn=!!(wsh&&wsh.on&&now-wsh.since<36*3600000);
  H.forEach(function(h,k){run.push(c);var x=dmpOut(fc,h.i);c=dmpStep(c,h.Rn,x==null?o0:x,add,{window:h.act==="window",cool:h.act==="cool",evap:h.act==="evap",wash:wOn&&k<12},rate,1);});
  return{e:e,rh:dmpRH(H[0].R,e),known:known,age:age,last:last,add:add,rate:rate,run:run};
}
// How long it has been damp: the newest readings in a row that were, if they cover two days or more
function dmpLong(room){
  var evs=indEvents(room),R=dmpReads(room).filter(function(x){var w=indStateAt(evs,x.t).wash;return!(w&&w.on);}),n=0,t=null;      // washing drying isn't a mould problem
  for(var i=R.length-1;i>=0&&R[i].rh>=DMP_HI&&Date.now()-R[i].t<14*864e5;i--){n++;t=R[i].t;}
  return n>=3&&R[R.length-1].t-t>=2*864e5?{n:n,t:t}:null;
}
// Somewhere else the dehumidifier is running now
function dmpElse(room){return indLoad().filter(function(r){if(r.del||r.id===room.id||!indHas(r,"dehum"))return false;var x=indNow(r).dehum;return x&&x.on;})[0]||null;}
function dmpLoss(plan,h){return Math.max(0,(h.R-h.out-plan.m.c)*(1-Math.exp(-(1/6)/plan.m.tauW)));}

// What to say: {top, low}, each a list of {icon, head, body, col}
function indDamp(room,plan,fc,aq){
  var H=plan.hours,S=dmpState(room,plan,fc),top=[],low=[],blue="#2a8fb4",amber="#7a7000";if(!S||H.length<3)return{top:top,low:low,s:S};
  var cur=plan.cur||{},is=function(k){return!!(cur[k]&&cur[k].on&&!cur[k].ask);},nm=indEsc(room.name),has=indHas(room,"dehum"),dOn=has&&is("dehum"),win=room.win&&is("window");
  var i0=H[0].i,out0=dmpOut(fc,i0),in0=dmpRH(H[0].R,out0),rh=S.rh,cooling=is("cool")||H[0].act==="cool",evap=is("evap")||H[0].act==="evap",hot=!!(H[0].band&&H[0].R>H[0].band.hi);
  var winNow=win||H[0].act==="window";                                       // open, or about to be told to open it
  var tooHot=function(h){return h.out>h.R+(h.R<(h.band?h.band.lo:18)+3?6:1);};      // warmer air is welcome when the room's cool
  // Can a window be opened for ten minutes in hour k, and what would the air be like once it's in?
  var can=function(k){
    var h=H[k],x=dmpOut(fc,h.i);if(!room.win||x==null||h.asleep||tooHot(h)||indWinOk(fc,aq,h.i,false))return null;
    return{k:k,in:dmpRH(h.R,x),loss:dmpLoss(plan,h)};};
  var heatAt=function(k){return H[k].act==="heat"||k===0&&plan.curSt==="heat";};
  var damp=S.known&&rh>=DMP_HI,hrs=S.rate?Math.max(1,Math.round((rh-DMP_OK)/S.rate)):0;
  var runFor=function(){return S.rate>0.5&&hrs<=12?" Going by your earlier readings, that should take about "+hrs+" hour"+(hrs>1?"s":"")+".":S.rate!=null&&S.rate<=0.5?" It hasn’t made much difference in this room so far, so check the tank isn’t full and the door’s shut.":" Log the humidity before and after, and it’ll learn how long yours takes.";};
  var where=has&&!dOn?dmpElse(room):null,bring=where?" It’s on in "+indEsc(where.name)+" at the moment, so move it here when that’s done.":"";
  var hasFan=indHas(room,"fan"),lng=dmpLong(room),since=lng?" It’s been "+DMP_HI+"% or more in your last "+lng.n+" readings, since "+new Date(lng.t).toLocaleDateString("en-AU",{weekday:"long"})+(Date.now()-lng.t>6*864e5?" "+new Date(lng.t).toLocaleDateString("en-AU",{day:"numeric",month:"short"}):"")+". Mould can grow on cold walls and behind furniture when it stays this damp, so have a look there.":"";

  // Washing drying in here: damp is expected, and the dehumidifier stays on until it's dry
  var wash=is("wash");
  if(wash&&!evap){
    var fireOn=plan.curSt==="heat"&&indBurns(plan.curDev||indHeaters(room)[0]),rhT=S.known?" The room’s about "+dmpPct(rh)+" humidity, which is normal with washing up.":"";
    var tip=dOn?(win?"Shut the window while the dehumidifier’s on, or it’s drying air that keeps coming in.":"Leave the dehumidifier on its laundry setting, with the window and door shut, until it’s dry."):fireOn?"The fire’s drying it. Keep the airer at least a metre away."+(has?" When the fire dies down, run the dehumidifier if anything’s still damp.":""):is("cool")?"The aircon takes the water out of the air, so leave it running.":winNow&&in0<rh-5?"The open window lets the damp out.":has?"Run the dehumidifier on its laundry setting, with the window and door shut."+bring:(hasFan?"Point the fan at the airer and ":"")+"open the window a little so the damp air can get out.";
    top.push({icon:"🧺",head:"Washing’s drying in here",body:tip.charAt(0).toUpperCase()+tip.slice(1)+rhT+" <button type='button' class='air-a' onclick='checkWashing()'>When will it be dry? ›</button>",col:blue});
  }else if(evap){
    if(dOn)top.push({icon:"💦",head:"Turn the dehumidifier off",body:"The evaporative cooler adds water to the air, so the two are working against each other.",col:amber});
  }else if(dOn){
    var timer=cur.dehum.next&&!cur.dehum.next.on?" You’ve got it going off at "+indClock(cur.dehum.next.t)+".":"";
    if(H[0].act==="window"&&in0<rh-5)top.push({icon:"💦",head:"Turn the dehumidifier off while the window’s open",body:"Outside air is only about "+dmpPct(in0)+" once it’s in here, so the window dries the room for free.",col:amber});
    else if(win)top.push({shut:1,icon:"💦",head:"Shut the window, or turn the dehumidifier off",body:"With the window open it’s drying air that keeps coming in from outside.",col:amber});
    else if(S.known&&rh<=DMP_OK)top.push({icon:"💦",head:"You can turn the dehumidifier off",body:"The room’s about "+dmpPct(rh)+" humidity, which is comfortable.",col:amber});
    else if(cooling)top.push({icon:"💦",head:"You can turn the dehumidifier off",body:"The aircon takes water out of the air as it cools, and the dehumidifier adds a little heat.",col:amber});
    else if(S.known)top.push({icon:"💦",head:"Keep the dehumidifier running",body:"The room’s about "+dmpPct(rh)+" humidity. Turn it off once it’s down to "+DMP_OK+"%."+(timer||runFor())+(rh>=DMP_HI?since:""),col:blue});
    else low.push({icon:"💦",head:"How’s the dehumidifier going?",body:"Log the humidity, and Indoors can say when to turn it off."+timer,col:blue});
  }else if(damp){
    var head=nm+" is damp: about "+dmpPct(rh)+" at "+indDeg(H[0].R),body,c0=can(0),best=null;
    if(cooling)body=is("cool")?"The aircon takes water out of the air as it cools, so let it run with the windows shut.":"Turning the aircon on with the windows shut will help: it takes water out of the air as it cools.";
    else if(winNow&&in0<rh-5)body=(win?"Leave the window open":"Open the window")+": outside air is only about "+dmpPct(in0)+" once it’s in here.";
    else{
      var burn=heatAt(0);
      if(c0&&c0.in<=rh-10&&!burn)body="Open the window for 10 minutes. Outside air is only about "+dmpPct(c0.in)+" once it’s "+(H[0].out<H[0].R?"warmed up":"settled")+" in here"+(c0.loss>=0.5?", and the room should only lose about "+indDeg2(Math.round(c0.loss*2)/2):"")+". It creeps back up as damp comes out of the walls and bedding, so "+(has?"run the dehumidifier afterwards with the window shut, until it’s down to "+DMP_OK+"%."+runFor()+bring:"do it again each day until it stays under 60%.");
      else{
        for(var k=1;k<Math.min(24,H.length);k++){var q=can(k);if(q&&!heatAt(k)&&q.in<=rh-10&&(!best||q.in<best.in-3))best=q;}
        var w=room.win?indWinOk(fc,aq,i0,false):null,no=!room.win?"":burn&&c0&&c0.in<=rh-10?"Leave the window shut while the heating’s on. ":w==="rain"?"It’s too wet to open a window now. ":w==="wind"?"It’s too windy to open a window now. ":w==="smoke"?"The air outside is too smoky to open a window. ":H[0].asleep?"":tooHot(H[0])?"It’s hotter outside, so leave the window shut. ":"Opening a window won’t help right now: outside air would still be about "+dmpPct(in0)+" in here. ";
        var later=best?"from "+indHr(fc,H[best.k].i)+" outside air should be drier, about "+dmpPct(best.in)+" once it’s in, so open up for 10 minutes then":"";
        if(has)body=no+"Run the dehumidifier with the window and door shut, until it’s down to "+DMP_OK+"%."+runFor()+bring+(hot?" It gives off a little heat"+(indCanCool(room)?", so the aircon suits better while the room’s this warm.":"."):"")+(later&&!w?"":later?" Or wait: "+later+".":"");
        else if(later)body=no+airCap(later)+".";
        else if(burn)body=no+"Warming the room brings the humidity down too.";
        else body=no+(hot&&indCanCool(room)?"Run the aircon: it dries the air as it cools.":"Leave the door open to drier rooms, and use extractor fans when you cook or shower.");
      }
    }
    top.push({icon:"💧",head:head,body:body+since,col:lng?"#b05010":blue});
  }

  // Windows fogging up tonight: the room's dew point against the glass, if the windows are shut
  var fog=null,f=room.dbl?0.35:0.7;
  H.slice(0,24).forEach(function(h,k){if(!h.asleep||h.act==="window"||h.act==="cool"||h.act==="evap")return;
    var d=dmpDew(S.run[k])-(h.R-f*(h.R-h.out));if(d>=1.5&&(!fog||d>fog.d))fog={d:d,k:k};});
  // Most useful ten minutes of the day to air the room
  var opened=indEvents(room).some(function(e){return e.k==="window"&&e.on&&e.t<=Date.now()&&Date.now()-e.t<12*3600000;});
  var willOpen=H.slice(0,24).some(function(h){return h.act==="window";}),air=null,fire=null;
  if(!evap&&!damp&&!dOn&&!wash&&!win&&!opened&&!willOpen&&!cooling){
    for(var a=0;a<Math.min(24,H.length);a++)if(H[a].act==="heat"&&indBurns(H[a].dev)){fire=a;break;}
    for(a=0;a<Math.min(18,H.length);a++){
      var z=can(a);if(!z||heatAt(a)||H[a].act==="cool"||a>0&&heatAt(a-1))continue;
      var r=dmpRH(H[a].R,S.run[a]),gain=r-z.in;if(r<52||gain<8||z.in>62)continue;
      z.sc=gain-4*z.loss+(fire===a+1?3:0)-a*0.1;if(!air||z.sc>air.sc)air=z;
    }
    if(air){
      var pre=fire===air.k+1;
      low.push({icon:"🌬️",head:"Air the room "+(air.k===0?"now":"about "+indHr(fc,H[air.k].i))+", for 10 minutes",
        body:(pre?"Just before you light the fire is a good time. ":"")+"Outside air should be about "+dmpPct(air.in)+" humidity once it’s in, which clears out damp from breathing, cooking and showers. "+(air.loss>=0.4?"The room should only lose about "+indDeg2(Math.round(air.loss*2)/2)+".":"It’ll hardly change the temperature."),col:blue});
    }
  }
  if(fog&&!evap)low.push({icon:"🪟",head:"The windows may fog up "+(H[0].asleep&&fog.k<8?"before morning":"overnight"),
    body:(S.known?"":"This one’s a guess from the weather: log the humidity to make it more accurate. ")+"The glass should get cold enough for water to settle on it. "
      +(has?"Running the dehumidifier "+(H[0].asleep?"now":"for a few hours before bed")+" helps. ":"Leaving the door open a little helps. ")+"Wipe off any water in the morning, so mould doesn’t start on the frames.",col:"#5a6f86"});
  return{top:top,low:low,s:S};
}
// The line under the room's temperature
function dmpLine(S){return S&&S.known?"<div class='ind-now-s'>💧 "+(S.age<0.75?"":"about ")+dmpPct(S.age<0.75&&S.last?S.last.rh:S.rh)+" humidity</div>":"";}
// Somewhere to move it from: turns it off in the other room at the same moment
function dmpMoveBtn(room,e){var o=e.k==="dehum"&&e.on?dmpElse(room):null;return o?"<button onclick='dmpMove()'>Moved here from "+indEsc(o.name)+"</button>":"";}
function dmpMove(){
  var tap=window._indTap,room=tap&&indRoom(tap.room),e=room&&indTapEv(room,tap),o=e&&dmpElse(room);if(!o)return;
  indSwitch(o,"dehum",false,Math.max(e.t,indNow(o).dehum.since||0),e.g);indPutEv(o);indRender("Turned off in "+indEsc(o.name)+".");
}
