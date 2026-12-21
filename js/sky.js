// Comfort Score · sky.js — sunsets, sunrises and stars
// Loaded by index.html after indoors.js (classic script, deferred). All names are global.
//
// Sunset and sunrise colour comes down to two things: some high or mid cloud overhead to catch
// the light, and a clear gap on the horizon towards the sun so the light can reach it. Point
// forecasts miss the second, so the forecast is also read at spots 80 and 150 km along the
// sun's direction. Stars come down to cloud, the moon, how dark the sky is (light pollution)
// and how clear the air is. All of it is a forecast of likelihood, worded that way.

// ── Sun and moon ─────────────────────────────────────────────────────────────
// The sun's position (skySun and friends) lives in core.js, as the whole app uses it.
function skyMoon(ms,lat,lon){
  var d=skyDays(ms),c=skyMoonCoords(d),p=skyAltAz(skySid(d,-lon*SKY_RAD)-c.ra,lat*SKY_RAD,c.dec);
  p.alt-=0.95*Math.cos(p.alt*SKY_RAD);                         // parallax: the moon sits a little lower than geocentric
  return p;
}
// Fraction of the moon lit, 0–1
function skyMoonLit(ms){
  var d=skyDays(ms),s=skySunCoords(d),m=skyMoonCoords(d);
  var phi=Math.acos(Math.sin(s.dec)*Math.sin(m.dec)+Math.cos(s.dec)*Math.cos(m.dec)*Math.cos(s.ra-m.ra));
  var inc=Math.atan2(s.dist*Math.sin(phi),m.dist-s.dist*Math.cos(phi));
  return(1+Math.cos(inc))/2;
}
// The centre of the Milky Way (Sagittarius A*): RA 17h45.7m, Dec −29.0°
function skyCore(ms,lat,lon){var d=skyDays(ms);return skyAltAz(skySid(d,-lon*SKY_RAD)-266.42*SKY_RAD,lat*SKY_RAD,-29.0*SKY_RAD);}
// First time from ms0 (in 5-minute steps, up to h hours) that f(ms) crosses the threshold
function skyCross(f,ms0,h,thr,rising){
  var prev=f(ms0);
  for(var t=ms0+300000;t<=ms0+h*3600000;t+=300000){
    var v=f(t);
    if(rising?(prev<thr&&v>=thr):(prev>=thr&&v<thr)){var k=(thr-prev)/(v-prev);return t-300000+k*300000;}
    prev=v;
  }
  return null;
}

