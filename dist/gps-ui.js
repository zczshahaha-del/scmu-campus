import {createGeoScene} from './geo-scene.js?v=20261118-walk';
import {createCampusGraph, findGpsRoute, GpsNavigator, LocationSession, toMeters, validateFix, isPositionJump} from './gps-core.js?v=20261118-walk';

const NS = 'http://www.w3.org/2000/svg';
function svgNode(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}
const pathData = points => points.map(([x,y],i) => (i ? 'L' : 'M') + x.toFixed(2) + ',' + (-y).toFixed(2)).join(' ');
const messages = {
  idle:'未开启定位', requesting:'正在获取手机位置…', verifying:'正在确认位置…', located:'已定位',
  tracking:'定位正常', approaching:'接近路口', arrived:'已到达楼旁道路', weak:'位置误差较大',
  stale:'位置已过期', jump:'位置发生跳动', ambiguous:'附近有多条相邻道路', offroute:'已偏离路线',
  backward:'可能走反方向', outside:'当前位置在校区外', paused:'已暂停定位', invalid:'位置暂不可用',
  denied:'定位权限未开启', unavailable:'暂时无法获取位置', timeout:'定位超时，正在重试',
  unsupported:'浏览器不支持定位', disconnected:'附近没有可连通的道路', loading:'正在加载校园地图…', error:'地图加载失败'
};
const hints = {
  requesting:'请允许浏览器使用你的位置。', verifying:'正在用连续定位确认方向。', weak:'请移到开阔处，位置稳定后继续提示。',
  stale:'请保持页面打开，等待手机更新位置。', jump:'等待位置稳定后再提示转弯。', ambiguous:'请沿实际道路前行，等手机确认位置。',
  offroute:'核对身边路名，再从当前位置重新规划。', backward:'请核对前进方向和路名。', outside:'抵达民族大道校区后可以开始校内导航。',
  paused:'回到页面后会重新确认位置。', denied:'请在浏览器的站点设置中允许定位，再点重试。',
  unsupported:'请用手机 Safari 或 Chrome 打开此链接。', unavailable:'请检查系统定位，或移到室外。',
  disconnected:'请靠近校内道路后再试。', timeout:'请保持页面打开并检查系统定位。', invalid:'请等待手机更新位置。'
};
const meters = n => n < 5 ? Math.ceil(Math.max(0,n)) : Math.round(n/5)*5;

