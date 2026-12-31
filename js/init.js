// Comfort Score · init.js — start-up: runs last
// Loaded by index.html (classic script, deferred, in a fixed order). All names are global.
// ── Init ───────────────────────────────────────────────────────────────────
// The loading screen goes once the first score is drawn (or a load fails and says why)
(function(){
  var rs=renderScore;renderScore=function(areaId){var r=rs.apply(this,arguments);if(window.appReady)appReady();
    if(areaId==="live-score-area"&&typeof skyRefreshPills==="function")skyRefreshPills();return r;};
  var os=openSearch;openSearch=function(){if(window.appReady)appReady();return os.apply(this,arguments);};
  var st=document.getElementById("live-status");
  if(st&&window.MutationObserver)new MutationObserver(function(){if(/fail|error|denied|couldn/i.test(st.textContent)&&window.appReady)appReady();}).observe(st,{childList:true,characterData:true,subtree:true});
})();
initRainPref();
buildSettings();
climReady();
syncSlidersFromAdv();
initUnit();
initLivPrefs();
applySliderLock();
initTempPrefs();
initSleepPrefs();
viewFromAddress();
(function(){
  var p=new URLSearchParams(window.location.search);
  var lat=parseFloat(p.get('lat')),lon=parseFloat(p.get('lon')),label=p.get('label')||'';
  if(!isNaN(lat)&&!isNaN(lon)){fetchWeather(lat,lon,label||null);return;}
  var def=localStorage.getItem("default_loc");
  if(def){
    try{
      var d=JSON.parse(def);
      if(d.type==="wunderground"){fetchWU(d.stationId,d.apiKey,d.label,null);return;}
      fetchWeather(d.lat,d.lon,d.label);
      return;
    }catch(e){}
  }
  if(welcomeDue()!=="tour")detectLocation();                   // the tour ends by asking for a place
})();
if(welcomeDue())welcomeOpen(welcomeDue());
syncStartup();