// ── Light pollution ──────────────────────────────────────────────────────────
// Australian towns and cities (approximate 2021 populations). Sky glow from each falls off with
// distance to the power 2.5 (Walker's law), spread over an area that grows with the town's size.
// Fitted to typical sky darkness at known spots from the Adelaide CBD to Wilpena; within about
// a class either way. Adelaide is split into five parts, as one point badly understates suburbs.
var SKY_TOWNS=[["Sydney",-33.87,151.21,4700000],["Melbourne",-37.81,144.96,4600000],["Brisbane",-27.47,153.03,2300000],["Perth",-31.95,115.86,2000000],["Adelaide",-34.92,138.60,350000],["Adelaide north",-34.73,138.66,300000],["Adelaide south",-35.06,138.54,330000],["Adelaide north-east",-34.84,138.69,170000],["Adelaide west",-34.86,138.51,200000],["Canberra",-35.28,149.13,430000],["Hobart",-42.88,147.33,200000],["Darwin",-12.46,130.84,125000],["Gold Coast",-28.02,153.40,680000],["Newcastle",-32.93,151.78,480000],["Wollongong",-34.42,150.89,300000],["Sunshine Coast",-26.65,153.07,350000],["Geelong",-38.15,144.36,270000],["Townsville",-19.26,146.82,180000],["Cairns",-16.92,145.77,155000],["Toowoomba",-27.56,151.95,140000],["Ballarat",-37.56,143.85,110000],["Bendigo",-36.76,144.28,100000],["Albury-Wodonga",-36.08,146.92,95000],["Launceston",-41.44,147.14,90000],["Mackay",-21.14,149.19,80000],["Rockhampton",-23.38,150.51,80000],["Bunbury",-33.33,115.64,75000],["Bundaberg",-24.87,152.35,72000],["Coffs Harbour",-30.30,153.11,72000],["Wagga Wagga",-35.12,147.37,57000],["Hervey Bay",-25.29,152.84,57000],["Mildura",-34.19,142.16,51000],["Shepparton",-36.38,145.40,52000],["Port Macquarie",-31.43,152.91,49000],["Gladstone",-23.84,151.25,34000],["Tamworth",-31.09,150.93,43000],["Orange",-33.28,149.10,41000],["Dubbo",-32.25,148.60,39000],["Bathurst",-33.42,149.58,38000],["Warrnambool",-38.38,142.48,35000],["Geraldton",-28.77,114.61,38000],["Kalgoorlie",-30.75,121.47,29000],["Nowra",-34.88,150.60,37000],["Lismore",-28.81,153.28,28000],["Traralgon",-38.20,146.54,27000],["Devonport",-41.18,146.35,26000],["Burnie",-41.05,145.91,20000],["Alice Springs",-23.70,133.88,26000],["Mount Isa",-20.73,139.49,18000],["Broken Hill",-31.95,141.47,17000],["Busselton",-33.65,115.35,40000],["Mandurah",-32.53,115.72,100000],["Albany",-35.02,117.88,35000],["Horsham",-36.71,142.20,17000],["Sale",-38.11,147.07,15000],["Echuca",-36.13,144.75,15000],["Griffith",-34.29,146.04,21000],["Goulburn",-34.75,149.72,24000],["Armidale",-30.51,151.67,24000],["Grafton",-29.69,152.93,19000],["Ballina",-28.86,153.56,27000],["Tweed Heads",-28.18,153.54,65000],["Maitland",-32.73,151.56,85000],["Central Coast",-33.42,151.34,340000],["Blue Mountains",-33.71,150.31,80000],["Bowral",-34.48,150.42,40000],["Queanbeyan",-35.35,149.23,40000],["Gympie",-26.19,152.66,22000],["Maryborough Qld",-25.54,152.70,27000],["Warwick",-28.22,152.03,15000],["Emerald",-23.53,148.16,14000],["Karratha",-20.74,116.85,16000],["Port Hedland",-20.31,118.58,15000],["Broome",-17.96,122.24,14000],["Esperance",-33.86,121.89,12000],["Katherine",-14.47,132.26,10000],["Bairnsdale",-37.83,147.61,15000],["Wangaratta",-36.36,146.31,19000],["Moe",-38.18,146.26,17000],["Ulladulla",-35.36,150.47,16000],["Batemans Bay",-35.71,150.18,17000],["Forster",-32.18,152.51,22000],["Taree",-31.90,152.46,26000],["Kempsey",-31.08,152.84,15000],["Mudgee",-32.60,149.59,12000],["Parkes",-33.14,148.17,11000],["Cessnock",-32.83,151.36,24000],["Singleton",-32.57,151.17,17000],["Muswellbrook",-32.27,150.89,12000],["Port Lincoln",-34.73,135.86,16000],["Mount Barker",-35.07,138.86,40000],["Gawler",-34.60,138.75,32000],["Murray Bridge",-35.12,139.27,19000],["Victor Harbor",-35.55,138.62,16000],["Goolwa",-35.50,138.78,8000],["Port Elliot",-35.53,138.68,3000],["Middleton",-35.51,138.71,1000],["Mount Gambier",-37.83,140.78,27000],["Whyalla",-33.03,137.58,21000],["Port Augusta",-32.49,137.77,13000],["Port Pirie",-33.19,138.02,14000],["Nuriootpa",-34.47,138.99,7000],["Tanunda",-34.53,138.96,5000],["Angaston",-34.50,139.05,2200],["Lyndoch",-34.60,138.89,1600],["Williamstown",-34.67,138.89,1300],["Mount Pleasant",-34.77,139.05,700],["Springton",-34.71,139.09,500],["Eden Valley",-34.65,139.10,400],["Birdwood",-34.82,138.96,1000],["Gumeracha",-34.82,138.88,1100],["Lobethal",-34.90,138.87,2300],["Woodside",-34.95,138.88,2400],["Oakbank",-34.98,138.84,1000],["Lenswood",-34.94,138.81,300],["Kersbrook",-34.78,138.85,700],["Cudlee Creek",-34.84,138.82,300],["Paracombe",-34.84,138.78,300],["Houghton",-34.83,138.76,300],["Inglewood",-34.82,138.77,200],["One Tree Hill",-34.70,138.77,800],["Hahndorf",-35.03,138.81,2700],["Nairne",-35.03,138.91,4500],["Littlehampton",-35.05,138.87,3700],["Macclesfield",-35.17,138.84,800],["Echunga",-35.10,138.80,1000],["Meadows",-35.18,138.76,800],["Strathalbyn",-35.26,138.89,6500],["Callington",-35.12,139.04,500],["Palmer",-34.85,139.16,250],["Tungkillo",-34.83,139.08,150],["Mannum",-34.91,139.31,2400],["Cambrai",-34.66,139.28,150],["Sedan",-34.57,139.30,200],["Swan Reach",-34.57,139.60,200],["Blanchetown",-34.35,139.61,250],["Truro",-34.41,139.13,350],["Kapunda",-34.34,138.91,2600],["Freeling",-34.45,138.81,1900],["Roseworthy",-34.53,138.75,700],["Wasleys",-34.47,138.69,300],["Mallala",-34.44,138.51,900],["Two Wells",-34.59,138.51,3500],["Virginia",-34.66,138.56,2500],["Port Wakefield",-34.19,138.15,600],["Balaklava",-34.15,138.41,1700],["Owen",-34.27,138.54,300],["Hamley Bridge",-34.36,138.68,700],["Riverton",-34.16,138.75,1000],["Saddleworth",-34.08,138.78,400],["Tarlee",-34.27,138.77,200],["Eudunda",-34.18,139.08,650],["Clare",-33.83,138.61,3300],["Auburn",-34.03,138.69,300],["Burra",-33.68,138.93,1000],["Morgan",-34.03,139.67,450],["Waikerie",-34.18,139.98,1800],["Renmark",-34.18,140.75,4600],["Berri",-34.28,140.60,4100],["Loxton",-34.45,140.57,3600],["Tailem Bend",-35.25,139.45,1600],["Wellington",-35.33,139.38,100],["Langhorne Creek",-35.30,139.04,300],["Milang",-35.41,138.97,600],["Clayton Bay",-35.49,138.92,300],["Meningie",-35.69,139.34,1100],["Mount Compass",-35.35,138.62,1000],["Myponga",-35.40,138.47,300],["Yankalilla",-35.46,138.35,1000],["Normanville",-35.45,138.32,1100],["Second Valley",-35.52,138.22,150],["Cape Jervis",-35.60,138.10,100],["McLaren Vale",-35.22,138.54,4000],["Willunga",-35.27,138.56,2500],["Aldinga",-35.28,138.46,12000],["Sellicks Beach",-35.34,138.45,1500],["Kingscote",-35.66,137.64,1800],["Penneshaw",-35.72,137.94,300],["Parndana",-35.79,137.26,150],["Ardrossan",-34.42,137.92,1100],["Port Vincent",-34.78,137.86,500],["Edithburgh",-35.08,137.75,450],["Yorketown",-35.02,137.61,700],["Minlaton",-34.77,137.60,800],["Maitland SA",-34.37,137.67,1000],["Kadina",-33.96,137.72,4500],["Wallaroo",-33.93,137.63,4000],["Moonta",-34.07,137.59,4000],["Port Broughton",-33.60,137.93,1000],["Jamestown",-33.21,138.61,1400],["Peterborough",-32.97,138.84,1700],["Crystal Brook",-33.35,138.21,1300],["Snowtown",-33.78,138.22,450],["Blyth",-33.85,138.49,300],["Keith",-36.10,140.35,1100],["Bordertown",-36.31,140.77,2600],["Naracoorte",-36.96,140.74,5000],["Kingston SE",-36.83,139.85,1400],["Robe",-37.16,139.76,1000],["Millicent",-37.59,140.35,5000],["Penola",-37.38,140.84,1300],["Pinnaroo",-35.26,140.91,550],["Lameroo",-35.33,140.52,450],["Karoonda",-35.09,139.90,350],["Quorn",-32.35,138.04,1200],["Hawker",-31.89,138.42,300],["Wilpena",-31.52,138.60,50],["Ceduna",-32.13,133.68,2200],["Streaky Bay",-32.80,134.21,1100],["Tumby Bay",-34.38,136.10,1500],["Cowell",-33.68,136.92,800],["Kimba",-33.14,136.42,650],["Coober Pedy",-29.01,134.75,1600],["Roxby Downs",-30.56,136.90,3500],["Leigh Creek",-30.59,138.40,250],["Daylesford",-37.34,144.14,3000],["Castlemaine",-37.07,144.22,10000],["Ararat",-37.28,142.93,8000],["Stawell",-37.06,142.78,6000],["Halls Gap",-37.14,142.52,500],["Colac",-38.34,143.59,12000],["Lorne",-38.54,143.97,1200],["Apollo Bay",-38.76,143.67,1600],["Swan Hill",-35.34,143.56,11000],["Coonabarabran",-31.27,149.28,2500],["Narrabri",-30.33,149.78,7000],["Cooma",-36.24,149.13,6700],["Jindabyne",-36.42,148.62,3000],["Yass",-34.84,148.91,6500],["Northam",-31.65,116.67,7000],["York WA",-31.89,116.77,2500],["Margaret River",-33.95,115.07,7500],["Stanthorpe",-28.65,151.93,5500],["Dalby",-27.18,151.27,12000],["Kingaroy",-26.54,151.84,10000],["Queenstown Tas",-42.08,145.56,1800],["St Helens",-41.32,148.24,2200],["Swansea Tas",-42.12,148.07,900],["Huonville",-43.03,147.05,2800]];
function skyKm(a,b,c,d){var p1=a*SKY_RAD,p2=c*SKY_RAD,dp=p2-p1,dl=(d-b)*SKY_RAD;
  var h=Math.sin(dp/2)*Math.sin(dp/2)+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)*Math.sin(dl/2);return 12742*Math.asin(Math.sqrt(h));}
// Sky darkness on the 1–9 Bortle scale: 1 is a truly dark site, 9 an inner-city sky
function skyBortleEst(lat,lon){
  var s=0,near=false;
  SKY_TOWNS.forEach(function(t){var d=skyKm(lat,lon,t[1],t[2]);if(d>400)return;if(d<250)near=true;
    var R=Math.max(2.5,0.2*Math.sqrt(t[3]/1000));s+=t[3]/Math.pow(d*d+R*R,1.25);});
  if(!near)return null;                                    // outside Australia (or the far outback): unknown
  return Math.max(1,Math.min(9,-1.428+2.119*Math.log10(Math.max(s,1e-6))));
}
// Shown as darkness out of 9 (10 minus the Bortle class), so higher means darker like every other score
function skyDarkOf(B){return Math.max(1,Math.min(9,10-Math.round(B)));}
var SKY_BORTLE_TXT=["","Truly dark: the Milky Way casts shadows","Dark rural: Milky Way detailed to the horizon",
  "Rural: some glow on the horizon","Rural edge: glow towards towns, Milky Way still clear",
  "Suburban edge: Milky Way faint overhead","Suburban: Milky Way only on good nights","Bright suburbs: Milky Way hard to see",
  "City: only bright stars","Inner city: a handful of stars"];
function skyNearestTown(lat,lon){var b=null,bd=1e9;SKY_TOWNS.forEach(function(t){var d=skyKm(lat,lon,t[1],t[2]);if(d<bd){bd=d;b=t;}});return b?{name:b[0].replace(/ (north|south|west|north-east)$/,""),km:bd}:null;}

