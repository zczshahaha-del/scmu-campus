import {createGeoScene} from './geo-scene.js?v=20261023-geo3d1';
import {createCampusGraph,findGpsRoute,GpsNavigator,LocationSession,toMeters,validateFix,isPositionJump} from './gps-core.js?v=20261023-geo3d1';
const NS='http://www.w3.org/2000/svg';
const svgNode=(tag,attrs={},text)=>{const n=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;return n;};
const pathData=points=>points.map((p,i)=>(i?'L':'M')+p[0].toFixed(2)+','+(-p[1]).toFixed(2)).join(' ');
const message={requesting:'正在获取手机位置…',verifying:'正在确认位置，自动提示稍后恢复',tracking:'定位正常 · 自动提示中',approaching:'接近路口 · 自动提示中',arrived:'已到目的楼栋附近道路',weak:'定位误差较大，自动提示已暂停',stale:'位置已过期，等待新的定位',jump:'定位出现跳动，等待位置稳定',ambiguous:'附近路线接近，等待位置更明确',offroute:'已偏离路线，请核对道路后重新规划',backward:'可能走反方向，请核对道路',outside:'当前位置不在本校区范围内',paused:'页面不可见，定位与提示已暂停',located:'定位正常 · 请选择目的地',idle:'开启手机定位，看看自己在哪里',invalid:'无法读取有效位置，正在等待定位'};
export function initGpsUI({host,places,isFavorite}){
 const byId=new Map(places.map(p=>[p.id,p]));
 const panel=document.createElement('section');panel.id='gps-panel';panel.className='gps-panel';panel.hidden=true;panel.setAttribute('aria-label','GPS实时认路地图');
 panel.innerHTML=`<div id="gps-scene" aria-label="真实坐标校园地图"></div><svg id="gps-map" role="img" aria-label="带经纬度的校园道路地图，可拖动及双指缩放"><g id="gps-base"></g><path id="gps-route-path"/><g id="gps-route-endpoints"></g><g id="gps-marker" visibility="hidden"><circle class="gps-accuracy"/><circle class="gps-dot" r="6"/><text class="gps-marker-label">我在这里</text></g></svg><div class="gps-heading"><button id="gps-close">‹ 资料导览</button><span><strong>校园实时定位</strong><small id="gps-view-caption">3D · 真实坐标道路与楼栋</small></span><button id="gps-overview">全校</button></div><div class="gps-view-switch" role="group" aria-label="定位地图视角"><button id="gps-view-3d" aria-pressed="true">3D</button><button id="gps-view-2d" aria-pressed="false">2D 俯视</button></div><div class="gps-status"><strong id="gps-status-title" role="status"></strong><small id="gps-status-detail">定位仅在本页计算，不保存轨迹、不上传位置。</small></div><div class="gps-map-tools"><button id="gps-zoom-in" aria-label="放大定位地图">＋</button><button id="gps-zoom-out" aria-label="缩小定位地图">−</button><button id="gps-rotate" aria-label="旋转地图45度">↻</button><button id="gps-drag-mode" aria-pressed="false" aria-label="切换拖动旋转">✥</button></div><article class="gps-trip" id="gps-trip"><div class="gps-trip-top"><strong id="gps-destination">选择要去的楼栋</strong><span id="gps-auto-label">自动转弯提示</span></div><div class="gps-instruction"><span id="gps-turn-symbol" aria-hidden="true">⌖</span><div><strong id="gps-turn-title" aria-live="polite">先开启定位，再选择目的地</strong><p id="gps-turn-detail">已核对坐标的建筑可自动认路；路线到楼旁道路，入口请现场核对。</p></div></div><div class="gps-trip-actions"><button id="gps-choose">选择目的地</button><button id="gps-replan" hidden>重新规划</button><button id="gps-fit-route" hidden>看全程</button></div><details class="gps-explanation"><summary>定位范围与使用说明</summary><p>位置由手机浏览器提供。设备误差超过 25 米、位置过期、跳动或偏离路线时，暂停自动提示。保持页面在前台；锁屏或切换应用期间暂停，返回后重新确认位置。</p><p>2D 与 3D 共用 OpenStreetMap 的 WGS84 道路和 65 处建筑轮廓；楼高为简化示意。蓝点是手机报告的位置，淡蓝圈表示定位误差，橙线沿校内道路，蓝色虚线仅提示当前位置距路线的间隔。目前 12 处建筑可作定位目的地，路线到楼旁道路。未核实楼门和实时通行，仍需校园实走验证。</p><p>定位只在本页计算，不保存轨迹、不上传坐标。首次使用请允许浏览器定位；内置浏览器不支持时，用手机 Safari / Chrome 打开本网址。</p><a href="./campus-geo.json" target="_blank" rel="noopener">查看坐标数据与来源 ↗</a></details></article><div class="gps-controls"><button id="gps-enable" aria-pressed="false">⌖ 开启定位</button><button id="gps-follow" aria-pressed="true">跟随位置</button><button id="gps-voice" aria-pressed="false">语音关</button></div><a class="gps-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors · ODbL</a>`;
 host.append(panel);
 const dialog=document.createElement('dialog');dialog.className='route-dialog gps-destination-dialog';dialog.id='gps-destination-dialog';dialog.setAttribute('aria-labelledby','gps-picker-title');
 dialog.innerHTML=`<div class="dialog-top"><div><p class="eyebrow">FROM MY LOCATION</p><h2 id="gps-picker-title">从当前位置出发</h2></div><button id="gps-picker-close" aria-label="关闭定位目的地选择" autofocus>×</button></div><p class="gps-picker-note">12 处已匹配建筑 · 路线到楼旁道路</p><label for="gps-search">搜索定位目的地</label><input id="gps-search" type="search" placeholder="试试“10号楼”“图书馆”" autocomplete="off"><button id="gps-favorites" class="gps-favorites" aria-pressed="false">★ 只看收藏</button><div id="gps-destinations" class="picker-results"></div>`;
 document.body.append(dialog);
 const $=id=>document.getElementById(id),map=$('gps-map'),base=$('gps-base'),marker=$('gps-marker');
 let data,graph,geoScene,viewMode='3d',rotating=false,loadPromise,session,rawPosition=null,fix=null,route=null,nav=null,destinationId=null,wanted=false,following=true,voice=false,onlyFavorites=false,ticker=null,status='idle',view=null,drag=null,pinch=null,lastAnnouncement='',closed=true;
 const pointers=new Map();
 function setStatus(next,detail){geoScene?.refresh();status=next;const title=message[next]||next;if($('gps-status-title').textContent!==title)$('gps-status-title').textContent=title;$('gps-status-detail').textContent=detail??(fix?`设备报告误差约 ±${Math.ceil(fix.accuracy)} 米 · ${Math.max(0,Math.floor((Date.now()-fix.timestamp)/1000))} 秒前更新`:'定位仅在本页计算，不保存轨迹、不上传位置。');panel.dataset.status=next;if(!['tracking','approaching','arrived'].includes(next))geoScene?.setTurn(null);if(fix&&['weak','stale','jump','ambiguous','paused'].includes(next))geoScene?.setPosition(fix,next==='weak'?'weak':'stale');if(route&&!['tracking','approaching','arrived'].includes(next)){$('gps-auto-label').textContent='自动提示暂停';$('gps-turn-symbol').textContent='⌖';$('gps-turn-title').textContent=message[next]||next;$('gps-turn-detail').textContent='位置稳定后继续自动提示；偏离路线时请核对道路，再重新规划。';}}
 function setView(box){view={...box};map.setAttribute('viewBox',`${view.x} ${view.y} ${view.w} ${view.h}`);updateMarker();}
 function fit(points){geoScene?.fit(points);const box=panel.getBoundingClientRect(),ratio=box.width/Math.max(1,box.height),xs=points.map(p=>p[0]),ys=points.map(p=>-p[1]);let w=Math.max(130,Math.max(...xs)-Math.min(...xs)+100),h=Math.max(180,Math.max(...ys)-Math.min(...ys)+150);h*=1.35;w=Math.max(w,h*ratio);h=Math.max(h,w/ratio);setView({x:(Math.min(...xs)+Math.max(...xs)-w)/2,y:(Math.min(...ys)+Math.max(...ys)-h)/2+h*.11,w,h});}
 function follow(){if(!fix||!graph?.contains(fix.point))return;geoScene?.follow(fix.point);const r=panel.getBoundingClientRect(),w=260,h=w*r.height/Math.max(1,r.width);setView({x:fix.point[0]-w/2,y:-fix.point[1]-h*.35,w,h});}
 function setFollowing(on){following=on;$('gps-follow').setAttribute('aria-pressed',String(on));if(on)follow();}
 function zoom(factor){if(!view)return;setFollowing(false);if(geoScene){geoScene.zoom(factor);return;}const w=Math.max(80,Math.min(2600,view.w*factor)),h=w*view.h/view.w;setView({x:view.x+(view.w-w)/2,y:view.y+(view.h-h)/2,w,h});}
 function updateMarker(){
  if(!view)return;const unit=view.w/Math.max(1,panel.getBoundingClientRect().width);
  marker.querySelector('.gps-dot').setAttribute('r',6*unit);const label=marker.querySelector('text');label.setAttribute('x',10*unit);label.setAttribute('y',-11*unit);label.setAttribute('font-size',12*unit);label.setAttribute('stroke-width',3*unit);
  const dot=marker.querySelector('.gps-dot');dot.setAttribute('stroke-width',2.5*unit);
  const boxes=[];
  const allLabels=[...base.querySelectorAll('text')].sort((a,b)=>Number(b.dataset.place===destinationId)-Number(a.dataset.place===destinationId)||Number(b.classList.contains('gps-building-name'))-Number(a.classList.contains('gps-building-name')));
  for(const label of allLabels){const building=label.classList.contains('gps-building-name'),size=building?11:10,x=Number(label.getAttribute('x')),y=Number(label.getAttribute('y')),w=label.textContent.length*size*unit,h=15*unit;label.style.fontSize=size*unit+'px';label.style.strokeWidth=3*unit+'px';const r={l:x-w/2,r:x+w/2,t:y-h,b:y+4*unit};const off=r.r<view.x||r.l>view.x+view.w||r.b<view.y||r.t>view.y+view.h;const crowded=boxes.some(b=>r.l<b.r&&r.r>b.l&&r.t<b.b&&r.b>b.t);const show=!off&&(!crowded||label.dataset.place===destinationId);label.style.display=show?'block':'none';if(show)boxes.push(r);}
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
 async function load(){
  if(data)return;if(!loadPromise)loadPromise=fetch(new URL('./campus-geo.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('地图数据未加载');return r.json();}).then(value=>{data=value;graph=createCampusGraph(data);try{geoScene=createGeoScene({host:$('gps-scene'),data,places,onInteraction:()=>setFollowing(false),onDestination:chooseDestination,onUnavailable:()=>{geoScene=null;$('gps-scene').hidden=true;map.style.display='block';setMode('2d');setStatus('3D 画面暂不可用，已切换为同坐标的2D地图');}});}catch{$('gps-scene').hidden=true;}map.style.display=geoScene?'none':'block';geoScene?.activate();drawMap();setMode(geoScene?'3d':'2d');}).catch(e=>{loadPromise=null;throw e;});await loadPromise;
 }
 function speak(text){if(!voice||!text||closed||document.hidden||text===lastAnnouncement)return;lastAnnouncement=text;const utterance=new SpeechSynthesisUtterance(text);utterance.lang='zh-CN';utterance.rate=.95;speechSynthesis.cancel();speechSynthesis.speak(utterance);}
 function updatePosition(position){
  if(!wanted||closed||document.hidden)return;
  const valid=validateFix(position),next=valid.fix;
  // Stale callbacks never replace a newer displayed position.
  if(!next||next.timestamp>(Date.now()+2000)||fix&&next.timestamp<fix.timestamp){if(nav)nav.confirmations=0;marker.dataset.quality='stale';setStatus(valid.status==='stale'?'stale':'invalid');return;}
  if(valid.ok&&isPositionJump(fix,next)){if(nav)nav.confirmations=0;setStatus('jump');return;}
  const navigationState=valid.ok&&nav&&graph.contains(next.point)?nav.update(position):null;
  if(navigationState?.status==='jump'){setStatus('jump');return;}
  rawPosition=position;fix=next;
  if(!graph.contains(fix.point)){if(nav)nav.confirmations=0;marker.setAttribute('visibility','hidden');geoScene?.setPosition(null);setStatus('outside',`设备报告误差约 ±${Math.ceil(fix.accuracy)} 米。仅提供民族大道校区内认路；到校后重新定位。`);return;}
  marker.setAttribute('visibility','visible');marker.setAttribute('transform',`translate(${fix.point[0]},${-fix.point[1]})`);marker.querySelector('.gps-accuracy').setAttribute('r',Math.max(2,fix.accuracy));marker.dataset.quality=valid.ok?'good':valid.status==='stale'?'stale':'weak';geoScene?.setPosition(fix,marker.dataset.quality);
  if(following&&valid.ok)follow();
  if(!valid.ok){nav&&(nav.confirmations=0);setStatus(valid.status);return;}
  if(destinationId&&!route){plan();return;}
  if(nav){renderNavigation(navigationState||{status:'verifying'});}else setStatus('located','位置已显示。选择目的地后，路线与转弯提示会自动更新。设备报告误差约 ±'+Math.ceil(fix.accuracy)+' 米。');
 }
 function renderNavigation(state){
  setStatus(state.status);if(state.stepIndex===undefined||state.status==='verifying')return;
  const step=route.steps[state.stepIndex];geoScene?.setTurn(state.status==='approaching'&&step.kind!=='arrive'?{point:route.points[step.pointIndex],symbol:step.symbol}:null);$('gps-turn-symbol').textContent=state.status==='arrived'?'◎':state.status==='approaching'?step.symbol:'↑';
  $('gps-turn-title').textContent=state.status==='arrived'?'已到楼旁道路，请核对入口':state.status==='approaching'?(step.kind==='arrive'?'即将到达楼栋附近':'前方'+step.title):`沿${state.road}前行`;
  $('gps-turn-detail').textContent=state.status==='arrived'?'楼门位置和开放情况请按现场门牌核对。':`下一步：${step.title} · 路线剩余约 ${Math.max(10,Math.round(state.remaining/10)*10)} 米（公开道路估算）`;
  $('gps-auto-label').textContent=state.status==='arrived'?'已到达':`自动提示 · ${state.stepIndex+1}/${route.steps.length}`;
  speak(state.announcement);
 }
 function clearTrip(){route=null;nav=null;geoScene?.setRoute(null);geoScene?.choose(destinationId);$('gps-destination').textContent=destinationId?byId.get(destinationId).name+' · 附近道路':'选择要去的楼栋';$('gps-turn-title').textContent=destinationId?'等待校内定位后规划路线':'先开启定位，再选择目的地';$('gps-turn-detail').textContent='GPS 路线到已匹配建筑附近道路；位置稳定后自动提示转弯。';$('gps-turn-symbol').textContent='⌖';$('gps-auto-label').textContent='自动转弯提示';$('gps-route-path').removeAttribute('d');$('gps-route-endpoints').replaceChildren();$('gps-replan').hidden=true;$('gps-fit-route').hidden=true;}
 function plan(){
  if(!destinationId||!rawPosition||!validateFix(rawPosition).ok||!graph.contains(fix.point)){setStatus(!wanted?'idle':fix&&!graph.contains(fix.point)?'outside':'requesting');return;}
  const next=findGpsRoute(graph,[fix.longitude,fix.latitude],destinationId);
  if(!next){clearTrip();setStatus('当前位置附近路网未连通，请靠近校内道路后重新规划');$('gps-replan').hidden=false;return;}
  route=next;geoScene?.setRoute(route);geoScene?.choose(destinationId);nav=new GpsNavigator(route);lastAnnouncement='';$('gps-route-path').setAttribute('d',pathData(route.points));$('gps-route-endpoints').replaceChildren(svgNode('circle',{cx:route.points[0][0],cy:-route.points[0][1],class:'gps-origin'}),svgNode('circle',{cx:route.points.at(-1)[0],cy:-route.points.at(-1)[1],class:'gps-destination-dot'}));
  $('gps-destination').textContent=byId.get(destinationId).name+' · 附近道路';$('gps-replan').hidden=false;$('gps-fit-route').hidden=false;$('gps-auto-label').textContent='自动提示已开启';$('gps-turn-title').textContent=route.points.length<2?'正在确认是否已到楼旁道路':route.steps[0]?.title||'已接近目的地';$('gps-turn-detail').textContent='正在确认位置；沿途路口会自动提示，无需点击下一步。';
  renderNavigation(nav.update(rawPosition));updateMarker();setFollowing(true);
 }
 function enable(){
  if(!data){setStatus('地图尚未就绪，请稍后重试');return;}if(wanted){stop();return;}
  wanted=true;rawPosition=null;fix=null;if(nav){nav.confirmations=0;nav.last=null;}setStatus('requesting');$('gps-enable').textContent='停止定位';$('gps-enable').setAttribute('aria-pressed','true');
  let provider;try{provider=navigator.geolocation;}catch{}
  session=new LocationSession({geolocation:provider,onPosition:updatePosition,onError:e=>{if(nav)nav.confirmations=0;marker.dataset.quality='stale';if(e.code===1||e.code===0){wanted=false;fix=null;rawPosition=null;marker.setAttribute('visibility','hidden');geoScene?.setPosition(null);clearInterval(ticker);ticker=null;$('gps-enable').textContent='⌖ 重新定位';$('gps-enable').setAttribute('aria-pressed','false');setStatus(e.code===1?'定位权限未开启':'此浏览器暂不支持定位','请在浏览器站点设置中允许定位，再点“重新定位”。也可用手机 Safari / Chrome 打开本网址。');}else setStatus(e.code===3?'定位暂时超时，正在等待下一次位置':e.code===2?'暂时获取不到位置，请到室外或检查系统定位':'此浏览器不支持定位，请在手机 Safari / Chrome 打开本网址');}});
  session.start();clearInterval(ticker);if(!wanted)return;ticker=setInterval(()=>{if(wanted&&!document.hidden&&fix&&Date.now()-fix.timestamp>10000){if(nav)nav.confirmations=0;marker.dataset.quality='stale';setStatus('stale');}},2000);
 }
 function stop(){
  wanted=false;session?.stop();clearInterval(ticker);ticker=null;fix=null;rawPosition=null;marker.setAttribute('visibility','hidden');geoScene?.setPosition(null);if(nav){nav.confirmations=0;nav.last=null;}
  $('gps-enable').textContent='⌖ 开启定位';$('gps-enable').setAttribute('aria-pressed','false');$('gps-auto-label').textContent='自动提示已停止';setStatus('定位已停止','点“开启定位”可继续；位置未保存，也未上传。');if('speechSynthesis' in window)speechSynthesis.cancel();
 }
 function renderDestinations(){
  const query=$('gps-search').value.trim().toLowerCase();$('gps-destinations').replaceChildren();
  const matched=places.filter(p=>data.destinations[p.id]&&(!onlyFavorites||isFavorite(p.id))&&[p.name,p.short,...p.tags].join(' ').toLowerCase().replace('教学','').includes(query.replace('教学',''))).sort((a,b)=>Number(isFavorite(b.id))-Number(isFavorite(a.id))||(b.priority||0)-(a.priority||0));
  for(const p of matched){const b=document.createElement('button');b.className='picker-result';b.setAttribute('aria-label','定位导航到'+p.name);const copy=document.createElement('span'),name=document.createElement('strong'),note=document.createElement('small');name.textContent=p.name;note.textContent='GPS 已匹配建筑 · 终点为附近道路';copy.append(name,note);b.append(copy);if(isFavorite(p.id)){const star=document.createElement('span');star.textContent='★';b.append(star);}b.onclick=()=>{dialog.close();chooseDestination(p.id);};$('gps-destinations').append(b);}
  if(!matched.length){const p=document.createElement('p');p.className='empty';p.textContent=onlyFavorites?'收藏中暂无匹配的 GPS 目的地。':'此地点的 GPS 坐标尚未核实，可在资料导览中查找。';$('gps-destinations').append(p);}
 }
 function chooseDestination(id){
  if(!data?.destinations[id])return false;destinationId=id;clearTrip();geoScene?.choose(id);
  $('gps-destination').textContent=byId.get(id).name+' · 附近道路';
  if(wanted)plan();else{$('gps-turn-title').textContent='开启定位后，从当前位置出发';$('gps-turn-detail').textContent='收到校内位置后自动规划到 '+byId.get(id).name+' 附近道路。';geoScene?.fit([toMeters(data.destinations[id].geo),...data.buildings.find(b=>b.id===data.destinations[id].osmWay).p.map(toMeters)]);}
  return true;
 }
 function setMode(next){
  viewMode=geoScene?next:'2d';panel.dataset.view=viewMode;geoScene?.setMode(viewMode);
  $('gps-view-3d').disabled=!geoScene;for(const mode of ['3d','2d'])$('gps-view-'+mode).setAttribute('aria-pressed',String(viewMode===mode));
  $('gps-view-caption').textContent=viewMode==='3d'?'3D · 真实坐标道路与楼栋':'2D 俯视 · 同一定位与路线';
  $('gps-rotate').disabled=viewMode!=='3d';$('gps-drag-mode').disabled=viewMode!=='3d';if(following&&fix)follow();
 }
 $('gps-view-3d').onclick=()=>setMode('3d');$('gps-view-2d').onclick=()=>setMode('2d');
 $('gps-rotate').onclick=()=>{setFollowing(false);geoScene?.rotate();};
 $('gps-drag-mode').onclick=()=>{rotating=!rotating;geoScene?.setRotating(rotating);$('gps-drag-mode').setAttribute('aria-pressed',String(rotating));$('gps-drag-mode').textContent=rotating?'↻':'✥';$('gps-drag-mode').setAttribute('aria-label',rotating?'切换拖动平移':'切换拖动旋转');};
 $('gps-close').onclick=()=>{closed=true;stop();geoScene?.deactivate();destinationId=null;clearTrip();panel.hidden=true;host.classList.remove('gps-mode');document.getElementById('gps-open')?.focus({preventScroll:true});};
 $('gps-enable').onclick=enable;$('gps-follow').onclick=()=>setFollowing(!following);$('gps-zoom-in').onclick=()=>zoom(.7);$('gps-zoom-out').onclick=()=>zoom(1/.7);$('gps-overview').onclick=()=>{if(!data)return;setFollowing(false);fit(data.boundary.map(toMeters));};$('gps-fit-route').onclick=()=>{if(route){setFollowing(false);fit(route.points);}};$('gps-replan').onclick=plan;
 $('gps-choose').onclick=()=>{if(!data)return;onlyFavorites=false;$('gps-favorites').setAttribute('aria-pressed','false');$('gps-search').value='';renderDestinations();dialog.showModal();};$('gps-picker-close').onclick=()=>dialog.close();$('gps-search').oninput=renderDestinations;$('gps-favorites').onclick=()=>{onlyFavorites=!onlyFavorites;$('gps-favorites').setAttribute('aria-pressed',String(onlyFavorites));renderDestinations();};
 $('gps-voice').disabled=!('speechSynthesis' in window);$('gps-voice').onclick=()=>{voice=!voice;$('gps-voice').textContent=voice?'语音开':'语音关';$('gps-voice').setAttribute('aria-pressed',String(voice));lastAnnouncement='';if(voice)speak('语音转弯提示已开启');else speechSynthesis.cancel();};
 document.addEventListener('visibilitychange',()=>{if(closed||!wanted)return;if(document.hidden){session?.stop();if(nav)nav.confirmations=0;setStatus('paused');if('speechSynthesis'in window)speechSynthesis.cancel();}else{setStatus('requesting');session?.start();}});
 window.addEventListener('pagehide',stop);
 const xy=e=>[e.clientX,e.clientY];
 map.addEventListener('pointerdown',e=>{if(!view)return;map.setPointerCapture(e.pointerId);pointers.set(e.pointerId,xy(e));setFollowing(false);drag={start:xy(e),view:{...view}};if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a[0]-b[0],a[1]-b[1]),view:{...view}};}});
 map.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId)||!view)return;pointers.set(e.pointerId,xy(e));if(pointers.size===2&&pinch){const [a,b]=[...pointers.values()],d=Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),w=Math.max(80,Math.min(2600,pinch.view.w*pinch.distance/d)),h=w*pinch.view.h/pinch.view.w;setView({x:pinch.view.x+(pinch.view.w-w)/2,y:pinch.view.y+(pinch.view.h-h)/2,w,h});}else if(drag){const box=panel.getBoundingClientRect();setView({...drag.view,x:drag.view.x-(e.clientX-drag.start[0])*drag.view.w/box.width,y:drag.view.y-(e.clientY-drag.start[1])*drag.view.h/box.height});}});
 const release=e=>{pointers.delete(e.pointerId);pinch=null;drag=null;};map.addEventListener('pointerup',release);map.addEventListener('pointercancel',release);map.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?.8:1.25);},{passive:false});
 new ResizeObserver(()=>{if(!closed&&data){if(following&&fix)follow();else if(view){const box=panel.getBoundingClientRect();setView({...view,h:view.w*box.height/Math.max(1,box.width)});}}}).observe(panel);
 return {async open({focus=true,destinationId:initialDestination}={}){if(closed){closed=false;panel.hidden=false;host.classList.add('gps-mode');if(focus)$('gps-close').focus({preventScroll:true});setStatus('正在加载真实坐标3D校园…');try{await load();geoScene?.activate();if(!wanted)setStatus('idle');}catch{setStatus('地图加载失败，请返回后重试');}}if(initialDestination)chooseDestination(initialDestination);},chooseDestination,hasDestination:id=>!!data?.destinations[id],get isOpen(){return !closed;}};
}