export function initGpsUI({host, places, isFavorite, toggleFavorite, onGuide}) {
  const byId = new Map(places.map(p => [p.id,p]));
  const panel = document.createElement('section');
  panel.id='gps-panel';
  panel.className='gps-panel';
  panel.hidden=true;
  panel.setAttribute('aria-label','校园步行导航');
  panel.innerHTML = `
    <div class="walk-atlas" id="walk-atlas">
      <div id="gps-scene" aria-label="真实坐标校园地图"></div>
      <svg id="gps-map" hidden role="img" aria-label="校园俯视图，蓝点为手机位置，橙线为步行路线">
        <g id="gps-base"></g><path id="gps-route-path"/><g id="gps-route-endpoints"></g>
        <g id="gps-map-turn" visibility="hidden"><circle r="8"/><text></text></g>
        <g id="gps-marker" visibility="hidden"><circle class="gps-accuracy"/><circle class="gps-dot" r="6"/><text class="gps-marker-label">我在这里</text></g>
      </svg>
      <div class="walk-top">
        <button class="walk-search" id="gps-find" disabled><span aria-hidden="true">⌕</span> 搜索教学楼、图书馆、食堂</button>
        <div class="walk-instruction" id="gps-instruction" hidden>
          <span id="gps-turn-symbol" aria-hidden="true"></span><div><small id="gps-auto-label">下一步</small>
          <strong id="gps-turn-title" role="status"></strong><p id="gps-turn-detail"></p></div>
        </div>
      </div>
      <div class="walk-tools" aria-label="地图操作">
        <button id="gps-dimension" aria-label="切换到2D俯视" disabled>2D</button>
        <button id="gps-follow" aria-label="显示我的位置" disabled><span aria-hidden="true">⌖</span><small>位置</small></button>
        <button id="gps-options" aria-label="更多地图工具">•••</button>
      </div>
      <div class="walk-credit"><span id="gps-status-title" role="status"></span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>
    </div>
    <section class="walk-sheet" aria-label="目的地与导航操作">
      <div class="walk-dest-row"><div><small id="gps-trip-label">目的地</small><h2 id="gps-destination">选择目的地</h2></div>
        <button id="gps-star" class="walk-star" aria-pressed="false" hidden>☆ 收藏</button></div>
      <p id="gps-summary">路线到楼旁道路，入口请核对门牌。</p>
      <div class="walk-actions"><button id="gps-choose" disabled>更换地点</button><button id="gps-action" class="walk-primary" disabled>开始导航 →</button></div>
    </section>`;
  host.append(panel);
  const dialog=document.createElement('dialog');
  dialog.className='route-dialog gps-destination-dialog';dialog.id='gps-destination-dialog';dialog.setAttribute('aria-labelledby','gps-picker-title');
  dialog.innerHTML=`<div class="dialog-top"><h2 id="gps-picker-title">选择目的地</h2><button id="gps-picker-close" aria-label="关闭地点选择">×</button></div>
    <label for="gps-search">楼号或地点名</label><input id="gps-search" type="search" placeholder="例如 10号楼、图书馆" autocomplete="off">
    <button id="gps-favorites" class="gps-favorites" aria-pressed="false">☆ 只看收藏</button><div id="gps-destinations" class="picker-results"></div>`;
  const options=document.createElement('dialog');
  options.className='route-dialog walk-options';options.setAttribute('aria-labelledby','walk-tools-title');
  options.innerHTML=`<div class="dialog-top"><h2 id="walk-tools-title">地图工具</h2><button id="gps-options-close" aria-label="关闭地图工具">×</button></div>
    <div class="walk-options-grid"><button id="gps-zoom-in">＋ 放大</button><button id="gps-zoom-out">− 缩小</button><button id="gps-overview">全校视野</button><button id="gps-rotate">旋转 45°</button><button id="gps-drag-mode" aria-pressed="false">拖动旋转</button><button id="gps-voice" aria-pressed="false">语音提示关</button><button id="gps-enable" aria-pressed="false">开启定位</button><button id="gps-close">资料导览</button></div>
    <p>位置只在这台设备上计算。请保持页面在前台，锁屏或切换应用会暂停定位。蓝点是手机位置，淡蓝圈表示误差。定位误差超过 25 米时暂停转弯提示。</p>
    <p>12 处目的地已匹配地图坐标。路线沿公开道路到楼旁，楼高为示意。更多宿舍、校门和入口资料可在「资料导览」查看。 <a href="./campus-geo.json" target="_blank" rel="noopener">坐标来源 ↗</a></p>`;
  document.body.append(dialog, options);
  const $=id=>document.getElementById(id), atlas=$('walk-atlas'), map=$('gps-map'),base=$('gps-base'),marker=$('gps-marker');
  let data,graph,geoScene,viewMode='3d',rotating=false,loadPromise,session;
  let rawPosition=null,fix=null,trusted=null,route=null,nav=null,destinationId='library';
  let walking=false,wanted=false,following=true,voice=false,onlyFavorites=false,ticker=null,status='idle',closed=true;
  let view=null,drag=null,pinch=null,stepState=null,showingRoute=false;
  const pointers=new Map();

  function renderUI() {
    const place=byId.get(destinationId), active=walking&&stepState&&['tracking','approaching','arrived'].includes(status);
    const ready=!!data, retry=walking&&!wanted;
    panel.dataset.status=status;
    panel.dataset.walking=String(walking);
    $('gps-find').hidden=walking;
    $('gps-instruction').hidden=!walking;
    $('gps-find').disabled=!ready;
    $('gps-follow').disabled=!ready;
    $('gps-status-title').textContent=messages[status]??status;
    $('gps-destination').textContent=place?.name||'选择目的地';
    $('gps-trip-label').textContent=walking?'步行导航 · 目的地':'目的地';
    $('gps-star').hidden=!place||!ready;
    const saved=place&&isFavorite(place.id);
    $('gps-star').setAttribute('aria-pressed',String(!!saved));
    $('gps-star').textContent=saved?'★ 已收藏':'☆ 收藏';
    $('gps-star').setAttribute('aria-label',(saved?'取消收藏':'收藏')+(place?.name||'目的地'));
    const distance=active?stepState.remaining:route?.total;
    $('gps-summary').textContent=!walking&&hints[status]&&status!=='requesting'?hints[status]:(Number.isFinite(distance)?(walking?'剩余约 ':'从我的位置步行约 ')+meters(distance)+' 米 · ':'')+(place?'终点在楼旁道路，请核对入口。':'选择楼栋后可从当前位置出发。');
    $('gps-choose').disabled=!ready;
    $('gps-choose').textContent=walking?(route?(showingRoute?'回到我的位置':'看全程'):'更换地点'):'更换地点';
    $('gps-action').disabled=!ready||!place;
    $('gps-action').textContent=retry?'重试定位':walking?'结束导航':'开始导航 →';
    $('gps-enable').textContent=wanted?'停止定位':'开启定位';
    $('gps-enable').setAttribute('aria-pressed',String(wanted));
    $('gps-follow').setAttribute('aria-pressed',String(following&&wanted));
    $('gps-dimension').disabled=!geoScene;
    $('gps-dimension').textContent=geoScene?(viewMode==='3d'?'2D':'3D'):'2D';
    $('gps-dimension').setAttribute('aria-label',!geoScene?'当前为2D俯视':viewMode==='3d'?'切换到2D俯视':'切换到3D视角');
    $('gps-rotate').disabled=$('gps-drag-mode').disabled=viewMode!=='3d';
    if(!walking)return;
    const step=active?route.steps[stepState.stepIndex]:null;
    const actions={left:'左转',right:'右转',straight:'直行',uturn:'掉头',arrive:'到达'};
    $('gps-auto-label').textContent=status==='arrived'?'到达目的地':active?'下一步':'定位状态';
    $('gps-turn-symbol').textContent=step?.symbol||'⌖';
    $('gps-turn-title').textContent=!active?messages[status]||status:status==='arrived'?'已到楼旁道路':
      (stepState.turnDistance<3?'就在前方':'约 '+meters(stepState.turnDistance)+' 米后')+actions[step.kind];
    $('gps-turn-detail').textContent=!active?(hints[status]||'位置稳定后会自动更新。'):step.kind==='arrive'?'请按现场门牌确认入口':step.title.replace(/^(左转|右转|直行|掉头)进入/,'进入');
    if(status==='offroute'||status==='disconnected')$('gps-choose').textContent='重新规划';
    if(retry)$('gps-choose').textContent='退出导航';
  }
  function setStatus(next) {
    status=next;
    if(!['approaching','tracking','arrived'].includes(next)) {
      stepState=null;
      showTurn(null);
    }
    if(fix&&['stale','jump','paused','unavailable','timeout'].includes(next)&&graph?.contains(fix.point)){
      marker.dataset.quality='stale';
      geoScene?.setPosition(fix,'stale');
    }
    renderUI();
  }
  function refreshFavorite(){renderUI();if(dialog.open)renderDestinations();}
 function setView(box){view={...box};map.setAttribute('viewBox',`${view.x} ${view.y} ${view.w} ${view.h}`);updateMarker();}
 function fit(points){geoScene?.fit(points);const box=atlas.getBoundingClientRect(),ratio=box.width/Math.max(1,box.height),xs=points.map(p=>p[0]),ys=points.map(p=>-p[1]);let w=Math.max(130,Math.max(...xs)-Math.min(...xs)+100),h=Math.max(180,Math.max(...ys)-Math.min(...ys)+150);h*=1.35;w=Math.max(w,h*ratio);h=Math.max(h,w/ratio);setView({x:(Math.min(...xs)+Math.max(...xs)-w)/2,y:(Math.min(...ys)+Math.max(...ys)-h)/2+-h*.04,w,h});}
 function follow(){if(!fix||!graph?.contains(fix.point))return;geoScene?.follow(fix.point);const r=atlas.getBoundingClientRect(),w=260,h=w*r.height/Math.max(1,r.width);setView({x:fix.point[0]-w/2,y:-fix.point[1]-h*.55,w,h});}
 function setFollowing(on){following=on;$('gps-follow').setAttribute('aria-pressed',String(on));if(on)follow();}
 function zoom(factor){if(!view)return;setFollowing(false);if(geoScene){geoScene.zoom(factor);return;}const w=Math.max(80,Math.min(2600,view.w*factor)),h=w*view.h/view.w;setView({x:view.x+(view.w-w)/2,y:view.y+(view.h-h)/2,w,h});}
 function updateMarker(){
  if(!view)return;const unit=view.w/Math.max(1,atlas.getBoundingClientRect().width);
  marker.querySelector('.gps-dot').setAttribute('r',6*unit);const label=marker.querySelector('text');label.setAttribute('x',10*unit);label.setAttribute('y',-11*unit);label.setAttribute('font-size',12*unit);label.setAttribute('stroke-width',3*unit);
  const dot=marker.querySelector('.gps-dot');dot.setAttribute('stroke-width',2.5*unit);
  const boxes=[];
  const allLabels=[...base.querySelectorAll('text')].sort((a,b)=>Number(b.dataset.place===destinationId)-Number(a.dataset.place===destinationId)||Number(b.classList.contains('gps-building-name'))-Number(a.classList.contains('gps-building-name')));
  for(const label of allLabels){const building=label.classList.contains('gps-building-name'),size=building?11:10,x=Number(label.getAttribute('x')),y=Number(label.getAttribute('y')),w=label.textContent.length*size*unit,h=15*unit;label.style.fontSize=size*unit+'px';label.style.strokeWidth=3*unit+'px';const r={l:x-w/2,r:x+w/2,t:y-h,b:y+4*unit};const off=r.r<view.x||r.l>view.x+view.w||r.b<view.y||r.t>view.y+view.h;const crowded=boxes.some(b=>r.l<b.r&&r.r>b.l&&r.t<b.b&&r.b>b.t);const show=!off&&(!crowded||label.dataset.place===destinationId);label.style.display=show?'block':'none';if(show)boxes.push(r);}
  const turn=$('gps-map-turn');turn.querySelector('circle').setAttribute('r',10*unit);turn.querySelector('text').setAttribute('font-size',14*unit);
  const endpoints=$('gps-route-endpoints');endpoints.querySelectorAll('circle').forEach(c=>{c.setAttribute('r',6*unit);c.setAttribute('stroke-width',2*unit);});
 }
 function drawMap(){
  const addPath=(parent,p,cls)=>{const node=svgNode('path',{d:pathData(p),class:cls});parent.append(node);return node;};
  addPath(base,data.boundary.map(toMeters),'gps-campus-boundary');
  for(const land of data.land)addPath(base,land.p.map(toMeters),'gps-land-'+land.kind);
  for(const building of data.buildings)addPath(base,building.p.map(toMeters),'gps-building');
  for(const road of data.roads)addPath(base,road.p.map(p=>toMeters(p.slice(1))),'gps-road');
  const taken=[];
  for(const road of [...data.roads].sort((a,b)=>Number(a.unnamed)-Number(b.unnamed))){if(road.unnamed)continue;const p=toMeters(road.p[Math.floor(road.p.length/2)].slice(1));if(taken.some(v=>Math.hypot(v[0]-p[0],v[1]-p[1])<45))continue;taken.push(p);base.append(svgNode('text',{x:p[0],y:-p[1],class:'gps-road-name'},road.name));}
  for(const [id,destination]of Object.entries(data.destinations)){const p=toMeters(destination.geo),name=byId.get(id)?.short||byId.get(id)?.name||id;const text=svgNode('text',{x:p[0],y:-p[1],class:'gps-building-name'},name);text.dataset.place=id;base.append(text);}
  fit(data.boundary.map(toMeters));
 }
  function showTurn(step) {
    const turn=$('gps-map-turn');
    const point=step&&route?.points[step.pointIndex];
    turn.setAttribute('visibility',point?'visible':'hidden');
    if(point){
      turn.setAttribute('transform',`translate(${point[0]},${-point[1]})`);
      turn.querySelector('text').textContent=step.symbol;
    }
    geoScene?.setTurn(point?{point,symbol:step.symbol}:null);
  }
  function setMode(mode) {
    viewMode=geoScene?mode:'2d';
    panel.dataset.view=viewMode;
    geoScene?.setMode(viewMode);
    map.hidden=!!geoScene;
    map.style.display=geoScene?'none':'block';
    if(showingRoute&&route)fit(route.points);
    else if(following&&fix)follow();
    renderUI();
  }
  async function load(){
    if(data)return;
    if(!loadPromise)loadPromise=fetch(new URL('./campus-geo.json',import.meta.url)).then(async response=>{
      if(!response.ok)throw Error('无法加载地图');
      const next=await response.json();
      graph=createCampusGraph(next);
      data=next;
      try {
        geoScene=createGeoScene({host:$('gps-scene'),data,places,
          onInteraction:()=>{showingRoute=false;setFollowing(false);renderUI();},
          onDestination:chooseDestination,
          onUnavailable:()=>{
            geoScene=null;$('gps-scene').hidden=true;setMode('2d');
            if(!fix&&!route)fit(data.boundary.map(toMeters));
          }
        });
      } catch {$('gps-scene').hidden=true;}
      if(!closed)geoScene?.activate();
      drawMap();setMode(geoScene?'3d':'2d');
    }).catch(error=>{data=null;loadPromise=null;throw error;});
    await loadPromise;
  }
  function clearRoute() {
    route=null;nav=null;stepState=null;showingRoute=false;
    geoScene?.setRoute(null);showTurn(null);
    $('gps-route-path').removeAttribute('d');$('gps-route-endpoints').replaceChildren();
  }
  function buildRoute(){
    if(!destinationId||!rawPosition||!validateFix(rawPosition).ok||!graph.contains(fix.point))return false;
    const next=findGpsRoute(graph,[fix.longitude,fix.latitude],destinationId);
    clearRoute();
    if(!next){setStatus('disconnected');return false;}
    route=next;
    if(walking)nav=new GpsNavigator(route);
    geoScene?.setRoute(route);
    $('gps-route-path').setAttribute('d',pathData(route.points));
    const ends=$('gps-route-endpoints');
    for(const [point,style] of [[route.points[0],'gps-origin'],[route.points.at(-1),'gps-destination-dot']]){
      ends.append(svgNode('circle',{cx:point[0],cy:-point[1],class:style}));
    }
    updateMarker();
    return true;
  }
  function speak(text) {
    if(!voice||!text||closed||document.hidden)return;
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang='zh-CN';utterance.rate=.95;
    speechSynthesis.cancel();speechSynthesis.speak(utterance);
  }
  function navigate(position) {
    const state=nav.update(position);
    stepState=state;
    setStatus(state.status);
    const step=route.steps[state.stepIndex];
    if(step&&['tracking','approaching'].includes(state.status))showTurn(step.kind==='arrive'?null:step);
    else showTurn(null);
    speak(state.announcement);
  }
  function updatePosition(position) {
    if(!wanted||closed||document.hidden)return;
    const valid=validateFix(position),next=valid.fix;
    if(!next||next.timestamp>Date.now()+2000){nav?.resetConfirmation();setStatus('invalid');return;}
    if(trusted&&next.timestamp<trusted.timestamp)return;
    if(!valid.ok&&valid.status==='stale'){nav?.resetConfirmation();setStatus('stale');return;}
    if(valid.ok&&trusted&&Date.now()-trusted.timestamp<10000&&isPositionJump(trusted,next)){
      nav?.resetConfirmation();setStatus('jump');return;
    }
    rawPosition=position;fix=next;
    if(!graph.contains(fix.point)){
      trusted=null;nav?.resetConfirmation();marker.setAttribute('visibility','hidden');geoScene?.setPosition(null);
      setStatus('outside');return;
    }
    if(valid.ok)trusted=fix;
    marker.setAttribute('visibility','visible');
    marker.setAttribute('transform',`translate(${fix.point[0]},${-fix.point[1]})`);
    marker.querySelector('.gps-accuracy').setAttribute('r',Math.max(2,fix.accuracy));
    marker.dataset.quality=valid.ok?'good':'weak';geoScene?.setPosition(fix,marker.dataset.quality);
    if(!valid.ok){nav?.resetConfirmation();setStatus(valid.status);return;}
    if(following)follow();
    if(walking){
      if(!route&&!buildRoute())return;
      navigate(position);
    }else{
      if(destinationId&&(!route||Math.hypot(fix.point[0]-route.points[0][0],fix.point[1]-route.points[0][1])>12)){
        if(!buildRoute())return;
      }
      setStatus('located');
    }
  }
  function stopLocation() {
    wanted=false;session?.stop();clearInterval(ticker);ticker=null;
    fix=null;trusted=null;rawPosition=null;walking=false;setFollowing(false);
    marker.setAttribute('visibility','hidden');geoScene?.setPosition(null);clearRoute();
    if('speechSynthesis' in window)speechSynthesis.cancel();
    setStatus('idle');
  }
  function startLocation(){
    if(wanted||!data)return;
    wanted=true;setFollowing(true);setStatus('requesting');
    let provider;try{provider=navigator.geolocation;}catch{}
    session=new LocationSession({geolocation:provider,onPosition:updatePosition,onError:error=>{
      if(!wanted||closed)return;
      nav?.resetConfirmation();
      if(error.code===0||error.code===1){
        const wasWalking=walking;
        stopLocation();walking=wasWalking;
        setStatus(error.code===1?'denied':'unsupported');
      }else setStatus(error.code===3?'timeout':'unavailable');
    }});
    session.start();
    if(wanted)ticker=setInterval(()=>{
      if(!document.hidden&&fix&&Date.now()-fix.timestamp>10000&&status!=='stale'&&status!=='outside'){
        nav?.resetConfirmation();setStatus('stale');
      }
    },1500);
  }
  function startWalk(){
    walking=true;clearRoute();setFollowing(true);
    if(!wanted){startLocation();return;}
    if(rawPosition&&validateFix(rawPosition).ok&&graph.contains(fix.point)){
      if(buildRoute())navigate(rawPosition);
    }else setStatus(fix?status:'requesting');
  }
  function fitDestination(id) {
    const target=data?.destinations[id];
    if(!target)return;
    const footprint=data.buildings.find(b=>b.id===target.osmWay);
    fit(footprint?footprint.p.map(toMeters):[toMeters(target.geo)]);
  }
  function chooseDestination(id) {
    if(!data?.destinations[id])return false;
    destinationId=id;walking=false;clearRoute();geoScene?.choose(id);
    if(rawPosition&&validateFix(rawPosition).ok&&graph.contains(fix.point)){
      if(buildRoute()){setFollowing(false);fit(route.points);setStatus('located');}
    }else{
      setFollowing(false);fitDestination(id);
      renderUI();
    }
    return true;
  }
  function renderDestinations() {
    const query=$('gps-search').value.trim().toLowerCase().replace(/教学/g,'');
    const results=$('gps-destinations');results.replaceChildren();
    const matched=places.filter(p=>data.destinations[p.id]&&(!onlyFavorites||isFavorite(p.id))&&
      [p.name,p.short,...p.tags].join(' ').toLowerCase().replace(/教学/g,'').includes(query))
      .sort((a,b)=>Number(isFavorite(b.id))-Number(isFavorite(a.id))||(b.priority||0)-(a.priority||0));
    for(const place of matched){
      const button=document.createElement('button');button.className='picker-result';
      const text=document.createElement('span'),name=document.createElement('strong'),zone=document.createElement('small');
      name.textContent=place.name;zone.textContent=place.zone;text.append(name,zone);
      const icon=document.createElement('span');icon.setAttribute('aria-hidden','true');icon.textContent=isFavorite(place.id)?'★':'›';
      button.append(text,icon);button.onclick=()=>{dialog.close();chooseDestination(place.id);$('gps-action').focus({preventScroll:true});};
      results.append(button);
    }
    if(!matched.length){
      const msg=document.createElement('p');msg.className='empty';msg.textContent=onlyFavorites?'没有匹配的收藏。':'此地点暂无导航坐标，可在资料导览中查找。';results.append(msg);
    }
  }
  function openPicker(){
    if(!data)return;
    onlyFavorites=false;$('gps-favorites').setAttribute('aria-pressed','false');
    $('gps-search').value='';renderDestinations();dialog.showModal();$('gps-search').focus();
  }
  $('gps-find').onclick=openPicker;
  $('gps-choose').onclick=()=>{
    if(walking&&!wanted){stopLocation();fitDestination(destinationId);return;}
    if(walking&&['offroute','disconnected'].includes(status)){startWalk();return;}
    if(!walking||!route){openPicker();return;}
    showingRoute=!showingRoute;setFollowing(!showingRoute);if(showingRoute)fit(route.points);renderUI();
  };
  $('gps-action').onclick=()=>{
    if(walking&&wanted){stopLocation();fitDestination(destinationId);}else startWalk();
  };
  $('gps-star').onclick=()=>{toggleFavorite(destinationId);};
  $('gps-favorites').onclick=()=>{onlyFavorites=!onlyFavorites;$('gps-favorites').setAttribute('aria-pressed',String(onlyFavorites));renderDestinations();};
  $('gps-search').oninput=renderDestinations;$('gps-picker-close').onclick=()=>dialog.close();
  $('gps-options').onclick=()=>options.showModal();$('gps-options-close').onclick=()=>options.close();
  $('gps-dimension').onclick=()=>setMode(viewMode==='3d'?'2d':'3d');
  $('gps-follow').onclick=()=>{showingRoute=false;if(wanted)setFollowing(true);else startLocation();renderUI();};
  $('gps-enable').onclick=()=>{options.close();if(wanted)stopLocation();else startLocation();};
  $('gps-zoom-in').onclick=()=>{options.close();showingRoute=false;zoom(.7);renderUI();};
  $('gps-zoom-out').onclick=()=>{options.close();showingRoute=false;zoom(1/.7);renderUI();};
  $('gps-overview').onclick=()=>{options.close();if(data){showingRoute=false;setFollowing(false);fit(data.boundary.map(toMeters));renderUI();}};
  $('gps-rotate').onclick=()=>{options.close();showingRoute=false;setFollowing(false);geoScene?.rotate();renderUI();};
  $('gps-drag-mode').onclick=()=>{rotating=!rotating;geoScene?.setRotating(rotating);$('gps-drag-mode').setAttribute('aria-pressed',String(rotating));options.close();};
  $('gps-voice').disabled=!('speechSynthesis' in window);
  $('gps-voice').onclick=()=>{voice=!voice;$('gps-voice').textContent=voice?'语音提示开':'语音提示关';$('gps-voice').setAttribute('aria-pressed',String(voice));if(voice)speak('语音转弯提示已开启');else speechSynthesis.cancel();};
  $('gps-close').onclick=()=>{
    if(options.open)options.close();closed=true;stopLocation();geoScene?.deactivate();panel.hidden=true;host.classList.remove('gps-mode');onGuide();
    document.getElementById('gps-open')?.focus({preventScroll:true});
  };
  document.addEventListener('visibilitychange',()=>{
    if(closed||!wanted)return;
    if(document.hidden){
      session?.stop();nav?.resetConfirmation();setStatus('paused');if('speechSynthesis' in window)speechSynthesis.cancel();
    }else{setStatus('requesting');session?.start();}
  });
  window.addEventListener('pagehide',stopLocation);
 const xy=e=>[e.clientX,e.clientY];
 map.addEventListener('pointerdown',e=>{if(!view)return;map.setPointerCapture(e.pointerId);pointers.set(e.pointerId,xy(e));setFollowing(false);drag={start:xy(e),view:{...view}};if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a[0]-b[0],a[1]-b[1]),view:{...view}};}});
 map.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId)||!view)return;pointers.set(e.pointerId,xy(e));if(pointers.size===2&&pinch){const [a,b]=[...pointers.values()],d=Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),w=Math.max(80,Math.min(2600,pinch.view.w*pinch.distance/d)),h=w*pinch.view.h/pinch.view.w;setView({x:pinch.view.x+(pinch.view.w-w)/2,y:pinch.view.y+(pinch.view.h-h)/2,w,h});}else if(drag){const box=atlas.getBoundingClientRect();setView({...drag.view,x:drag.view.x-(e.clientX-drag.start[0])*drag.view.w/box.width,y:drag.view.y-(e.clientY-drag.start[1])*drag.view.h/box.height});}});
 const release=e=>{pointers.delete(e.pointerId);pinch=null;drag=null;};map.addEventListener('pointerup',release);map.addEventListener('pointercancel',release);map.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?.8:1.25);},{passive:false});
 new ResizeObserver(()=>{if(!closed&&data){if(showingRoute&&route)fit(route.points);else if(following&&fix)follow();else if(view){const box=atlas.getBoundingClientRect();setView({...view,h:view.w*box.height/Math.max(1,box.width)});}}}).observe(atlas);
  return {
    async open({focus=true,destinationId:initialDestination}={}) {
      if(closed){
        closed=false;panel.hidden=false;host.classList.add('gps-mode');setStatus('loading');
        try {await load();if(closed)return;geoScene?.activate();geoScene?.choose(destinationId);setStatus('idle');}
        catch {setStatus('error');$('gps-summary').textContent='请检查网络，再重新加载页面。';return;}
        if(focus)$('gps-find').focus({preventScroll:true});
      }
      if(initialDestination)chooseDestination(initialDestination);
    },
    chooseDestination,refreshFavorite,hasDestination:id=>!!data?.destinations[id],get isOpen(){return !closed;}
  };
}