// ── Forecast data ────────────────────────────────────────────────────────────
var SKY_VARS="cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,relative_humidity_2m,precipitation,weather_code";
var _skyCache={};
// A point km away along a compass bearing
function skyDest(lat,lon,brg,km){
  var d=km/6371,p=lat*SKY_RAD,l=lon*SKY_RAD,t=brg*SKY_RAD;
  var p2=Math.asin(Math.sin(p)*Math.cos(d)+Math.cos(p)*Math.sin(d)*Math.cos(t));
  var l2=l+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(p),Math.cos(d)-Math.sin(p)*Math.sin(p2));
  return[Math.round(p2/SKY_RAD*1000)/1000,Math.round(((l2/SKY_RAD+540)%360-180)*1000)/1000];
}
function skyFetchMulti(pts,days){
  var q="latitude="+pts.map(function(p){return p[0];}).join(",")+"&longitude="+pts.map(function(p){return p[1];}).join(",")
    +"&hourly="+SKY_VARS+"&daily=sunrise,sunset&timezone=auto&forecast_days="+(days||4)+"&past_days=1";
  return fetchJSONTimeout("https://api.open-meteo.com/v1/forecast?"+q,12000)
    .catch(function(){return fetchJSONTimeout("/api/om?"+q,12000);})
    .then(function(d){d=Array.isArray(d)?d:[d];d.forEach(function(f){if(f&&f.daily)fcFixSun(f);});return d;});
}
// Everything the Sky pop-up and pills need for a place: the forecast overhead, and 80 and 150 km
// towards the sunset and the sunrise. Kept for 30 minutes.
function skyData(lat,lon){
  var key=lat.toFixed(2)+","+lon.toFixed(2),c=_skyCache[key];
  if(c&&Date.now()-c.at<30*60000)return c.p;
  var now=Date.now(),noon=now-((now/3600000)%24)*3600000;
  var ss=skyCross(function(t){return skySun(t,lat,lon).alt;},now-6*3600000,30,-0.833,false)||now;
  var sr=skyCross(function(t){return skySun(t,lat,lon).alt;},now-6*3600000,30,-0.833,true)||now;
  var lowT=now,lowA=99;for(var q=now;q<now+86400000;q+=600000){var qa=skySun(q,lat,lon).alt;if(qa<lowA){lowA=qa;lowT=q;}}
  var azS=skyCross(function(t){return skySun(t,lat,lon).alt;},now-6*3600000,30,-0.833,false)?skySun(ss,lat,lon).az:skySun(lowT,lat,lon).az;
  var azR=skyCross(function(t){return skySun(t,lat,lon).alt;},now-6*3600000,30,-0.833,true)?skySun(sr,lat,lon).az:azS;
  var pts=[[lat,lon],skyDest(lat,lon,azS,80),skyDest(lat,lon,azS,150),skyDest(lat,lon,azR,80),skyDest(lat,lon,azR,150)];
  var aq=fetchJSONTimeout("https://air-quality-api.open-meteo.com/v1/air-quality?latitude="+lat+"&longitude="+lon+"&hourly=aerosol_optical_depth&timezone=auto&forecast_days=4&past_days=1",9000).catch(function(){return null;});
  var p=Promise.all([skyFetchMulti(pts),aq,skyAtlasLoad().catch(function(){return null;})]).then(function(r){
    var d=r[0];if(!d[0]||!d[0].hourly)throw new Error("No sky forecast");
    return{lat:lat,lon:lon,home:d[0],sset:[d[1],d[2]],srise:[d[3],d[4]],azS:azS,azR:azR,aq:r[1]};
  });
  _skyCache[key]={at:Date.now(),p:p};
  p.catch(function(){delete _skyCache[key];});
  return p;
}
// A forecast value at a moment, interpolated between hours
function skyAt(fc,key,ms){
  var H=fc.hourly,a=H[key];if(!a)return null;
  var t0=Date.parse(H.time[0]+":00Z")-(fc.utc_offset_seconds||0)*1000,x=(ms-t0)/3600000,i=Math.floor(x),f=x-i;
  if(i<0||i>=a.length-1)return null;
  if(a[i]==null||a[i+1]==null)return a[i]!=null?a[i]:a[i+1];
  return a[i]*(1-f)+a[i+1]*f;
}
function skySum(fc,key,ms,hours){var s=0;for(var h=1;h<=hours;h++){var v=skyAt(fc,key,ms-h*3600000);if(v!=null)s+=v;}return s;}
function skyMs(fc,str){return Date.parse(str+":00Z")-(fc.utc_offset_seconds||0)*1000;}

// ── Sunset and sunrise ───────────────────────────────────────────────────────
function skyWord(s){return s>=7.5?"Vivid":s>=5?"Good":s>=3?"Fair":"Poor";}
function skyCol(s){return s>=7.5?"#d9541e":s>=5?"#e0901e":s>=3?"#8a9a3a":"#7a8794";}
// ms: the moment of sunset or sunrise; far: [80 km, 150 km] forecasts towards the sun
function skyGlow(S,ms,far,rise){
  var fc=S.home,g=function(k){return skyAt(fc,k,ms);};
  var hi=g("cloud_cover_high")||0,mid=g("cloud_cover_mid")||0,lo=g("cloud_cover_low")||0;
  var vis=g("visibility"),code=g("weather_code"),rainNow=(g("precipitation")||0)>=0.2||code>=51;
  var hl=0,hm=0;far.forEach(function(f){if(!f||!f.hourly)return;hl=Math.max(hl,skyAt(f,"cloud_cover_low",ms)||0);hm=Math.max(hm,skyAt(f,"cloud_cover_mid",ms)||0);});
  var aod=S.aq&&S.aq.hourly?skyAt(S.aq,"aerosol_optical_depth",ms):null;
  var rained=skySum(fc,"precipitation",ms,12);
  // Cloud overhead to catch the light: best around half cover
  var c=Math.min(100,hi+0.8*mid),canvas=c<5?0.32:Math.max(0.3,1-Math.pow((c-55)/55,2));
  var low=1-0.85*Math.pow(lo/100,1.2);
  var hb=Math.min(100,hl+0.5*hm),horiz=1-0.9*Math.max(0,hb-15)/85;
  var s=10*canvas*low*horiz;
  if(rainNow)s*=0.6;
  if(vis!=null&&vis<10000)s*=0.85;
  if(aod!=null){if(aod>=0.08&&aod<=0.35)s*=1.08;else if(aod>0.6)s*=0.8;}
  var washed=rained>=1&&!rainNow&&lo<40;if(washed)s+=0.6;
  s=Math.max(0,Math.min(10,Math.round(s*10)/10));
  // Why, in plain words
  var dir=rise?"east":"west",why=[];
  if(c<5&&lo<20)why.push("Clear sky: a clean glow, but little cloud to light up");
  else if(c>=25&&c<=85)why.push((hi>=mid?"High":"Mid-level")+" cloud overhead ("+Math.round(c)+"%) to catch the colour");
  else if(c>85)why.push("Thick cloud overhead ("+Math.round(c)+"%): colour only if it breaks");
  else if(lo<50)why.push("A little cloud overhead to catch the colour");
  if(lo>=50)why.push("Low cloud overhead ("+Math.round(lo)+"%) will mute it");
  if(hb>=45)why.push("A cloud bank to the "+dir+" may block the light");
  else if(hb<15&&c>=10)why.push("Clear to the "+dir+", so the light can reach the cloud");
  if(rainNow)why.push("Showers around");
  if(washed)why.push("Air washed clean by rain");
  if(aod!=null&&aod>0.6)why.push("Hazy or smoky: colours muted");
  else if(aod!=null&&aod>=0.15&&aod<=0.35)why.push("A little haze will deepen the reds");
  return{score:s,word:skyWord(s),why:why,hi:hi,mid:mid,lo:lo,hl:hl,hm:hm,ms:ms,
    best:rise?[ms-25*60000,ms+5*60000]:[ms-5*60000,ms+25*60000]};
}
// The next few sunsets and sunrises, each scored
function skyEvents(S){
  var fc=S.home,D=fc.daily,now=Date.now(),out=[];
  for(var d=0;d<D.time.length;d++){
    var st=(D.sun_state||[])[d]||"normal";
    if(st==="midnightSun"){
      var t0=skyMs(fc,D.time[d]+"T00:00"),lowT=null,lowA=99;
      for(var q=t0-6*3600000;q<t0+18*3600000;q+=600000){var qa=skySun(q,S.lat,S.lon).alt;if(qa<lowA){lowA=qa;lowT=q;}}
      if(lowT&&lowT>now-20*60000&&lowT<now+3.2*86400000&&!out.some(function(o){return Math.abs(o.ms-lowT)<6*3600000;})){
        var g=skyGlow(S,lowT,S.sset,false);g.midnight=true;g.alt=lowA;g.az=skySun(lowT,S.lat,S.lon).az;g.best=[lowT-60*60000,lowT+60*60000];g.day=D.time[d];g.rise=false;out.push(g);}
      continue;
    }
    if(st==="polarNight")continue;
    [["sunrise",true],["sunset",false]].forEach(function(e){
      if(!D[e[0]]||!D[e[0]][d])return;
      if(e[1]&&st==="setOnly")return;if(!e[1]&&st==="riseOnly")return;
      var ms=skyMs(fc,D[e[0]][d]);if(ms<now-20*60000||ms>now+3.2*86400000)return;
      var r=skyGlow(S,ms,e[1]?S.srise:S.sset,e[1]);r.rise=e[1];r.day=D.time[d];out.push(r);
    });
  }
  out.sort(function(a,b){return a.ms-b.ms;});
  return out;
}

// ── Stars ────────────────────────────────────────────────────────────────────
function skyBortle(lat,lon){
  var o=null;try{o=JSON.parse(localStorage.getItem("sky_bortle")||"{}")[lat.toFixed(2)+","+lon.toFixed(2)];}catch(e){}
  var at=typeof skyAtlasBortle==="function"?skyAtlasBortle(lat,lon):null,est=at!=null?at:skyBortleEst(lat,lon);
  return{v:o!=null?o:(est!=null?est:4),est:est,set:o!=null,src:at!=null?"atlas":est!=null?"towns":"none"};
}
// One moment's stargazing, 0–10
function skyStarAt(fc,ms,lat,lon,B,aq){
  var g=function(k){return skyAt(fc,k,ms);};
  var tot=g("cloud_cover")||0,lo=g("cloud_cover_low")||0,mid=g("cloud_cover_mid")||0,hi=g("cloud_cover_high")||0;
  var C=Math.min(100,Math.max(lo,mid*0.95,hi*0.6,tot*0.8));
  var clear=Math.pow(1-C/100,1.6);
  var mn=skyMoon(ms,lat,lon),lit=skyMoonLit(ms),mf=mn.alt>0?1-0.75*lit*Math.min(1,(mn.alt+5)/35):1;
  var lf=1-(B-1)*0.1;
  var tf=1,rh=g("relative_humidity_2m"),vis=g("visibility"),aod=aq&&aq.hourly?skyAt(aq,"aerosol_optical_depth",ms):null;
  if(rh!=null&&rh>92)tf*=0.85;if(vis!=null&&vis<15000)tf*=0.85;if(aod!=null&&aod>0.3)tf*=0.85;
  return{s:10*clear*mf*lf*tf,C:C,moonUp:mn.alt>0,lit:lit,rh:rh};
}
// Dark stretches in the next three days: the sun below −18° (astronomical darkness), or below −12°
// where it never gets that dark. Found from the sun itself, so polar night (dark most of the day)
// and white nights (never dark) both work. Each is labelled by the evening it starts on.
function skyDarkSpans(lat,lon,from,hours){
  var out=[],step=600000,end=from+hours*3600000,lims=[-18,-12];
  for(var li=0;li<lims.length&&!out.length;li++){
    var lim=lims[li],start=null;
    for(var t=from;t<=end;t+=step){
      var dark=skySun(t,lat,lon).alt<lim;
      if(dark&&start==null)start=t;
      if((!dark||t+step>end)&&start!=null){if(t-start>=45*60000)out.push({dusk:start,dawn:t,dark:lim});start=null;}
    }
  }
  return out;
}
// A night's stargazing within one dark stretch: its best window and what limits it
function skyNight(fc,lat,lon,span,B,aq){
  var dusk=span.dusk,dawn=Math.min(span.dawn,span.dusk+24*3600000);
  var pts=[];for(var t=dusk;t<=dawn;t+=30*60000){var p=skyStarAt(fc,t,lat,lon,B,aq);if(isNaN(p.s))continue;p.t=t;pts.push(p);}
  if(!pts.length)return null;
  var bi=0,bs=-1;for(var i=0;i<pts.length;i++){var w=pts.slice(i,i+5),a=w.reduce(function(x,y){return x+y.s;},0)/w.length;if(a>bs){bs=a;bi=i;}}
  var top=Math.max.apply(null,pts.map(function(p){return p.s;})),a0=bi,a1=Math.min(pts.length-1,bi+4);
  while(a0>0&&pts[a0-1].s>=top-1.5)a0--;while(a1<pts.length-1&&pts[a1+1].s>=top-1.5)a1++;
  var win=pts.slice(a0,a1+1),score=Math.max(0,Math.min(10,Math.round(bs*10)/10));
  var avgC=win.reduce(function(x,y){return x+y.C;},0)/win.length,hrs=(dawn-dusk)/3600000;
  var moonset=skyCross(function(t){return skyMoon(t,lat,lon).alt;},dusk,hrs,0,false);
  var moonrise=skyCross(function(t){return skyMoon(t,lat,lon).alt;},dusk,hrs,0,true);
  var mid=(win[0].t+win[win.length-1].t)/2,core=skyCore(mid,lat,lon);
  var coreSet=core.alt>10?skyCross(function(t){return skyCore(t,lat,lon).alt;},mid,8,10,false):null;
  var coreRise=core.alt<=10?skyCross(function(t){return skyCore(t,lat,lon).alt;},dusk,hrs,10,true):null;
  return{score:score,word:skyWord(score),from:win[0].t,to:win[win.length-1].t+30*60000,dusk:dusk,dawn:dawn,dark:span.dark,
    long:hrs>=16,cloud:avgC,lit:skyMoonLit(mid),moonUpWin:win.some(function(p){return p.moonUp;}),moonset:moonset,moonrise:moonrise,
    core:core,coreSet:coreSet,coreRise:coreRise,pts:pts,B:B,humid:win.some(function(p){return p.rh!=null&&p.rh>90;}),day:skyDayKey(dusk-12*3600000)};
}
function skyNights(S,B){
  var now=Date.now(),spans=skyDarkSpans(S.lat,S.lon,now,76),out=[];
  spans.forEach(function(sp){if(out.length>=3||sp.dawn<now)return;var n=skyNight(S.home,S.lat,S.lon,{dusk:Math.max(sp.dusk,now),dawn:sp.dawn,dark:sp.dark},B,S.aq);if(n)out.push(n);});
  return out;
}
// When it next gets dark enough for stars, if it doesn't in the next few days (summer near the poles)
function skyDarkReturns(lat,lon){
  var now=Date.now();
  for(var d=1;d<200;d++){var t0=now+d*86400000,lo=99;for(var h=0;h<24;h+=0.5){var a=skySun(t0+h*3600000,lat,lon).alt;if(a<lo)lo=a;}if(lo<-12)return t0;}
  return null;
}
// Darker places within 100 km for tonight, if home isn't great: small towns, scored with their own
// darkness and cloud. Straight-line distances.
function skyDarkSites(S,night,homeB){
  var c=SKY_TOWNS.map(function(t){return{name:t[0],lat:t[1],lon:t[2],pop:t[3],km:skyKm(S.lat,S.lon,t[1],t[2])};})
    .filter(function(t){return t.km>=12&&t.km<=100&&t.pop<=3000&&!/Adelaide/.test(t.name);})
    .map(function(t){var a=skyAtlasBortle(t.lat,t.lon);t.B=a!=null?a:skyBortleEst(t.lat,t.lon);return t;})
    .filter(function(t){return t.B!=null&&t.B<=homeB-1;})
    .sort(function(a,b){return(a.B+a.km/60)-(b.B+b.km/60);}).slice(0,14);
  if(!c.length)return Promise.resolve([]);
  return skyFetchMulti(c.map(function(t){return[t.lat,t.lon];}),3).then(function(arr){
    var res=[];
    c.forEach(function(t,k){
      var f=arr[k];if(!f||!f.hourly)return;
      var n=skyNight(f,t.lat,t.lon,{dusk:night.dusk,dawn:night.dawn,dark:night.dark},t.B,null);if(!n)return;
      t.n=n;t.score=n.score;res.push(t);
    });
    res.sort(function(a,b){return(b.score-b.km/80)-(a.score-a.km/80);});
    return res.filter(function(t){return t.score>=night.score+1;}).slice(0,3);
  });
}

// ── Sky pop-up ───────────────────────────────────────────────────────────────
function skyTz(){return(window._FC&&window._FC.timezone)||undefined;}
function skyT(ms){return new Date(ms).toLocaleTimeString("en-AU",{hour:"numeric",minute:"2-digit",timeZone:skyTz()}).replace(" ","").toLowerCase();}
function skyDayKey(ms){return new Date(ms).toLocaleDateString("en-CA",{timeZone:skyTz()});}
function skyDayName(ms,evening){
  var d=skyDayKey(ms),t=skyDayKey(Date.now()),tm=skyDayKey(Date.now()+86400000);
  if(d===t)return evening?"tonight":"today";
  if(d===tm)return evening?"tomorrow night":"tomorrow";
  return new Date(ms).toLocaleDateString("en-AU",{weekday:"long",timeZone:skyTz()});
}
function skyEsc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function skyBadge(s){return"<span class='sky-badge' style='--c:"+skyCol(s)+"'><b>"+s.toFixed(1)+"</b><small>/10</small> "+skyWord(s)+"</span>";}
function skyBars(rows){
  return"<div class='sky-bars'>"+rows.map(function(r){
    return"<div class='sky-bar'><span>"+r[0]+"</span><i><u style='width:"+Math.round(r[1])+"%'></u></i><em>"+Math.round(r[1])+"%</em></div>";}).join("")+"</div>";
}
function skyPlace(){
  var lat=window._currentLat,lon=window._currentLon;
  if(lat==null||lon==null)return null;
  return{lat:+lat,lon:+lon,label:window._currentLabel||"Here"};
}
function openSky(){
  document.querySelector("#pop-ov .pop").classList.add("pop-wide");
  document.getElementById("pop-ttl").textContent="Sky 🌌";
  document.getElementById("pop-ov").classList.add("open");
  skyRender();
}
function skyRender(){
  var body=document.getElementById("pop-body"),pl=skyPlace();
  if(!pl){body.innerHTML="<div class='sky-msg'>Choose a place first.</div>";return;}
  body.innerHTML="<div class='sky-msg'>Looking at the sky over "+skyEsc(pl.label)+"…</div>";
  skyData(pl.lat,pl.lon).then(function(S){
    var B=skyBortle(pl.lat,pl.lon),ev=skyEvents(S),nights=skyNights(S,B.v),h="";
    var bi=Math.round(B.v);
    h+="<div class='sky-sub'>"+skyEsc(pl.label)+" · sky darkness <b>"+skyDarkOf(B.v)+"</b>/9, "+SKY_BORTLE_TXT[bi].split(":")[0].toLowerCase()
      +" <small>(about Bortle "+(B.set?bi:(Math.round(B.v*10)/10))+(B.set?", your setting":B.src==="atlas"?"; sky brightness "+skyAtlasSqmTxt(pl.lat,pl.lon):B.src==="towns"?", estimated from nearby towns":", a guess: no data here, so set it with Change")+")</small>"
      +" <button class='share-btn sky-chg' onclick='skyDarkEdit()'>Change</button></div><div id='sky-dark-edit'></div>";
    // What's coming up: the next sunset or sunrise, tonight's stars, and the one after
    var cards=[],n0=nights[0],fcH=S.home,iT=fcH.daily.time.indexOf(skyDayKey(Date.now())),stT=iT>=0&&fcH.daily.sun_state?fcH.daily.sun_state[iT]:"normal";
    if(stT==="polarNight"){
      var tw=sunTwilight(pl.lat,pl.lon,skyMs(fcH,fcH.daily.time[iT]+"T00:00")),back=sunPolarNext(pl.lat,pl.lon,Date.now(),"polarNight");
      cards.push({t:Date.now()-1,h:"<div class='sky-card'><div class='sky-head'><span class='sky-ic'>🌑</span><div><b>Polar night</b><small>The sun stays below the horizon"+(back?" until about "+new Date(back).toLocaleDateString("en-AU",{day:"numeric",month:"long",timeZone:skyTz()}):"")+"</small></div></div>"
        +"<ul class='sky-why'><li>"+(tw.from!=null?"Twilight light from "+skyT(tw.from)+" to "+skyT(tw.to)+", brightest about "+skyT(tw.topT)+" (sun "+Math.abs(Math.round(tw.top))+"° below the horizon). The blue light then is lovely for photos.":"Too far into polar night for twilight: dark all day.")+"</li></ul></div>"});
    }
    if(!n0){var ret=skyDarkReturns(pl.lat,pl.lon);
      cards.push({t:Date.now(),h:"<div class='sky-card'><div class='sky-head'><span class='sky-ic'>✨</span><div><b>Too light for stars</b><small>It doesn’t get dark enough here at this time of year</small></div></div>"
        +"<ul class='sky-why'><li>"+(ret?"Dark enough for stars again from about "+new Date(ret).toLocaleDateString("en-AU",{day:"numeric",month:"long",timeZone:skyTz()})+".":"Not for months.")+"</li></ul></div>"});}
    var ev2=ev.slice(0,2);if(ev2.length===2&&ev2[0].midnight&&ev2[1].midnight)ev2=ev2.slice(0,1);
    ev2.forEach(function(e){cards.push({t:e.ms,h:skyGlowCard(e)});});
    if(n0)cards.push({t:n0.dusk,h:skyStarCard(n0,true)});
    cards.sort(function(a,b){return a.t-b.t;});
    h+=cards.map(function(c){return c.h;}).join("");
    h+="<div id='sky-aurora'>"+skyAuroraCard(null,skyAuroraHowOften(pl.lat,pl.lon))+"</div>";
    // The next few days
    h+="<div class='ind-sec'>Next few days</div><div class='sky-days'>";
    var days={};ev.forEach(function(e){(days[e.day]=days[e.day]||{})[e.rise?"r":"s"]=e;});
    nights.forEach(function(n){(days[n.day]=days[n.day]||{}).n=n;});
    Object.keys(days).sort().slice(0,4).forEach(function(k){
      var d=days[k],ms=Date.parse(k+"T12:00:00Z");
      var chip=function(x,ic){return x?"<span class='sky-chip' style='--c:"+skyCol(x.score)+"'>"+ic+" "+x.score.toFixed(1)+"</span>":"<span class='sky-chip none'>"+ic+" –</span>";};
      h+="<div class='sky-day'><b>"+new Date(ms).toLocaleDateString("en-AU",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"})+"</b>"
        +chip(d.r,"🌄")+chip(d.s,"🌅")+chip(d.n,"✨")+"</div>";
    });
    h+="</div><div class='sky-key'>🌄 sunrise · 🌅 sunset · ✨ stars, each out of 10. Sunset and sunrise colour is hard to forecast: treat these as likely, not certain. Aurora frequencies are rough averages over the 11-year solar cycle, from NOAA’s storm scale."
      +(B.src==="atlas"?" Sky darkness comes from David Lorenz’s Light Pollution Atlas 2025 (2024 VIIRS satellite data), converted to an approximate Bortle class.":"")+"</div>";
    body.innerHTML=h;
    if(n0&&B.v>=4&&n0.score<7)skyDarkSitesShow(S,n0,B.v);
    skyAuroraTonight(S).then(function(au){var el=document.getElementById("sky-aurora");if(el)el.innerHTML=skyAuroraCard(au,au.how);},
      function(){var el=document.getElementById("sky-aurora");if(el)el.innerHTML=skyAuroraCard({err:true},skyAuroraHowOften(pl.lat,pl.lon));});
  }).catch(function(e){body.innerHTML="<div class='sky-msg'>Couldn’t get the sky forecast ("+skyEsc(e.message||"no connection")+"). Try again in a minute.</div>";});
}
function skyGlowCard(e){
  if(e.midnight){
    var cd=["north","north-east","east","south-east","south","south-west","west","north-west"][Math.round(e.az/45)%8];
    return"<div class='sky-card'><div class='sky-head'><span class='sky-ic'>🌞</span><div><b>Midnight sun "+skyDayName(e.ms-6*3600000,true)+"</b><small>Lowest at "+skyT(e.ms)+", "+Math.max(0,Math.round(e.alt))+"° up in the "+cd+" · low light about "+skyT(e.best[0])+"–"+skyT(e.best[1])+"</small></div>"+skyBadge(e.score)+"</div>"
      +"<ul class='sky-why'>"+e.why.map(function(w){return"<li>"+skyEsc(w.replace("to the west","to the "+cd))+"</li>";}).join("")+"</ul>"
      +"<div class='sky-cols'><div><div class='sky-lbl'>Overhead</div>"+skyBars([["High",e.hi],["Mid",e.mid],["Low",e.lo]])+"</div>"
      +"<div><div class='sky-lbl'>Towards the sun</div>"+skyBars([["Low",e.hl],["Mid",e.hm]])+"</div></div></div>";
  }
  var nm=e.rise?"Sunrise":"Sunset",dir=e.rise?"east":"west",when=skyDayName(e.ms,false);
  return"<div class='sky-card'><div class='sky-head'><span class='sky-ic'>"+(e.rise?"🌄":"🌅")+"</span><div><b>"+nm+" "+when+"</b><small>"+skyT(e.ms)+" · best colour about "+skyT(e.best[0])+"–"+skyT(e.best[1])+"</small></div>"+skyBadge(e.score)+"</div>"
    +"<ul class='sky-why'>"+e.why.map(function(w){return"<li>"+skyEsc(w)+"</li>";}).join("")+"</ul>"
    +"<div class='sky-cols'><div><div class='sky-lbl'>Overhead</div>"+skyBars([["High",e.hi],["Mid",e.mid],["Low",e.lo]])+"</div>"
    +"<div><div class='sky-lbl'>Towards the "+dir+"</div>"+skyBars([["Low",e.hl],["Mid",e.hm]])+"</div></div></div>";
}
function skyStarCard(n,first){
  var lines=[];
  lines.push(n.cloud<10?"Clear skies":n.cloud<35?"Mostly clear, about "+Math.round(n.cloud)+"% cloud":n.cloud<70?"Patchy cloud, about "+Math.round(n.cloud)+"%":"Mostly cloudy, about "+Math.round(n.cloud)+"%");
  var lit=Math.round(n.lit*100);
  if(lit<8)lines.push("New moon: no moonlight");
  else if(!n.moonUpWin)lines.push("Moon "+lit+"% lit, but down for the best stretch");
  else if(n.moonset&&n.moonset<n.to)lines.push("Moon "+lit+"% lit, sets "+skyT(n.moonset));
  else if(n.moonrise&&n.moonrise>n.from)lines.push("Moon "+lit+"% lit, rises "+skyT(n.moonrise));
  else lines.push("Moon "+lit+"% lit and up: it washes out fainter stars");
  var bi=Math.round(n.B);lines.push("Sky darkness "+skyDarkOf(n.B)+"/9: "+SKY_BORTLE_TXT[bi].split(": ")[1]);
  if(n.core.alt>10&&n.coreSet)lines.push("Milky Way core up until about "+skyT(n.coreSet));
  else if(n.coreRise)lines.push("Milky Way core rises about "+skyT(n.coreRise));
  if(n.humid)lines.push("Humid: expect dew on lenses and windscreens");
  if(n.dark===-12)lines.push("It never gets fully dark at this time of year, so faint objects stay washed out");
  if(n.long)lines.push("Polar night: dark for "+Math.round((n.dawn-n.dusk)/3600000)+" hours");
  return"<div class='sky-card'><div class='sky-head'><span class='sky-ic'>✨</span><div><b>Stars "+skyDayName(n.dusk,true)+"</b><small>Dark from "+skyT(n.dusk)+(n.long?"":" to "+skyT(n.dawn))+" · best "+skyT(n.from)+"–"+skyT(n.to)+"</small></div>"+skyBadge(n.score)+"</div>"
    +"<ul class='sky-why'>"+lines.map(function(w){return"<li>"+skyEsc(w)+"</li>";}).join("")+"</ul>"
    +(first?"<div id='sky-sites'></div>":"")+"</div>";
}
function skyBearing(a,b,c,d){var y=Math.sin((d-b)*SKY_RAD)*Math.cos(c*SKY_RAD),x=Math.cos(a*SKY_RAD)*Math.sin(c*SKY_RAD)-Math.sin(a*SKY_RAD)*Math.cos(c*SKY_RAD)*Math.cos((d-b)*SKY_RAD);
  return["N","NE","E","SE","S","SW","W","NW"][Math.round(((Math.atan2(y,x)/SKY_RAD+360)%360)/45)%8];}
function skyDarkSitesShow(S,night,homeB){
  var el=document.getElementById("sky-sites");if(!el)return;
  el.innerHTML="<div class='sky-sites-h'>Looking for darker skies within 100 km…</div>";
  skyDarkSites(S,night,homeB).then(function(list){
    if(!document.getElementById("sky-sites"))return;
    if(!list.length){el.innerHTML="";return;}
    el.innerHTML="<div class='sky-sites-h'>Better stars nearby "+skyDayName(night.dusk,true)+"</div>"+list.map(function(t){
      return"<a class='sky-site' href='https://www.google.com/maps/search/?api=1&query="+t.lat+","+t.lon+"' target='_blank' rel='noopener'>"
        +"<span class='sky-st'><b>Near "+skyEsc(t.name)+"</b><small>"+Math.round(t.km)+" km "+skyBearing(S.lat,S.lon,t.lat,t.lon)+" · darkness "+skyDarkOf(t.B)+"/9 · best "+skyT(t.n.from)+"–"+skyT(t.n.to)+"</small></span>"
        +skyBadge(t.score)+"</a>";}).join("")
      +"<div class='sky-key'>Straight-line distances. Find somewhere safe to pull over, away from the town’s own lights.</div>";
  }).catch(function(){el.innerHTML="";});
}
// Your own sky darkness for this place, which overrides the estimate (and syncs)
function skyDarkEdit(){
  var el=document.getElementById("sky-dark-edit"),pl=skyPlace();if(!el||!pl)return;
  if(el.innerHTML){el.innerHTML="";return;}
  var B=skyBortle(pl.lat,pl.lon),est=B.est!=null?Math.round(B.est):null;
  el.innerHTML="<div class='sky-dark-ed'><div class='sky-key'>How dark is the sky here on a clear, moonless night? 9 is darkest.</div>"+[1,2,3,4,5,6,7,8,9].map(function(v){
    return"<button class='sky-dk"+(B.set&&Math.round(B.v)===v?" on":"")+"' onclick='skyDarkSet("+v+")'><b>"+(10-v)+"</b><span>"+skyEsc(SKY_BORTLE_TXT[v])+"<small>about Bortle "+v+"</small></span></button>";}).join("")
    +(est!=null?"<button class='sky-dk"+(!B.set?" on":"")+"' onclick='skyDarkSet(null)'><b>Auto</b><span>Use "+(B.src==="atlas"?"the light pollution atlas":"the estimate")+" ("+skyDarkOf(est)+"/9)</span></button>":"")+"</div>";
}
function skyDarkSet(v){
  var pl=skyPlace();if(!pl)return;
  var o={};try{o=JSON.parse(localStorage.getItem("sky_bortle")||"{}")||{};}catch(e){}
  var k=pl.lat.toFixed(2)+","+pl.lon.toFixed(2);if(v==null)delete o[k];else o[k]=v;
  localStorage.setItem("sky_bortle",JSON.stringify(o));
  skyRender();skyRefreshPills();
}

// ── Pills and tiles on the main screen ───────────────────────────────────────
// The sky-condition pill gains the cloud amount; the sun tile gains its rating; a pill appears
// when the next sunset or sunrise looks vivid, or the aurora may show. All open the Sky pop-up.
function skyWxExtra(S){
  var now=Date.now(),fc=S.home,tot=skyAt(fc,"cloud_cover",now);if(tot==null||tot<20)return"";
  var hi=skyAt(fc,"cloud_cover_high",now)||0,mid=skyAt(fc,"cloud_cover_mid",now)||0,lo=skyAt(fc,"cloud_cover_low",now)||0;
  return" · "+Math.round(tot)+"% "+(lo>=mid&&lo>=hi?"low":mid>=hi?"mid":"high");
}
function skyPillsHtml(S){
  var h="",now=Date.now();
  var ev=skyEvents(S).filter(function(e){return e.ms>now-10*60000&&e.ms<now+20*3600000;})[0];
  if(ev&&ev.score>=7.5)h+="<span class='ann sky-pill vivid' role='button' tabindex='0' onclick='openSky()'>"+(ev.rise?"🌄 Vivid sunrise likely ":"🌅 Vivid sunset likely ")+skyT(ev.ms)+"</span>";
  var au=window._skyAurora&&window._skyAurora.key===skyKey(S.lat,S.lon)?window._skyAurora.tonight:null;
  if(au&&au.level>=2)h+="<span class='ann sky-pill aurora' role='button' tabindex='0' onclick='openSky()'>🌌 Aurora "+(au.level>=3?"likely":"possible")+" tonight</span>";
  return h;
}
function skySunSub(S){
  var ev=skyEvents(S).filter(function(e){return e.ms>Date.now();})[0];if(!ev)return null;
  return{k:(ev.rise?"Sunrise":"Sunset")+skyT(ev.ms),h:"<b style='color:"+skyCol(ev.score)+"'>"+(ev.rise?"🌄 ":"🌅 ")+ev.word+" "+(ev.score>=10?"10":ev.score.toFixed(1))+"</b>"};
}
function skyKey(lat,lon){return lat.toFixed(2)+","+lon.toFixed(2);}
function skyRefreshPills(){
  var pl=skyPlace();if(!pl)return;
  skyData(pl.lat,pl.lon).then(function(S){
    var paint=function(){
      window._skyPills=skyPillsHtml(S);window._skyWxExtra=skyWxExtra(S);window._skySunSub=skySunSub(S);
      var el=document.getElementById("sky-pills");if(el)el.innerHTML=window._skyPills;
      var wx=document.getElementById("sky-wx-extra");if(wx)wx.textContent=window._skyWxExtra;
      var ss=document.getElementById("sky-sun-sub");if(ss&&window._skySunSub&&ss.getAttribute("data-k")===window._skySunSub.k)ss.innerHTML=window._skySunSub.h;
    };
    paint();
    skyAuroraTonight(S).then(paint,function(){});
  }).catch(function(){});
}

// ── Aurora ───────────────────────────────────────────────────────────────────
// How far an aurora reaches depends on geomagnetic latitude (distance from the magnetic pole, not
// the geographic one). NOAA's storm scale: Kp 6 storms reach about 55° geomagnetic, Kp 7 about
// 50°, Kp 8 about 45°, Kp 9 about 40°; they happen about 360, 130, 60 and 4 days per 11-year
// solar cycle (Kp 5: about 900). Beyond Kp 9 it's rare great storms, so those figures are rough.
var SKY_GPOLE=[80.8*SKY_RAD,-72.6*SKY_RAD];   // geomagnetic north pole, 2025 (IGRF)
function skyMagLat(lat,lon){
  var p=lat*SKY_RAD,l=lon*SKY_RAD;
  return Math.asin(Math.sin(p)*Math.sin(SKY_GPOLE[0])+Math.cos(p)*Math.cos(SKY_GPOLE[0])*Math.cos(l-SKY_GPOLE[1]))/SKY_RAD;
}
function skyKpNeeded(mlat){return(85-Math.abs(mlat))/5;}
// Nights a year (on average over a solar cycle) with a storm of at least this Kp
var SKY_KP_DAYS=[[4,2500],[5,900],[6,360],[7,130],[8,60],[9,4],[10,0.7],[11,0.17],[12,0.05],[13,0.015]];
function skyAuroraPerYear(kp){
  if(kp<=4)return 2500/11;
  for(var i=1;i<SKY_KP_DAYS.length;i++){var a=SKY_KP_DAYS[i-1],b=SKY_KP_DAYS[i];
    if(kp<=b[0]){var f=(kp-a[0])/(b[0]-a[0]);return Math.exp(Math.log(a[1])*(1-f)+Math.log(b[1])*f)/11;}}
  return 0.003/11;
}
function skyAuroraHowOften(lat,lon){
  var mlat=skyMagLat(lat,lon),kp=skyKpNeeded(mlat),py=skyAuroraPerYear(kp),south=mlat<0;
  var txt;
  if(py>=100)txt="Most clear, dark nights";
  else if(py>=25)txt="Many nights a year (around "+Math.round(py/5)*5+")";
  else if(py>=4)txt="Around "+Math.round(py)+" nights a year, more often near solar maximum";
  else if(py>=0.9)txt="A night or two a year, mostly near solar maximum";
  else if(py>=0.4)txt="About once every "+Math.max(2,Math.round(1/py))+" years";
  else if(py>=0.04)txt="About once every "+(Math.round(1/py/5)*5||5)+" years, in a big storm";
  else if(py>=0.004)txt="About once a century or two, in a great storm like 1859 or 1921";
  else txt="Almost never: perhaps once in several centuries";
  return{mlat:mlat,kp:kp,py:py,txt:txt,name:south?"aurora australis":"aurora borealis",dir:south?"southern":"northern"};
}
// Tonight: NOAA's 3-day Kp forecast against the Kp this place needs, with cloud and moonlight
var _skyKp=null;
function skyKpForecast(){
  if(_skyKp&&Date.now()-_skyKp.at<60*60000)return _skyKp.p;
  var p=fetchJSONTimeout("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json",9000).then(function(rows){
    // Now [{"time_tag":"2026-12-13T00:00:00","kp":0.67,"observed":"observed","noaa_scale":null}, …];
    // older copies were a table with a header row. Times are UTC. Either is read.
    return(rows||[]).map(function(r){
      var tag=Array.isArray(r)?r[0]:r&&r.time_tag,k=Array.isArray(r)?r[1]:r&&r.kp;
      tag=String(tag||"").replace(" ","T");if(!/Z|[+-]\d\d:?\d\d$/.test(tag))tag+="Z";
      return{t:Date.parse(tag),kp:parseFloat(k)};
    }).filter(function(r){return!isNaN(r.t)&&!isNaN(r.kp);});
  });
  _skyKp={at:Date.now(),p:p};p.catch(function(){_skyKp=null;});
  return p;
}
function skyAuroraTonight(S){
  var how=skyAuroraHowOften(S.lat,S.lon),n=skyNights(S,skyBortle(S.lat,S.lon).v)[0];
  return skyKpForecast().then(function(kp){
    var res={how:how,kpMax:null,level:0,txt:""};
    if(!n){res.txt="No dark sky tonight";return res;}
    // Kp periods are 3 hours, so take any that overlap the dark hours
    var w=kp.filter(function(r){return r.t+3*3600000>n.dusk&&r.t<n.dawn;});
    if(!w.length){res.txt="No forecast for tonight yet";return res;}
    var top=w.reduce(function(a,b){return b.kp>a.kp?b:a;});
    res.kpMax=top.kp;res.from=Math.max(top.t,n.dusk);res.to=Math.min(top.t+3*3600000,n.dawn);
    var gap=how.kp-top.kp;
    res.level=gap<=0?3:gap<=1?2:gap<=2?1:0;
    if(n.cloud>=70&&res.level>0){res.level=Math.min(res.level,1);res.cloudy=true;}
    window._skyAurora={key:skyKey(S.lat,S.lon),tonight:res};
    return res;
  });
}
function skyAuroraCard(au,how){
  var lines=[],head,badge="";
  lines.push("How often here: "+how.txt.charAt(0).toLowerCase()+how.txt.slice(1)+". It needs a storm of about Kp "+(Math.round(how.kp*10)/10)+" to reach this far, low on the "+how.dir+" horizon.");
  if(au&&au.kpMax!=null){
    var when=skyT(au.from)+"–"+skyT(au.to);
    if(au.level>=3)head="Likely tonight, "+when;
    else if(au.level===2)head="Possible tonight, "+when;
    else if(au.level===1)head="Unlikely tonight";
    else head="Not expected tonight";
    lines.unshift("NOAA forecasts Kp "+au.kpMax.toFixed(1)+" at most tonight"+(au.level>=2?" ("+when+")":"")+".");
    if(au.level>=2)lines.push("Look low on the "+how.dir+" horizon away from lights. A phone camera on night mode shows it before your eyes do.");
    if(au.cloudy)lines.push("Cloud will likely hide it.");
    badge="<span class='sky-badge' style='--c:"+(au.level>=3?"#2aa876":au.level===2?"#3a9a8a":"#7a8794")+"'>"+(au.level>=3?"Likely":au.level===2?"Possible":au.level===1?"Unlikely":"Quiet")+"</span>";
  }else if(au&&au.err){head="couldn’t reach NOAA’s forecast";}
  else if(au&&au.txt){head=au.txt.charAt(0).toLowerCase()+au.txt.slice(1);}
  else{head="checking tonight…";}
  return"<div class='sky-card'><div class='sky-head'><span class='sky-ic'>🌌</span><div><b>Aurora: "+head+"</b><small>"+how.name.charAt(0).toUpperCase()+how.name.slice(1)+" · geomagnetic latitude "+Math.abs(Math.round(how.mlat))+"°"+(how.mlat<0?"S":"N")+"</small></div>"+badge+"</div>"
    +"<ul class='sky-why'>"+lines.map(function(w){return"<li>"+skyEsc(w)+"</li>";}).join("")+"</ul></div>";
}

// ── Light pollution atlas ────────────────────────────────────────────────────
// David Lorenz's Light Pollution Atlas 2025 (the World Atlas of artificial night sky brightness,
// recalculated from 2024 VIIRS satellite data), Australian section, at 1/120° (about 1 km).
// lp-au.bin holds it run-length packed, row by row: "LPA1", north edge and west edge (×120),
// rows, cols, then a byte offset per row, then runs of (zone byte, varint length).
// Zones 0–14 are the atlas colours 0, 1a … 7b; each has a zenith sky brightness range in
// magnitudes per square arcsecond, turned into an approximate Bortle class.
var SKY_LP_SQM=[22.0,21.96,21.91,21.85,21.75,21.60,21.38,21.08,20.70,20.25,19.76,19.22,18.66,18.09,17.5];
var SKY_LP_ZONE="0 1a 1b 2a 2b 3a 3b 4a 4b 5a 5b 6a 6b 7a 7b".split(" ");
var SKY_SQM_BORTLE=[[21.99,99,1],[21.89,21.99,2],[21.69,21.89,3],[20.49,21.69,4],[19.50,20.49,5],[18.94,19.50,6],[18.38,18.94,7],[17.80,18.38,8],[0,17.80,9]];
function skySqmBortle(s){
  for(var i=0;i<SKY_SQM_BORTLE.length;i++){var r=SKY_SQM_BORTLE[i];
    if(s>=r[0]){if(r[2]===1)return 1;if(r[2]===9)return 9;return r[2]+(r[1]-s)/(r[1]-r[0])-0.5;}}
  return 9;
}
var _skyLP=null,_skyLPp=null;
function skyAtlasLoad(){
  if(_skyLPp)return _skyLPp;
  _skyLPp=fetch("lp-au.bin?v=1").then(function(r){if(!r.ok)throw new Error("atlas "+r.status);return r.arrayBuffer();}).then(function(buf){
    var dv=new DataView(buf);
    if(String.fromCharCode(dv.getUint8(0),dv.getUint8(1),dv.getUint8(2),dv.getUint8(3))!=="LPA1")throw new Error("atlas format");
    var lat0=dv.getInt16(4,true),lon0=dv.getInt16(6,true),rows=dv.getUint16(8,true),cols=dv.getUint16(10,true);
    var offs=new Uint32Array(rows);for(var i=0;i<rows;i++)offs[i]=dv.getUint32(12+4*i,true);
    _skyLP={lat0:lat0,lon0:lon0,rows:rows,cols:cols,offs:offs,data:new Uint8Array(buf,12+4*rows),cache:{}};
    return _skyLP;
  }).catch(function(e){_skyLPp=null;throw e;});
  return _skyLPp;
}
function skyAtlasRow(y){
  var L=_skyLP,c=L.cache[y];if(c)return c;
  var row=new Uint8Array(L.cols),p=L.offs[y],x=0,d=L.data;
  while(x<L.cols){var v=d[p++],n=0,sh=0,b;do{b=d[p++];n|=(b&127)<<sh;sh+=7;}while(b&128);row.fill(v,x,x+n);x+=n;}
  var keys=Object.keys(L.cache);if(keys.length>60)delete L.cache[keys[0]];
  return(L.cache[y]=row);
}
// The atlas zone at a spot: the middle value of the 3 × 3 pixels around it (about 3 km)
function skyAtlasZone(lat,lon){
  var L=_skyLP;if(!L)return null;
  var y=Math.floor(L.lat0-lat*120),x=Math.floor(lon*120-L.lon0);
  if(y<1||y>=L.rows-1||x<1||x>=L.cols-1)return null;
  var v=[];for(var j=-1;j<=1;j++){var r=skyAtlasRow(y+j);for(var i=-1;i<=1;i++)v.push(r[x+i]);}
  v.sort(function(a,b){return a-b;});return v[4];
}
function skyAtlasBortle(lat,lon){var z=skyAtlasZone(lat,lon);return z==null?null:skySqmBortle(SKY_LP_SQM[z]);}
function skyAtlasSqmTxt(lat,lon){
  var z=skyAtlasZone(lat,lon);if(z==null)return"";
  var lo=[22.0,21.99,21.93,21.89,21.81,21.69,21.51,21.25,20.91,20.49,20.02,19.50,18.95,18.38,17.80],hi=[22.0,21.99,21.93,21.89,21.81,21.69,21.51,21.25,20.91,20.49,20.02,19.50,18.95,18.38];
  return z===0?"22.0 mag/arcsec² (zone 0)":z===14?"brighter than 17.8 mag/arcsec² (zone 7b)":(lo[z+1]||17.8).toFixed(2)+"–"+lo[z].toFixed(2)+" mag/arcsec² (zone "+SKY_LP_ZONE[z]+")";
}
