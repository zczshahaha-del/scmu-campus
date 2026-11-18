import * as THREE from './assets/three.module.js';
import { OrbitControls } from './assets/OrbitControls.js';
import { places, categories, tour, matchesQuery } from './data.js';
import { roads, gates, buildingParts, nearRoad, segmentProjection } from './map-data.js';
import { findReferenceRoute, canRoutePlace } from './routing.js';
import { createFavorites, FAVORITES_KEY } from './favorites.js';
import { hasObservedEntrance } from './entrances.js';
import { initGpsUI } from './gps-ui.js?v=20261118-walk';

const $ = id => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const point = (x,z,y=0) => new THREE.Vector3((x-1024)*.4,y,(z-700)*.4);
const byId = new Map(places.map(p=>[p.id,p]));
let activeCategory='all', searchQuery='', selectedId=null, sceneReady=false, favoritesOnly=false;
const favorites=createFavorites(places.map(p=>p.id),{getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)});
let pickerStart='gate',pickerEnd=null,pickerRole='start',pickerFavorites=false,routeStepIndex=0;
let tourIndex=-1, tourTimer=null, tourPaused=false, toastTimer=null;
let renderer, scene, camera, controls, animation=null, selectionRing, selectionBeacon;
let lastFrame=0, frameCount=0, isTop=false, pointerStart=null, lastViewSize={w:0,h:0};
let mapMode='3d', routeGroup, routeData=null, routeStart='gate', originalMap, worldGroup;
const roadLabelNodes=new Map();
const groups=new Map(), pickables=[], labelNodes=new Map(), occupied=[], waterWaves=[];
const up=new THREE.Vector3(0,1,0), raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2();
const sceneEl=$('scene'), stage=$('map-stage');
const gpsUI=initGpsUI({host:stage,places,isFavorite:id=>favorites.has(id),toggleFavorite,onGuide:openGuideScene});
$('gps-open').onclick=()=>{setMobileMenu(false);if(tourIndex>=0)stopTour();if(controls){controls.autoRotate=false;syncRotateButton();}gpsUI.open({destinationId:selectedId});};

const icons={
  gate:'<path d="M3 21V7h18v14M2 7l10-4 10 4M7 21V11h10v10M4 11h3m10 0h3"/>',
  study:'<path d="M4 20V6l8-3 8 3v14H4ZM9 20v-5h6v5M8 8h1m6 0h1M8 11h1m6 0h1"/>',
  life:'<path d="M4 21V3h16v18H4ZM8 7h1m6 0h1M8 11h1m6 0h1M8 15h1m6 0h1M10 21v-3h4v3"/>',
  food:'<path d="M6 3v7m-3-7v5a3 3 0 0 0 6 0V3M6 11v10M18 3c-3 0-4 8-2 9h3M19 3v18"/>',
  sport:'<circle cx="12" cy="12" r="9"/><path d="m12 7 5 4-2 6H9l-2-6 5-4ZM12 3v4M3 10l4 1m2 6-2 3m8-3 2 3m0-9 4-1"/>',
  culture:'<path d="m3 9 9-6 9 6H3ZM5 11v7m5-7v7m4-7v7m5-7v7M3 21h18M3 18h18"/>',
  service:'<path d="M4 21V4h16v17H4ZM9 8h6m-3-3v6M9 21v-6h6v6"/>'
};
const icon=cat=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[cat]+'</svg>';

function filteredPlaces(){return places.filter(p=>(!favoritesOnly||favorites.has(p.id))&&(activeCategory==='all'||p.cat===activeCategory)&&matchesQuery(p,searchQuery));}
function renderFilters(){
  $('filters').replaceChildren();
  for(const [id,cat] of Object.entries(categories)){
    const b=document.createElement('button');b.type='button';b.className='filter'+(id===activeCategory?' active':'');b.textContent=cat.name;b.setAttribute('aria-pressed',String(id===activeCategory));
    b.onclick=()=>{activeCategory=id;favoritesOnly=false;renderFilters();renderList();};$('filters').append(b);
  }
}
function renderList(){
  const items=filteredPlaces().sort((a,b)=>(b.priority||0)-(a.priority||0));
  $('result-count').textContent=items.length+' 个地点';
  $('result-title').textContent=favoritesOnly?'常用地点':searchQuery?'搜索结果':activeCategory==='all'?'探索校园':categories[activeCategory].name;
  updateFavoriteButtons();
  $('place-list').replaceChildren();
  if(!items.length){const n=document.createElement('p');n.className='empty';n.textContent=favoritesOnly?'还没有收藏。点地点旁的星号，把宿舍、教室和食堂放在这里。':'暂时没有找到这个地点。试试楼号、“食堂”或“图书馆”。';$('place-list').append(n);}
  for(const p of items){
    const b=document.createElement('button');b.type='button';b.className='place-item'+(selectedId===p.id?' selected':'');b.dataset.place=p.id;b.setAttribute('aria-label',p.name+'，'+p.zone);b.setAttribute('aria-pressed',String(selectedId===p.id));b.style.setProperty('--cat',categories[p.cat].color);
    b.innerHTML='<span class="place-icon">'+icon(p.cat)+'</span><span class="place-copy"><strong>'+p.name+'</strong><small>'+p.zone+'</small>'+(p.entry.sources?'<span class="entry-badge">'+(hasObservedEntrance(p)?'门厅实景 · 可看入口路线':'北侧入口 · 方向线索')+'</span>':'')+'</span><span class="arrow" aria-hidden="true">↗</span>';
    b.onclick=()=>selectPlace(p.id);
    const row=document.createElement('div');row.className='place-row';
    const star=document.createElement('button');star.className='place-star';star.type='button';star.dataset.favorite=p.id;star.textContent=favorites.has(p.id)?'★':'☆';star.setAttribute('aria-label',(favorites.has(p.id)?'取消收藏':'收藏')+p.name);star.setAttribute('aria-pressed',String(favorites.has(p.id)));star.onclick=()=>toggleFavorite(p.id);
    row.append(b,star);$('place-list').append(row);
  }
  if(sceneReady){const matches=new Set(items.map(p=>p.id));for(const [id,g]of groups){g.userData.matches=matches.has(id);g.traverse(o=>{if(o.isMesh&&o.userData.roof){o.material.opacity=1;o.material.transparent=false;}});}updateLabels();}
}
function showToast(text){clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3200);}
function nearbyRoad(p){
 if(p.entry?.roadId){const r=roads.find(r=>r.id===p.entry.roadId);if(r)return r.name;}
 let best=null;for(const r of roads.filter(r=>!r.external&&!r.unnamed))for(let i=1;i<r.p.length;i++){const d=segmentProjection([p.x,p.z],r.p[i-1],r.p[i]).distance;if(!best||d<best.d)best={name:r.name,d};}return best?.name||'校内通道';
}
function entryEvidenceHtml(p){
 const e=p.entry;if(!e.sources)return '';
 return `<details class="entry-evidence"><summary>看入口依据${e.photo?'与实景':''}</summary>${e.photo?`<a href="${e.photoUrl}" target="_blank" rel="noopener noreferrer"><img src="${e.photo}" alt="${e.photoAlt}" loading="lazy"><small>校方全景资料图 · 点击查看原图</small></a>`:''}<p>${e.evidence}</p>${e.sources.map(s=>`<a class="evidence-source" href="${s.url}" target="_blank" rel="noopener noreferrer">${s.title} ↗</a><small>${s.date} · ${s.scene}</small>`).join('')}<small>资料核对：${e.checked}。${e.availability}</small></details>`;
}
function focusEntrance(p){
 const approach=hasObservedEntrance(p)?p.entry.approach:null;
 const pos=approach?[(Math.min(...approach.map(v=>v[0]))+Math.max(...approach.map(v=>v[0])))/2,(Math.min(...approach.map(v=>v[1]))+Math.max(...approach.map(v=>v[1])))/2]:p.entry.nearby;
 if(!pos)return;setMapMode('plan',false);$('detail').classList.remove('expanded');
 if($('expand-detail')){$('expand-detail').textContent=routeData?'全部步骤':'展开';$('expand-detail').setAttribute('aria-expanded','false');}
 focusPlace({...p,x:pos[0],z:pos[1],h:0},8);
}
function updateFavoriteButtons(){
 const button=$('favorites-toggle');button.textContent='★ 常用地点 '+favorites.list().length;button.setAttribute('aria-pressed',String(favoritesOnly));
 const selected=byId.get(selectedId),detailButton=$('favorite-place');
 if(selected&&detailButton){detailButton.textContent=favorites.has(selected.id)?'★':'☆';detailButton.setAttribute('aria-pressed',String(favorites.has(selected.id)));detailButton.setAttribute('aria-label',(favorites.has(selected.id)?'取消收藏':'收藏')+selected.name);}
 $('favorites-note').textContent=favorites.persistent?'收藏仅保存在此浏览器':'当前收藏仅在本次会话可用';
}
function toggleFavorite(id){
 const restoreFocus=document.activeElement?.dataset.favorite===id;
 const {added,persistent}=favorites.toggle(id);renderList();gpsUI.refreshFavorite();
 if(restoreFocus)document.querySelector(`[data-favorite="${id}"]`)?.focus({preventScroll:true});
 if($('route-dialog').open)renderPicker();
 showToast(persistent?(added?'已收藏：':'已取消收藏：')+byId.get(id).name:'收藏已更新，但浏览器未允许保存；刷新后可能丢失。');
}
function openPlanner({start=routeStart,end=selectedId,role}={}){
 if(gpsUI.isOpen)$('gps-close').click();
 pickerStart=canRoutePlace(byId.get(start))?start:null;pickerEnd=canRoutePlace(byId.get(end))?end:null;
 pickerRole=role||(!pickerStart?'start':'end');pickerFavorites=false;$('picker-search').value='';
 renderPicker();if(!$('route-dialog').open)$('route-dialog').showModal();
}
function renderPicker(){
 for(const role of ['start','end']){const b=$('picker-'+role),p=byId.get(role==='start'?pickerStart:pickerEnd);b.querySelector('strong').textContent=p?p.name:'选择'+(role==='start'?'起点':'终点');b.setAttribute('aria-pressed',String(pickerRole===role));}
 $('picker-prompt').textContent='选择'+(pickerRole==='start'?'起点':'终点')+' · 可搜索楼号或宿舍';
 $('picker-all').setAttribute('aria-pressed',String(!pickerFavorites));$('picker-favorites').setAttribute('aria-pressed',String(pickerFavorites));$('picker-favorites').textContent='★ 收藏 '+favorites.list().filter(id=>canRoutePlace(byId.get(id))).length;
 const same=!!pickerStart&&pickerStart===pickerEnd;$('picker-error').hidden=!same;$('picker-error').textContent='起点和终点相同，请选择另一个地点。';
 $('picker-submit').disabled=!sceneReady||!pickerStart||!pickerEnd||same;$('picker-swap').disabled=!pickerStart||!pickerEnd;
 const query=$('picker-search').value.trim().toLowerCase(),items=places.filter(p=>canRoutePlace(p)&&(!pickerFavorites||favorites.has(p.id))&&matchesQuery(p,query)).sort((a,b)=>Number(favorites.has(b.id))-Number(favorites.has(a.id))||(b.priority||0)-(a.priority||0));
 $('picker-results').replaceChildren();
 if(!items.length){const empty=document.createElement('p');empty.className='empty';empty.textContent=pickerFavorites?'暂无匹配的收藏，可切换到全部地点。':'没有找到地点，试试“南5栋”或“10号楼”。';$('picker-results').append(empty);}
 for(const p of items){const b=document.createElement('button');b.type='button';b.className='picker-result';b.setAttribute('aria-label','选择'+p.name+'为'+(pickerRole==='start'?'起点':'终点'));b.setAttribute('aria-pressed',String(p.id===(pickerRole==='start'?pickerStart:pickerEnd)));b.innerHTML=`<span><strong>${p.name}</strong><small>${p.zone}${hasObservedEntrance(p)?' · 门厅接近示意':p.cat==='gate'?' · 校门':' · 附近道路'}</small></span><span aria-hidden="true">${favorites.has(p.id)?'★':'＋'}</span>`;
  b.onclick=()=>{const wasStart=pickerRole==='start';if(wasStart){pickerStart=p.id;pickerRole='end';$('picker-search').value='';}else pickerEnd=p.id;renderPicker();(wasStart||$('picker-submit').disabled?$('picker-end'):$('picker-submit')).focus({preventScroll:true});};$('picker-results').append(b);}
 $('picker-results').scrollTop=0;
}
function renderDetail(p){
 const d=$('detail');d.classList.remove('routing','expanded');d.style.setProperty('--cat',categories[p.cat].color);d.hidden=false;
 const isGate=p.cat==='gate',routable=canRoutePlace(p),observed=hasObservedEntrance(p),hasEvidence=!!p.entry.sources;
 d.innerHTML=`<div class="detail-top"><span class="detail-kind">${categories[p.cat].name}</span><button id="favorite-place" class="place-star"></button><button class="detail-expand" id="expand-detail" aria-expanded="false">展开</button><button class="detail-close" id="close-detail" aria-label="关闭地点详情">×</button></div><h2>${p.name}</h2><div class="detail-zone">${p.zone} · ${nearbyRoad(p)}附近</div>${routable?`<div class="route-form"><button class="route-origin-button" id="change-origin">起点：${byId.get(routeStart).name}<span>更换 ›</span></button><div><button id="set-start">从这里出发</button><button id="show-route">到这里去</button></div></div>`:'<p class="detail-description">请选择具体楼栋作为起点或终点，可搜索“南5栋”“北3栋”。</p>'}<div id="route-result" hidden></div>${p.photo?`<details class="reference-block" ${isMobile()?'':'open'}><summary>实景外观参考</summary><a class="reference-photo" href="https://wfw.scuec.edu.cn/xyvr/" target="_blank" rel="noopener noreferrer"><img src="${p.photo}" alt="学校官方全景中的${p.name}外观参考"><span>校方实景资料图 ↗</span></a></details>`:''}<div class="entry-note ${isGate?'confirmed':''}"><span>${isGate?'↳':'◉'}</span><div><strong>${p.entry.text}</strong><small>${isGate?'可选作认路起点或终点；开放情况看现场通知。':'路线只到楼旁道路，请到现场核对门牌和入口。'}</small></div></div><div class="detail-actions"><button id="focus-close">放大看周边</button><button id="compare-place">原图核对</button></div><details class="more-info"><summary>地点介绍与使用提示</summary><p>${p.brief}</p><p>${p.tip}</p></details>`;
 if(hasEvidence){
  d.querySelector('.reference-block')?.remove();
  const note=d.querySelector('.entry-note');note.classList.toggle('confirmed',observed);
  note.querySelector('small').textContent=observed?'路线可接图示门厅；落点与门前通道为示意，开放情况看现场。':'入口朝向有校方文字依据；路线接北侧附近，精确门位待核实。';
  note.insertAdjacentHTML('afterend',`<p class="entrance-direction">${p.entry.instruction}</p>${entryEvidenceHtml(p)}`);
  $('focus-close').textContent=observed?'看入口近景':'看北侧附近';
 }
 updateFavoriteButtons();$('favorite-place').onclick=()=>toggleFavorite(p.id);
 $('close-detail').onclick=clearSelection;$('expand-detail').onclick=()=>{const expanded=d.classList.toggle('expanded');$('expand-detail').textContent=expanded?'收起':routeData?'全部步骤':'展开';$('expand-detail').setAttribute('aria-expanded',String(expanded));};
 $('focus-close').disabled=!sceneReady;$('compare-place').disabled=!sceneReady;if($('show-route'))$('show-route').disabled=!sceneReady;
 $('focus-close').onclick=()=>hasEvidence?focusEntrance(p):focusPlace(p,Math.max(camera.zoom,6));
 $('compare-place').onclick=()=>{setMapMode('original');focusPlace(p,Math.max(camera.zoom,4));};
 if(routable){$('change-origin').onclick=()=>openPlanner({end:p.id,role:'start'});$('show-route').onclick=()=>showRoute(p);$('set-start').onclick=()=>openPlanner({start:p.id,end:null,role:'end'});}
 stage.classList.add('has-detail');
}
function focusPlace(p,zoom){
 const target=point(p.x,p.z,mapMode==='3d'?Math.min(p.h*.25,12):0);
 if(!isMobile()){const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);target.addScaledVector(right,110*(camera.right-camera.left)/sceneEl.clientWidth/zoom);}
 else {const forward=camera.position.clone().sub(controls.target).setY(0).normalize();target.addScaledVector(forward,35/zoom);}
 flyTo(target,zoom,isTop?topOffset():null);
}
function clearRoute(){
 stage.classList.remove('has-route');$('detail').classList.remove('routing');routeData=null;
 if(sceneReady&&selectedId){selectionRing.visible=true;selectionBeacon.visible=mapMode==='3d'&&!['region','garden'].includes(byId.get(selectedId)?.kind);}if(routeGroup){scene.remove(routeGroup);routeGroup.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)o.material.dispose();});routeGroup=null;}
 $('route-start-pin').hidden=true;$('route-end-pin').hidden=true;$('route-step-pin').hidden=true;const r=$('route-result');if(r)r.hidden=true;$('route-banner').hidden=true;updateMiniMap();
}
function showRoute(p){
 if(routeStart===p.id){showToast('起点和终点相同，请选择另一个地点。');openPlanner({end:p.id,role:'start'});return;}
 clearRoute();const start=byId.get(routeStart);routeData=findReferenceRoute(start,p);
 if(!routeData){showToast('这段道路尚未连通，请用原图核对。');return;}
 routeStepIndex=0;selectionRing.visible=false;selectionBeacon.visible=false;routeGroup=new THREE.Group();scene.add(routeGroup);
 const pts=routeData.points.map(([x,z])=>point(x,z,1.3));
 const addRouteLine=line=>{if(line.length<2)return;const curve=new THREE.CatmullRomCurve3(line,false,'catmullrom',0);const tube=new THREE.Mesh(new THREE.TubeGeometry(curve,Math.max(16,line.length*8),1.05,5,false),new THREE.MeshBasicMaterial({color:'#e95d36',depthTest:false}));tube.renderOrder=20;routeGroup.add(tube);};
 addRouteLine(pts.slice(routeData.roadStartIndex,routeData.roadEndIndex+1));
 // Verified schematic approaches are dashed at either end, including when reversed.
 for(let i=0;i<routeData.legs.length;i++)if(routeData.legs[i].kind==='approach'){const a=pts[i],b=pts[i+1],length=a.distanceTo(b);for(let t=0;t<length;t+=3.7)addRouteLine([a.clone().lerp(b,t/length),a.clone().lerp(b,Math.min(t+2.4,length)/length)]);}
 for(const [index,pos]of [[0,pts[0]],[1,pts.at(-1)]]){const pin=new THREE.Mesh(new THREE.CylinderGeometry(index?2.2:2.6,index?2.2:2.6,.8,24),new THREE.MeshBasicMaterial({color:index?'#e95d36':'#176d54',depthTest:false}));pin.position.copy(pos);pin.renderOrder=21;routeGroup.add(pin);}
 const observed=routeData.endpointKind==='entrance',side=routeData.endpointKind==='side';
 stage.classList.add('has-route');$('detail').classList.add('routing');$('expand-detail').textContent='全部步骤';
 const result=$('route-result');result.hidden=false;result.innerHTML=`<div class="route-title"><span>${start.name} → ${p.short||p.name}</span><button id="clear-route" aria-label="清除认路路线">×</button></div><div class="step-card" id="step-card" aria-live="polite"><span id="step-symbol" aria-hidden="true"></span><div><small id="step-count"></small><strong id="step-title"></strong><p id="step-hint"></p></div></div><div class="step-controls"><button id="step-prev">← 上一步</button><button id="step-focus">看这一步</button><button id="step-next">下一步 →</button></div><div class="route-actions"><button id="change-route">改起终点</button><button id="route-overview">看整条路线</button>${observed||side?`<button id="route-entrance">${observed?'看入口':'看北侧'}</button>`:''}</div><ol class="turn-list">${routeData.instructions.map((step,i)=>`<li><button data-step="${i}"><span class="step-number">${i+1}</span><span><strong>${step.title}</strong><small>${step.detail}</small></span></button></li>`).join('')}</ol><p class="route-boundary">按前进方向提示左右转，手动切换步骤；不追踪实时位置。实线沿公开图道路，虚线为门前接近示意。未核实入口的楼栋接附近道路，请现场核对通行与门禁。</p>${entryEvidenceHtml(p)}${start.id!==p.id&&start.entry.sources?`<details class="origin-evidence"><summary>起点入口依据</summary>${entryEvidenceHtml(start)}</details>`:''}`;
 $('clear-route').onclick=()=>{clearRoute();renderDetail(p);};$('route-overview').onclick=fitRoute;$('change-route').onclick=()=>openPlanner({end:p.id});
 if($('route-entrance'))$('route-entrance').onclick=()=>focusEntrance(p);
 $('step-prev').onclick=()=>setRouteStep(routeStepIndex-1);$('step-next').onclick=()=>setRouteStep(routeStepIndex+1);$('step-focus').onclick=focusRouteStep;
 result.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>setRouteStep(Number(b.dataset.step)));
 $('route-start-pin').hidden=false;$('route-start-pin').textContent='起点：'+routeData.originLabel;
 $('route-end-pin').hidden=false;$('route-end-pin').textContent=routeData.endpointLabel+(observed?' · 示意':side?' · 待找步梯':'');
 $('route-banner').hidden=false;$('route-banner').textContent='实线：校内道路 · 虚线：门前接近示意 · 步骤需手动切换';
 setRouteStep(0,false);$('detail').scrollTop=0;fitRoute();updateMiniMap();
}
function setRouteStep(index,focus=true){
 if(!routeData)return;routeStepIndex=Math.max(0,Math.min(routeData.instructions.length-1,index));const step=routeData.instructions[routeStepIndex];
 $('step-symbol').textContent=step.symbol;$('step-count').textContent=`第 ${routeStepIndex+1} / ${routeData.instructions.length} 步 · 手动查看`;$('step-title').textContent=step.title;$('step-hint').textContent=step.detail;
 $('step-card').classList.toggle('is-arrival',step.kind==='arrive');$('step-prev').disabled=routeStepIndex===0;$('step-next').disabled=routeStepIndex===routeData.instructions.length-1;
 $('route-result').querySelectorAll('[data-step]').forEach(b=>{if(Number(b.dataset.step)===routeStepIndex)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});
 $('route-step-pin').hidden=['start','arrive'].includes(step.kind);$('route-step-pin').textContent=String(routeStepIndex+1);$('route-step-pin').setAttribute('aria-label',`第 ${routeStepIndex+1} 步：${step.title}`);
 if(focus)focusRouteStep();else updateLabels();
}
function focusRouteStep(){
 if(!routeData)return;const step=routeData.instructions[routeStepIndex],[x,z]=routeData.points[step.pointIndex];
 $('detail').classList.remove('expanded');$('expand-detail').textContent='全部步骤';$('expand-detail').setAttribute('aria-expanded','false');setMapMode('plan',false);$('detail').scrollTop=0;
 focusPlace({x,z,h:0},6);updateLabels();
}
function fitRoute(){
 if(!routeData)return;
 $('detail').classList.remove('expanded');if($('expand-detail')){$('expand-detail').textContent=routeData?'全部步骤':'展开';$('expand-detail').setAttribute('aria-expanded','false');}
 setMapMode('plan',false);
 const xs=routeData.points.map(p=>p[0]),zs=routeData.points.map(p=>p[1]);const center=point((Math.min(...xs)+Math.max(...xs))/2,(Math.min(...zs)+Math.max(...zs))/2);
 const planCamera=camera.clone();planCamera.position.copy(center.clone().add(topOffset()));planCamera.lookAt(center);planCamera.updateMatrixWorld();
 const right=new THREE.Vector3().setFromMatrixColumn(planCamera.matrixWorld,0).setY(0).normalize(),screenUp=new THREE.Vector3().setFromMatrixColumn(planCamera.matrixWorld,1).setY(0).normalize();
 const ps=routeData.points.map(p=>point(...p)),rs=ps.map(p=>p.dot(right)),us=ps.map(p=>p.dot(screenUp));
 const w=sceneEl.clientWidth,h=sceneEl.clientHeight,mobile=isMobile(),detailHeight=$('detail').getBoundingClientRect().height;
 const rect=mobile?{left:30,right:w-66,top:114,bottom:Math.max(314,h-detailHeight-122)}:{left:40,right:w-401,top:108,bottom:h-105};
 const zw=(camera.right-camera.left)*(rect.right-rect.left)/w/(Math.max(...rs)-Math.min(...rs)+32),zh=(camera.top-camera.bottom)*(rect.bottom-rect.top)/h/(Math.max(...us)-Math.min(...us)+32);
 const zoom=THREE.MathUtils.clamp(Math.min(zw,zh),.7,8),k=w/(camera.right-camera.left)*zoom;
 center.addScaledVector(right,-((rect.left+rect.right)/2-w/2)/k);center.addScaledVector(screenUp,((rect.top+rect.bottom)/2-h/2)/k);
 flyTo(center,zoom,topOffset());
}
function selectPlace(id,{fromTour=false,move=true}={}){
  const p=byId.get(id);if(!p)return;
  if(gpsUI.isOpen&&!fromTour&&gpsUI.hasDestination(id)){gpsUI.chooseDestination(id);setMobileMenu(false);return;}
  if(gpsUI.isOpen){$('gps-close').click();if(!fromTour)showToast('此地点暂无可靠坐标，已打开资料导览。');}
  if(!fromTour&&tourIndex>=0)stopTour(false);
  clearRoute();selectedId=id;renderDetail(p);setMobileMenu(false);
  document.querySelectorAll('.place-item').forEach(el=>{const on=el.dataset.place===id;el.classList.toggle('selected',on);el.setAttribute('aria-pressed',String(on));});
  if(sceneReady){
    controls.autoRotate=false;syncRotateButton();
    const target=point(p.x,p.z,Math.min(p.h*.35,15));
    const big=['region','garden'].includes(p.kind);
    if(move)focusPlace(p,big?2:p.cat==='gate'?4:p.kind==='library'?3.4:4.5);
    const r=Math.max(p.w,p.d)*.4*.58;
    selectionRing.position.copy(point(p.x,p.z,.85));selectionRing.scale.set(r,r,r);selectionRing.visible=true;
    selectionBeacon.position.copy(point(p.x,p.z,p.h+8));selectionBeacon.visible=mapMode==='3d'&&!['garden','region'].includes(p.kind);
    updateLabels();
  }
}
function clearSelection(){clearRoute();stage.classList.remove('has-detail');selectedId=null;$('detail').hidden=true;if(sceneReady){selectionRing.visible=false;selectionBeacon.visible=false;}document.querySelectorAll('.place-item').forEach(el=>{el.classList.remove('selected');el.setAttribute('aria-pressed','false');});updateLabels();}
function setMobileMenu(open){$('sidebar').classList.toggle('open',open);$('mobile-menu').setAttribute('aria-expanded',String(open));$('mobile-menu').textContent=open?'关闭 ×':'☷ 查找地点';}
function openSources(){if(!$('sources-dialog').open)$('sources-dialog').showModal();}
$('search').addEventListener('input',e=>{searchQuery=e.target.value.trim().toLowerCase();renderList();});
$('sources-button').onclick=openSources;$('close-sources').onclick=()=>$('sources-dialog').close();
$('sources-dialog').addEventListener('click',e=>{if(e.target===$('sources-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
$('mobile-menu').onclick=()=>setMobileMenu(!$('sidebar').classList.contains('open'));
$('error-map').onclick=openSources;$('retry-button').onclick=()=>location.reload();
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(document.querySelector('dialog[open]'))return;if(gpsUI.isOpen){$('gps-close').click();return;}if(document.body.classList.contains('map-fullscreen')){document.body.classList.remove('map-fullscreen');$('fullscreen').setAttribute('aria-pressed','false');$('fullscreen').textContent='全屏看图';resize();}setMobileMenu(false);if(tourIndex>=0)stopTour();else clearSelection();}});
$('favorites-toggle').onclick=()=>{favoritesOnly=!favoritesOnly;activeCategory='all';searchQuery='';$('search').value='';renderFilters();renderList();};
$('open-planner').onclick=()=>openPlanner();$('mobile-planner').onclick=()=>openPlanner();$('close-planner').onclick=()=>$('route-dialog').close();
for(const role of ['start','end'])$('picker-'+role).onclick=()=>{pickerRole=role;$('picker-search').value='';renderPicker();};
$('picker-search').oninput=renderPicker;$('picker-all').onclick=()=>{pickerFavorites=false;renderPicker();};$('picker-favorites').onclick=()=>{pickerFavorites=true;renderPicker();};
$('picker-swap').onclick=()=>{[pickerStart,pickerEnd]=[pickerEnd,pickerStart];renderPicker();};
$('picker-submit').onclick=()=>{if(!pickerStart||!pickerEnd||pickerStart===pickerEnd||!sceneReady)return;routeStart=pickerStart;const destination=byId.get(pickerEnd);$('route-dialog').close();selectPlace(destination.id,{move:false});showRoute(destination);};
window.addEventListener('storage',e=>{if(e.key===FAVORITES_KEY||e.key===null){favorites.reload();renderList();gpsUI.refreshFavorite();if($('route-dialog').open)renderPicker();}});
renderFilters();renderList();

function scheduleTour(){clearTimeout(tourTimer);if(tourIndex>=0&&!tourPaused&&!document.hidden)tourTimer=setTimeout(()=>{if(tourIndex<tour.length-1)goTour(tourIndex+1);else{stopTour();showToast('导览结束，开始自由探索吧。');}},8500);}
function goTour(index){
  tourIndex=Math.max(0,Math.min(tour.length-1,index));const [id,title,copy]=tour[tourIndex];
  $('tour-panel').hidden=false;stage.classList.add('touring');$('tour-counter').textContent='新生导览 / '+String(tourIndex+1).padStart(2,'0')+' — 06';$('tour-title').textContent=title;$('tour-copy').textContent=copy;
  $('tour-prev').disabled=tourIndex===0;$('tour-next').textContent=tourIndex===tour.length-1?'完成导览 ✓':'下一站 →';$('tour-pause').textContent=tourPaused?'继续':'暂停';$('tour-pause').setAttribute('aria-pressed',String(tourPaused));
  $('tour-progress').replaceChildren();tour.forEach((_,i)=>{const b=document.createElement('button');b.className=i===tourIndex?'current':i<tourIndex?'visited':'';b.setAttribute('aria-label','跳到第 '+(i+1)+' 站');b.onclick=()=>goTour(i);$('tour-progress').append(b);});
  selectPlace(id,{fromTour:true});scheduleTour();
}
function stopTour(reset=false){clearTimeout(tourTimer);tourIndex=-1;$('tour-panel').hidden=true;stage.classList.remove('touring');if(reset)resetView();}
$('start-tour').onclick=()=>{if(gpsUI.isOpen)$('gps-close').click();if(!sceneReady){showToast('三维画面尚未就绪，可先查看地点目录。');return;}activeCategory='all';searchQuery='';favoritesOnly=false;$('search').value='';renderFilters();renderList();tourPaused=reducedMotion;goTour(0);};
$('tour-prev').onclick=()=>goTour(tourIndex-1);$('tour-next').onclick=()=>{if(tourIndex===tour.length-1){stopTour(true);showToast('导览结束，开始自由探索吧。');}else goTour(tourIndex+1);};
$('tour-pause').onclick=()=>{tourPaused=!tourPaused;$('tour-pause').textContent=tourPaused?'继续':'暂停';$('tour-pause').setAttribute('aria-pressed',String(tourPaused));scheduleTour();};
$('tour-close').onclick=()=>stopTour();
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(tourTimer);else scheduleTour();});

const cache=new Map();
function material(color,opts={}){const key=color+JSON.stringify(opts);if(!cache.has(key))cache.set(key,new THREE.MeshStandardMaterial({color,roughness:.85,...opts}));return cache.get(key);}
function box(parent,w,h,d,x=0,y=0,z=0,mat){const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y+h/2,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;}
function shapeMesh(coords,y,depth,mat){const s=new THREE.Shape();coords.forEach(([x,z],i)=>{const p=point(x,z);i?s.lineTo(p.x,-p.z):s.moveTo(p.x,-p.z);});s.closePath();const g=depth?new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:false}):new THREE.ShapeGeometry(s);g.rotateX(-Math.PI/2);const m=new THREE.Mesh(g,mat);m.position.y=y;m.receiveShadow=true;if(depth)m.castShadow=true;scene.add(m);return m;}
function pathLine(coords,width,color,y=.35){const mat=new THREE.MeshBasicMaterial({color,toneMapped:false});for(let i=1;i<coords.length;i++){const a=point(...coords[i-1],y),b=point(...coords[i],y),v=b.clone().sub(a);const m=box(scene,width,.12,v.length(),(a.x+b.x)/2,y,(a.z+b.z)/2,mat);m.rotation.y=Math.atan2(v.x,v.z);m.castShadow=false;const c=new THREE.Mesh(new THREE.CylinderGeometry(width/2,width/2,.13,10),mat);c.position.copy(a);scene.add(c);}}
function paintText(text,x,z,w,d,{color='#5d867c',font='500 46px sans-serif',sub=''}={}){
 const c=document.createElement('canvas');c.width=768;c.height=192;const cx=c.getContext('2d');cx.clearRect(0,0,c.width,c.height);cx.fillStyle=color;cx.font=font;cx.textAlign='center';cx.textBaseline='middle';cx.fillText(text,384,sub?70:96);if(sub){cx.font='18px sans-serif';cx.fillText(sub,384,132);}const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));m.rotation.x=-Math.PI/2;m.position.copy(point(x,z,.65));scene.add(m);return m;
}
function inside(x,y,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))c=!c;}return c;}
const landBoundary=[[170,298],[1228,298],[1228,528],[1507,588],[1514,850],[1665,850],[1665,783],[1874,783],[1880,1068],[240,1068],[200,1054],[175,1026]];
const lakeBoundary=[[198,298],[1228,298],[1228,467],[1218,532],[1191,589],[1151,657],[1122,667],[773,668],[747,678],[726,697],[648,650],[640,596],[605,550],[577,492],[555,451],[515,414],[477,393],[425,387],[383,392],[336,407],[288,421],[245,427],[215,419],[198,397]];
const inlet=[[647,651],[724,697],[702,742],[681,794],[668,835],[607,834],[628,768],[638,708]];
function buildTerrain(){
 shapeMesh(landBoundary,-7,7,material('#c7d8b3'));
 shapeMesh(lakeBoundary,.12,.24,material('#86c5c3',{roughness:.28,metalness:.08}));
 shapeMesh(inlet,.12,.24,material('#86c5c3',{roughness:.28,metalness:.08}));
 shapeMesh([[1200,661],[1235,686],[1305,695],[1360,700],[1372,717],[1360,728],[1298,726],[1240,705],[1195,684]],.17,.15,material('#93ceca'));
 // Wide, contrasting roads with a pale shoulder; widths are illustrative.
 for(const r of roads){pathLine(r.p,(r.w+5)*.4,'#d8dcce',.29);pathLine(r.p,r.w*.4,r.external?'#63777c':'#879494',.44);}
 const plaza=material('#ebe4d2');box(scene,45,.2,31,point(1010,783).x,.3,point(1010,783).z,plaza).castShadow=false;
 paintText('南  湖',862,502,110,29,{color:'#4d9e9c',font:'300 55px serif',sub:'N A N H U   L A K E'});
 paintText('民 族 大 道',1250,1061,80,10,{color:'#899786',font:'500 35px sans-serif'});
 paintText('南区生活区',352,473,77,14,{color:'#96a283',font:'400 35px sans-serif'});
 paintText('北区生活区',1763,779,73,14,{color:'#96a283',font:'400 35px sans-serif'});
 paintText('南 湖 园',866,923,82,17,{color:'#8ca27d',font:'400 40px serif'});
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(2400,2400),new THREE.ShadowMaterial({opacity:.11}));ground.rotation.x=-Math.PI/2;ground.position.y=-7.5;ground.receiveShadow=true;scene.add(ground);
 for(let i=0;i<18;i++){
   const x=260+(i*79)%870,z=326+(i*43)%260;if(!inside(x,z,lakeBoundary))continue;
   const verts=[];for(let j=0;j<36;j++){const p=point(x+j*.8,z+Math.sin(j*.55)*1.4,.45);verts.push(p);}
   const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(verts),new THREE.LineBasicMaterial({color:'#e0f3e8',transparent:true,opacity:.35}));line.userData.phase=i;scene.add(line);waterWaves.push(line);
 }
}

function buildEntrances(){
 // Only the two observed halls receive a local approach and a ground marker.
 // The text-only 11号楼 record never creates a door or an invented connector.
 for(const p of places.filter(hasObservedEntrance)){
  const e=p.entry;
  if(p.id==='teach-15'){
   box(scene,46*.4,.12,67*.4,point(1437,748).x,.53,point(1437,748).z,material('#e2ddce')).castShadow=false;
   registerOccupied(1437,748,46,67);
  }
  pathLine(e.approach,6*.4,'#c9c6b9',.64);
  for(let i=1;i<e.approach.length;i++){const a=e.approach[i-1],b=e.approach[i];registerOccupied((a[0]+b[0])/2,(a[1]+b[1])/2,Math.abs(a[0]-b[0])+7,Math.abs(a[1]-b[1])+7);}
  const pin=new THREE.Mesh(new THREE.CylinderGeometry(1.6,1.6,.25,24),new THREE.MeshBasicMaterial({color:'#217c86'}));pin.position.copy(point(...e.point,.9));scene.add(pin);
  if(p.id==='teach-15'){
   const canopy=new THREE.Group();canopy.position.copy(point(e.point[0]-6,e.point[1]));scene.add(canopy);
   box(canopy,4.8,.4,9.6,0,4,0,material('#5297b3'));
   for(const z of [-4,0,4])box(canopy,.3,4,.3,-2.2,0,z,material('#5297b3'));
  }
 }
}

function facadeTexture(wall){
 const key='facade-'+wall;if(cache.has(key))return cache.get(key);
 const c=document.createElement('canvas');c.width=128;c.height=128;const ctx=c.getContext('2d');ctx.fillStyle=wall;ctx.fillRect(0,0,128,128);
 for(let row=0;row<5;row++){for(let col=0;col<6;col++){ctx.fillStyle='#77958c';ctx.fillRect(7+col*20,9+row*24,10,13);ctx.fillStyle='#acc6ba';ctx.fillRect(8+col*20,9+row*24,3,12);}ctx.fillStyle='#ffffff80';ctx.fillRect(0,24+row*24,128,2);}
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;cache.set(key,t);return t;
}
function pitchedRoof(parent,w,d,h,x,y,z,roofMat){
 const geom=new THREE.ConeGeometry(Math.SQRT2/2,1,4,1);geom.rotateY(Math.PI/4);geom.scale(w,h,d);const m=new THREE.Mesh(geom,roofMat);m.position.set(x,y+h/2,z);m.castShadow=true;parent.add(m);return m;
}
function buildingBlock(g,w,d,h,x,z,cat,{roof=true,plain=false,pagoda=false}={}){
 const light=new THREE.Color(categories[cat].color).lerp(new THREE.Color('#fff9e6'),.83).getStyle();
 const wall=plain?material(light):material(light,{color:'#ffffff',map:facadeTexture(light)});
 const roofMat=material(categories[cat].color).clone();
 const mesh=box(g,w,h,d,x,.6,z,[wall,wall,material(light),material(light),wall,wall]);pickables.push(mesh);
 box(g,w+1.2,.6,d+1.2,x,.2,z,material('#e9e3d2'));
 if(roof){const r=box(g,w+.9,.85,d+.9,x,h+.65,z,roofMat);r.userData.roof=true;pickables.push(r);}
 if(pagoda)pitchedRoof(g,w+3,d+3,4,x,h+1.5,z,material('#587d68'));
 return mesh;
}
function registerOccupied(x,z,w,d){occupied.push({x,z,w:w+10,d:d+10});}
function campusBuilding(p){
 const g=new THREE.Group();g.position.copy(point(p.x,p.z));g.userData.placeId=p.id;g.userData.matches=true;groups.set(p.id,g);scene.add(g);
 const w=p.w*.4,d=p.d*.4,h=p.h;
 const block=(bw,bd,bh,x=0,z=0,opt={})=>buildingBlock(g,bw,bd,bh,x,z,p.cat,opt);
 if(p.kind==='region'){return g;}
 if(buildingParts[p.id]){for(const[x,z,bw,bd,bh]of buildingParts[p.id])block(bw*.4,bd*.4,bh,(x-p.x)*.4,(z-p.z)*.4);}
 else if(p.kind==='library'){
   block(w+4,d+3,8,0,0);block(9,d*.75,47,-9,0);block(9,d*.75,47,9,0);
   for(const x of [-9,9]){
     box(g,10,1.3,d*.8,x,46.7,0,material('#b27754'));
     pitchedRoof(g,16,d+2,6,x,48,0,material('#547966'));
     box(g,7.5,.7,4,x,54,0,material('#40634f'));
     const cap=new THREE.Mesh(new THREE.CylinderGeometry(.35,.55,3,8),material('#c6a05a'));cap.position.set(x,55.5,0);g.add(cap);
   }
   block(10,6,5,0,0);box(g,12,3.6,7,0,33,0,material('#e9d6b7'));box(g,12,1.2,8,0,37,0,material('#9e7458'));
   for(let i=0;i<4;i++)box(g,w+5+i*1.4,.5,2,0,.2+i*.4,d/2+4-i*1.2,material('#e3dfce'));
 }else if(p.kind==='gate'){
   block(3,5,12,-w/2+3,0,{plain:true});block(3,5,12,w/2-3,0,{plain:true});box(g,w,2.3,5,0,10,0,material('#d7bf98'));pitchedRoof(g,w+5,8,2,0,12.3,0,material('#57705a'));
 }else if(p.kind==='stadium'){
   const canvas=document.createElement('canvas');canvas.width=768;canvas.height=512;const ctx=canvas.getContext('2d');
   function stadium(x,y,sw,sh,r){ctx.beginPath();ctx.roundRect(x,y,sw,sh,r);}
   ctx.fillStyle='#b77865';stadium(8,8,752,496,248);ctx.fill();
   ctx.strokeStyle='#f3ddc0';ctx.lineWidth=2;for(let i=0;i<6;i++){const a=14+i*8;stadium(a,a,768-a*2,512-a*2,(512-a*2)/2);ctx.stroke();}
   ctx.fillStyle='#8caa79';stadium(75,75,618,362,181);ctx.fill();
   for(let i=0;i<8;i++){ctx.fillStyle=i%2?'#91b27e':'#87a775';ctx.fillRect(190+i*49,95,49,322);}
   ctx.strokeStyle='#e6ebcb';ctx.lineWidth=3;ctx.strokeRect(192,96,386,320);ctx.beginPath();ctx.moveTo(385,96);ctx.lineTo(385,416);ctx.stroke();ctx.beginPath();ctx.arc(385,256,57,0,Math.PI*2);ctx.stroke();ctx.strokeRect(192,167,58,178);ctx.strokeRect(520,167,58,178);
   const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshStandardMaterial({map:tex,transparent:true,alphaTest:.05,roughness:1}));mesh.rotation.x=-Math.PI/2;mesh.position.y=.55;mesh.receiveShadow=true;g.add(mesh);pickables.push(mesh);
   for(const x of [-w*.47,w*.47])for(const z of [-d*.33,d*.33]){box(g,.4,10,.4,x,.2,z,material('#bcc8b5'));box(g,2,1,1,x,10,z,material('#f4f0d6'));}
 }else if(p.kind==='dorm-south'){
   const dorms=[[465,783,21,47],[492,783,21,47],[488,840,22,52],[488,891,21,52],[476,953,23,59],[477,1011,22,50],[538,820,22,55],[539,889,21,61],[538,946,22,52],[536,1012,22,48],[404,523,20,53],[435,523,21,53],[407,584,22,52],[437,584,22,52],[486,586,21,55],[518,586,21,55],[554,616,21,65],[596,614,24,66],[324,638,24,52],[360,638,24,52],[208,544,23,81],[208,638,23,62],[208,770,23,61],[208,847,23,63],[208,934,23,66]];
   for(const [x,z,bw,bd]of dorms){block(bw*.4,bd*.4,16+(x%3),.4*(x-p.x),.4*(z-p.z));registerOccupied(x,z,bw,bd);}
 }else if(p.kind==='dorm-north'){
   const dorms=[[1709,829,35,47],[1708,879,35,40],[1706,925,35,43],[1704,968,31,48],[1706,1004,33,30],[1828,836,38,47],[1828,889,38,47],[1828,946,38,47],[1828,993,41,26]];
   for(const[x,z,bw,bd]of dorms){const bx=(x-p.x)*.4,bz=(z-p.z)*.4;block(4,bd*.4,h,bx-bw*.14,bz);block(4,bd*.4,h,bx+bw*.14,bz);block(bw*.4,4,h,bx,bz);registerOccupied(x,z,bw,bd);}
 }else if(p.kind==='garden'){
   const pad=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}));pad.rotation.x=-Math.PI/2;pad.position.y=.4;g.add(pad);pickables.push(pad);
   return g;
 }else if(p.kind==='gym'){
   block(w,d,h*.73,0,0,{plain:true,roof:false});
   const roof=new THREE.Mesh(new THREE.CylinderGeometry(d*.5,d*.5,w,18,1,false,0,Math.PI),material('#a7b7a5'));roof.rotation.z=Math.PI/2;roof.rotation.x=Math.PI/2;roof.scale.z=.4;roof.position.y=h*.73;g.add(roof);roof.castShadow=true;pickables.push(roof);
   for(let i=-2;i<=2;i++)box(g,1.1,h*.65,.7,i*w/6,.5,d/2+.4,material('#718c7c'));
 }else if(p.kind==='round'){
   const s=new THREE.Shape();s.absarc(0,0,w*.5,0,Math.PI*2,false);const hole=new THREE.Path();hole.absarc(0,0,w*.31,0,Math.PI*2,true);s.holes.push(hole);const geo=new THREE.ExtrudeGeometry(s,{depth:h,bevelEnabled:false,curveSegments:32});geo.rotateX(-Math.PI/2);const ring=new THREE.Mesh(geo,material('#e5d4bf'));ring.position.z=d*.17;ring.castShadow=true;g.add(ring);pickables.push(ring);block(w,6,h,0,-d*.4);block(5,d*.42,h,-w*.4,-d*.3);block(5,d*.42,h,w*.4,-d*.3);
 }else if(p.kind==='museum'){
   block(w,d,h);pitchedRoof(g,w+3,d+3,6,0,h+1,0,material('#6b7964'));block(w*1.3,5,h*.65,0,0);
 }else if(p.kind==='H'){
   block(Math.max(5,w*.27),d,h,-w*.36,0);block(Math.max(5,w*.27),d,h,w*.36,0);block(w,d*.22,h*.86,0,0);
 }else if(p.kind==='U'){
   block(w*.25,d,h,-w*.375,0);block(w*.25,d,h,w*.375,0);block(w,d*.24,h,0,-d*.38);
 }else if(p.kind==='L'){
   block(w*.35,d,h,-w*.32,0);block(w,d*.27,h,0,d*.36);
 }else block(w,d,h);
 if(!['gate','stadium','garden'].includes(p.kind)){
  const label=(p.short||p.name);const c=document.createElement('canvas');c.width=512;c.height=128;const cx=c.getContext('2d');cx.fillStyle='#ffffff';cx.fillRect(0,0,512,128);cx.fillStyle='#233c42';cx.font='bold 58px sans-serif';cx.textAlign='center';cx.textBaseline='middle';cx.fillText(label,256,68,480);const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;const plaque=new THREE.Mesh(new THREE.PlaneGeometry(Math.max(10,Math.min(w,24)),Math.max(3,Math.min(w,24))/4),new THREE.MeshBasicMaterial({map:texture}));plaque.rotation.x=-Math.PI/2;plaque.position.set(0,h+2,0);g.add(plaque);
 }
 if(!p.kind.startsWith('dorm-'))registerOccupied(p.x,p.z,p.w,p.d);
 return g;
}
function addContextBuildings(){
 const props=[[439,434,63,30,14,'culture'],[486,455,16,24,9,'culture'],[1180,804,18,30,12,'study'],[1297,985,39,43,13,'culture'],[1464,986,65,34,10,'culture'],[1387,903,26,93,16,'life'],[1246,862,17,50,14,'life'],[1212,925,14,42,13,'life'],[1244,925,15,42,13,'life'],[1280,878,16,45,14,'life'],[1308,880,16,45,14,'life'],[1336,884,16,45,14,'life'],[1364,890,16,45,14,'life'],[1280,925,16,44,14,'life'],[1308,925,16,44,14,'life'],[1548,921,30,35,13,'life'],[1588,920,30,35,13,'life'],[1624,920,30,35,13,'life'],[1196,1035,24,20,8,'service'],[1042,1036,22,20,8,'service'],[1067,1036,22,20,8,'service'],[793,1011,40,25,8,'service'],[742,1012,50,28,9,'food'],[543,673,36,22,8,'food']];
 for(const[x,z,w,d,h,cat]of props){const g=new THREE.Group();g.position.copy(point(x,z));scene.add(g);const count=pickables.length;buildingBlock(g,w*.4,d*.4,h,0,0,cat);pickables.splice(count);registerOccupied(x,z,w,d);}
 const courts=[[420,843,30,30],[420,881,30,30],[607,993,31,30],[641,993,31,30],[336,570,36,32],[1763,900,35,40],[1576,967,30,25]];
 const courtMat=material('#8da99e');for(const[x,z,w,d]of courts){const p=point(x,z);box(scene,w*.4,.2,d*.4,p.x,.35,p.z,courtMat).castShadow=false;pathLine([[x-w/2+2,z-d/2+2],[x+w/2-2,z-d/2+2],[x+w/2-2,z+d/2-2],[x-w/2+2,z+d/2-2],[x-w/2+2,z-d/2+2]],.25,'#edf0d9',.63);pathLine([[x-w/2+2,z],[x+w/2-2,z]],.2,'#edf0d9',.63);registerOccupied(x,z,w,d);}
}
function buildTrees(){
 let seed=1951;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 const coords=[];let attempts=0;
 while(coords.length<245&&attempts++<22000){const x=183+rand()*1674,z=388+rand()*649;if(nearRoad(x,z,12))continue;if(!inside(x,z,landBoundary)||inside(x,z,lakeBoundary)||inside(x,z,inlet))continue;if(occupied.some(b=>Math.abs(x-b.x)<b.w/2+6&&Math.abs(z-b.z)<b.d/2+6))continue;const p=point(x,z);if(coords.some(c=>c.p.distanceTo(p)<5.3))continue;coords.push({p,h:4+rand()*4,r:2.1+rand()*1.8,shade:rand()});}
 const trunks=new THREE.InstancedMesh(new THREE.CylinderGeometry(.35,.5,1,5),material('#ae9b77'),coords.length);
 const crowns=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),material('#7a9a6b'),coords.length);const dummy=new THREE.Object3D();
 coords.forEach((c,i)=>{dummy.position.copy(c.p);dummy.position.y=c.h*.4;dummy.scale.set(1,c.h*.8,1);dummy.updateMatrix();trunks.setMatrixAt(i,dummy.matrix);dummy.position.y=c.h*.75;dummy.scale.set(c.r,c.r*1.4,c.r);dummy.rotation.y=i;dummy.updateMatrix();crowns.setMatrixAt(i,dummy.matrix);crowns.setColorAt(i,new THREE.Color(c.shade>.88?'#b8ab70':c.shade>.5?'#87a471':'#6e9165'));});trunks.castShadow=true;crowns.castShadow=true;crowns.receiveShadow=true;scene.add(trunks,crowns);
}
function createLabels(){
 for(const p of places){const b=document.createElement('button');b.className='map-label'+(p.cat==='gate'?' gate-label':'');b.type='button';b.dataset.place=p.id;b.style.setProperty('--cat',categories[p.cat].color);b.innerHTML='<i class="label-dot"></i>'+(p.short||p.name);b.setAttribute('aria-label','查看'+p.name);b.onclick=()=>selectPlace(p.id);$('labels').append(b);labelNodes.set(p.id,b);}
 for(const r of roads.filter(r=>r.label&&!r.unnamed)){const n=document.createElement('span');n.className='road-label';n.textContent=r.name;$('road-labels').append(n);roadLabelNodes.set(r.id,n);}
}
function updateLabels(){
 if(!sceneReady||!camera)return;const rects=[],w=sceneEl.clientWidth,h=sceneEl.clientHeight,matches=new Set(filteredPlaces().map(p=>p.id));
 const reserved=[...stage.querySelectorAll('.view-switch,.map-tools,.layer-controls,.detail-card:not([hidden]),.tour-panel:not([hidden]),.mini-map')].map(el=>{const a=el.getBoundingClientRect(),b=stage.getBoundingClientRect();return {l:a.left-b.left,r:a.right-b.left,t:a.top-b.top,b:a.bottom-b.top};});
 function placeLabel(el,pos,text,active,road=false){
  pos.project(camera);const rawX=(pos.x*.5+.5)*w,y=(-pos.y*.5+.5)*h;
  if(active)el.style.display='flex';
  const width=active?el.offsetWidth:text.length*(road?12:13)+28,height=active?el.offsetHeight:road?24:33;
  const x=active&&rawX>0&&rawX<w?THREE.MathUtils.clamp(rawX,width/2+13,w-width/2-13):rawX;
  const r={l:x-width/2-3,r:x+width/2+3,t:y-height-5,b:y+5};const crowded=[...rects,...reserved].some(k=>r.l<k.r&&r.r>k.l&&r.t<k.b&&r.b>k.t);
  const visible=pos.z>-1&&pos.z<1&&r.l>8&&r.r<w-8&&r.t>8&&r.b<h-52&&(!crowded||active);
  el.style.display=visible?'flex':'none';if(visible){el.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;rects.push(r);}return visible;
 }
 const mainGate=byId.get('gate'),mainLabel=labelNodes.get('gate');if($('layer-gates').checked&&mapMode!=='original'&&(selectedId||matches.has('gate'))&&!(routeData&&routeStart==='gate')){mainLabel.classList.toggle('active',selectedId==='gate');placeLabel(mainLabel,point(mainGate.x,mainGate.z,mapMode==='3d'?15:3),mainGate.name,false);}else mainLabel.style.display='none';
 for(const r of roads.filter(r=>r.label&&!r.unnamed&&(r.priority||0)>=8&&activeCategory!=='gate')){const el=roadLabelNodes.get(r.id);if($('layer-roads').checked&&mapMode!=='original')placeLabel(el,point(...r.label,2.2),r.name,false,true);else el.style.display='none';}
 if(routeData){
  for(const [id,pos]of [['route-start-pin',routeData.points[0]],['route-end-pin',routeData.points.at(-1)]]){const el=$(id);placeLabel(el,point(...pos,3),el.textContent,true);}
  if(!$('route-step-pin').hidden){const step=routeData.instructions[routeStepIndex];placeLabel($('route-step-pin'),point(...routeData.points[step.pointIndex],3),$('route-step-pin').textContent,true);}
 }
 const selected=byId.get(selectedId),entrancePin=$('entrance-pin');let entranceLabelVisible=false;
 entrancePin.hidden=!!routeData||!selected||!hasObservedEntrance(selected);
 if(!entrancePin.hidden){entrancePin.textContent=selected.entry.short+' · 示意';entranceLabelVisible=placeLabel(entrancePin,point(...selected.entry.point,3),entrancePin.textContent,true);}
 const sorted=[...places].sort((a,b)=>((b.id===selectedId?100:0)+(b.priority||0))-((a.id===selectedId?100:0)+(a.priority||0)));
 for(const p of sorted){const el=labelNodes.get(p.id),active=p.id===selectedId,gate=p.cat==='gate';if(p.id==='gate'&&!active)continue;if(routeData&&p.id===routeStart){el.style.display='none';continue;}
  if(active&&(entranceLabelVisible||routeData)){el.style.display='none';continue;}
  const hidden=!active&&(!selectedId&&!matches.has(p.id)||!$('layer-buildings').checked&& !gate||gate&&!$('layer-gates').checked||camera.zoom<1.65&&activeCategory==='all'&&!searchQuery&&(p.priority||0)<6||p.kind==='region'&&camera.zoom>3||mapMode==='original');
  if(hidden){el.style.display='none';continue;}
  el.classList.toggle('active',active);el.setAttribute('aria-pressed',String(active));placeLabel(el,point(p.x,p.z,mapMode==='3d'?p.h+8:3),p.short||p.name,active);
 }
 for(const r of roads.filter(r=>roadLabelNodes.has(r.id)&&((r.priority||0)<8||activeCategory==='gate'))){const el=roadLabelNodes.get(r.id);if(!$('layer-roads').checked||mapMode==='original'||camera.zoom<1.7&&(r.priority||0)<7){el.style.display='none';continue;}placeLabel(el,point(...r.label,2.2),r.name,false,true);}
 const origin=new THREE.Vector3().project(camera),north=new THREE.Vector3(40,0,0).project(camera);const angle=Math.atan2(north.x-origin.x,north.y-origin.y)*180/Math.PI;$('compass-arrow').style.transform='rotate('+angle+'deg)';
 stage.classList.toggle('is-close',camera.zoom>2);$('zoom-level').textContent=camera.zoom.toFixed(1)+'×';$('zoom-in').disabled=camera.zoom>=23.99;$('zoom-out').disabled=camera.zoom<=.701;
 $('zoom-detail').textContent=camera.zoom<2?'全校概览':camera.zoom<6?'道路与楼栋':'近景细节';
 updateMiniMap();
}
function updateMiniMap(){
 if(!camera)return;const c=$('mini-canvas'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='#d4e3c4';ctx.fillRect(0,0,c.width,c.height);const sx=c.width/1800,sz=c.height/820;
 const transform=p=>[(p[0]-130)*sx,(p[1]-280)*sz];
 ctx.beginPath();lakeBoundary.forEach((p,i)=>{const[x,z]=transform(p);i?ctx.lineTo(x,z):ctx.moveTo(x,z);});ctx.closePath();ctx.fillStyle='#70b9c0';ctx.fill();
 for(const r of roads){ctx.beginPath();r.p.forEach((p,i)=>{const[x,z]=transform(p);i?ctx.lineTo(x,z):ctx.moveTo(x,z);});ctx.strokeStyle='#8b9793';ctx.lineWidth=1;ctx.stroke();}
 if(routeData){ctx.beginPath();routeData.points.forEach((p,i)=>{const[x,z]=transform(p);i?ctx.lineTo(x,z):ctx.moveTo(x,z);});ctx.strokeStyle='#e95d36';ctx.lineWidth=2.5;ctx.stroke();}
 const[x,z]=transform([controls.target.x/.4+1024,controls.target.z/.4+700]);ctx.strokeStyle='#174c40';ctx.lineWidth=1.5;const fw=Math.min(c.width,110/camera.zoom),fh=Math.min(c.height,75/camera.zoom);ctx.strokeRect(x-fw/2,z-fh/2,fw,fh);ctx.fillStyle='#174c40';ctx.beginPath();ctx.arc(x,z,2,0,Math.PI*2);ctx.fill();
}
function flyTo(target,zoom,offset=null){
 if(!sceneReady)return;controls.autoRotate=false;syncRotateButton();
 const direction=offset||camera.position.clone().sub(controls.target);
 const to=target.clone().add(direction);
 if(reducedMotion){controls.target.copy(target);camera.position.copy(to);camera.zoom=zoom;camera.updateProjectionMatrix();controls.update();updateLabels();return;}
 animation={start:performance.now(),duration:650,fromPos:camera.position.clone(),toPos:to,fromTarget:controls.target.clone(),toTarget:target.clone(),fromZoom:camera.zoom,toZoom:zoom};
}
function isMobile(){return window.innerWidth<=760;}
function defaultOffset(){return isMobile()?new THREE.Vector3(-660,820,80):new THREE.Vector3(80,560,660);}
function topOffset(){return isMobile()?new THREE.Vector3(-.1,850,.001):new THREE.Vector3(0,850,.1);}
function setMapMode(mode,animate=true){
 if(!sceneReady)return;mapMode=mode;isTop=mode!=='3d';updateViewButtons();
 for(const child of scene.children){if(child===originalMap||child===routeGroup||child===selectionRing||child===selectionBeacon||child.isLight)continue;child.visible=mode!=='original';}
 if(originalMap)originalMap.visible=mode==='original';
 for(const g of groups.values())g.scale.y=mode==='plan'?.015:1;
 selectionBeacon.visible=!!selectedId&&!routeData&&mode==='3d';controls.enableRotate=mode==='3d';
 $('view-state').textContent=mode==='3d'?'3D 看建筑':mode==='plan'?'平面认路':'学校原图对照';
 $('original-note').hidden=mode!=='original';
 if(animate)flyTo(controls.target,camera.zoom,isTop?topOffset():defaultOffset());
}
function resetView(){
 if(!sceneReady)return;if(tourIndex>=0)stopTour();clearSelection();activeCategory='all';favoritesOnly=false;searchQuery='';$('search').value='';renderFilters();renderList();setMapMode('3d',false);controls.maxPolarAngle=Math.PI/2.3;flyTo(point(1020,720),1,defaultOffset());
}
function updateViewButtons(){for(const [id,mode]of [['view-3d','3d'],['view-top','plan'],['view-original','original']]){const on=mode===mapMode;$(id).classList.toggle('active',on);$(id).setAttribute('aria-pressed',String(on));}}
$('view-top').onclick=()=>setMapMode('plan');$('view-3d').onclick=()=>setMapMode('3d');$('view-original').onclick=()=>setMapMode('original');$('reset-view').onclick=resetView;
function zoomBy(factor){if(!sceneReady)return;animation=null;camera.zoom=THREE.MathUtils.clamp(camera.zoom*factor,.7,24);camera.updateProjectionMatrix();controls.update();updateLabels();}
$('zoom-in').onclick=()=>zoomBy(1.4);$('zoom-out').onclick=()=>zoomBy(1/1.4);
function syncRotateButton(){if(!controls)return;$('rotate-button').setAttribute('aria-pressed',String(controls.autoRotate));$('rotate-button').setAttribute('aria-label',controls.autoRotate?'暂停自动旋转':'开启自动旋转');}
$('rotate-button').onclick=()=>{if(!sceneReady)return;animation=null;if(tourIndex>=0)stopTour();if(isTop)setMapMode('3d');controls.autoRotate=!controls.autoRotate;syncRotateButton();};
$('pan-mode').onclick=()=>{const rotate=$('pan-mode').getAttribute('aria-pressed')!=='true';$('pan-mode').setAttribute('aria-pressed',String(rotate));$('pan-mode').textContent=rotate?'↻ 旋转':'✥ 平移';controls.mouseButtons.LEFT=rotate?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;controls.touches.ONE=rotate?THREE.TOUCH.ROTATE:THREE.TOUCH.PAN;showToast(rotate?'拖动旋转视角；右键仍可平移':'拖动移动地图；滚轮或双指缩放');};
$('fullscreen').onclick=()=>{document.body.classList.toggle('map-fullscreen');$('fullscreen').setAttribute('aria-pressed',String(document.body.classList.contains('map-fullscreen')));$('fullscreen').textContent=document.body.classList.contains('map-fullscreen')?'退出全屏':'全屏看图';setMobileMenu(false);requestAnimationFrame(resize);};
for(const id of ['layer-roads','layer-buildings','layer-gates'])$(id).onchange=updateLabels;
$('mini-map').onclick=resetView;
$('entrance-pin').onclick=()=>{const p=byId.get(selectedId);if(p&&sceneReady)focusEntrance(p);};
function resize(){if(!renderer)return;const w=sceneEl.clientWidth,h=sceneEl.clientHeight;if(!w||!h)return;const aspect=w/h,mobile=isMobile();const span=mobile?440:790;camera.left=-span/2;camera.right=span/2;camera.top=span/2/aspect;camera.bottom=-span/2/aspect;camera.updateProjectionMatrix();renderer.setSize(w,h);if(lastViewSize.mobile!==undefined&&lastViewSize.mobile!==mobile){animation=null;camera.position.copy(controls.target.clone().add(isTop?topOffset():defaultOffset()));controls.update();}lastViewSize={w,h,mobile};updateLabels();}
function onPick(e){
 if(!pointerStart||Math.hypot(e.clientX-pointerStart.x,e.clientY-pointerStart.y)>7||performance.now()-pointerStart.time>600)return;
 const r=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);
 if(mapMode!=='3d'){const ground=new THREE.Plane(new THREE.Vector3(0,1,0),0),hit=new THREE.Vector3();if(raycaster.ray.intersectPlane(ground,hit)){const x=hit.x/.4+1024,z=hit.z/.4+700;const candidates=places.filter(p=>p.kind!=='region'&&p.kind!=='garden'&&Math.abs(x-p.x)<p.w/2+4&&Math.abs(z-p.z)<p.d/2+4);candidates.sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z));if(candidates[0])selectPlace(candidates[0].id);}pointerStart=null;return;}
 const intersections=raycaster.intersectObjects(pickables,false);if(intersections.length){let obj=intersections[0].object;while(obj&&!obj.userData.placeId)obj=obj.parent;if(obj?.userData.placeId)selectPlace(obj.userData.placeId);}else if($('sidebar').classList.contains('open'))setMobileMenu(false);
 pointerStart=null;
}
function init(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.96;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;sceneEl.append(renderer.domElement);
 scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-400,400,300,-300,.1,4000);camera.position.copy(point(1020,720).add(defaultOffset()));
 controls=new OrbitControls(camera,renderer.domElement);controls.target.copy(point(1020,720));controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI/2.3;controls.minPolarAngle=.001;controls.minZoom=.7;controls.maxZoom=24;controls.zoomSpeed=1.1;controls.zoomToCursor=true;controls.mouseButtons.LEFT=THREE.MOUSE.PAN;controls.touches.ONE=THREE.TOUCH.PAN;controls.rotateSpeed=.65;controls.panSpeed=.7;controls.autoRotateSpeed=.45;controls.screenSpacePanning=false;controls.listenToKeyEvents(sceneEl);controls.update();
 scene.add(new THREE.HemisphereLight('#fff9e8','#afc3b2',1.7));
 const sun=new THREE.DirectionalLight('#fff1da',2.1);sun.position.set(-180,340,-130);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-470,right:470,top:390,bottom:-390,near:1,far:1100});sun.shadow.bias=-.0002;sun.shadow.normalBias=.8;sun.shadow.radius=3;scene.add(sun);scene.add(new THREE.AmbientLight('#ffffff',.5));
 buildTerrain();for(const p of places)campusBuilding(p);buildEntrances();addContextBuildings();buildTrees();
 const originalTexture=new THREE.TextureLoader().load('./assets/campus-map.jpg');originalTexture.colorSpace=THREE.SRGBColorSpace;originalTexture.anisotropy=renderer.capabilities.getMaxAnisotropy();originalMap=new THREE.Mesh(new THREE.PlaneGeometry(2048*.4,1240*.4),new THREE.MeshBasicMaterial({map:originalTexture,toneMapped:false}));originalMap.rotation.x=-Math.PI/2;originalMap.position.copy(point(1024,620,.5));originalMap.visible=false;scene.add(originalMap);
 selectionRing=new THREE.Mesh(new THREE.RingGeometry(.97,1,80),new THREE.MeshBasicMaterial({color:'#2c8769',transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));selectionRing.rotation.x=-Math.PI/2;selectionRing.visible=false;scene.add(selectionRing);
 selectionBeacon=new THREE.Mesh(new THREE.OctahedronGeometry(2.2,0),material('#d49a59',{emissive:'#d49a59',emissiveIntensity:.1}));selectionBeacon.visible=false;scene.add(selectionBeacon);
 createLabels();sceneReady=true;resize();renderList();$('loading').hidden=true;
 renderer.domElement.addEventListener('pointerdown',e=>{pointerStart={x:e.clientX,y:e.clientY,time:performance.now()};});renderer.domElement.addEventListener('pointerup',onPick);renderer.domElement.addEventListener('pointercancel',()=>pointerStart=null);
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();sceneReady=false;$('error-panel').hidden=false;});
 controls.addEventListener('start',()=>{animation=null;if(tourIndex>=0&&!tourPaused){tourPaused=true;clearTimeout(tourTimer);$('tour-pause').textContent='继续';$('tour-pause').setAttribute('aria-pressed','true');}controls.autoRotate=false;syncRotateButton();});
 controls.addEventListener('change',updateLabels);
 new ResizeObserver(resize).observe(sceneEl);
 if(selectedId)selectPlace(selectedId);
 requestAnimationFrame(frame);
}
function frame(now){
 requestAnimationFrame(frame);if(!sceneReady||document.hidden||gpsUI.isOpen)return;if(now-lastFrame<23)return;lastFrame=now;frameCount++;
 if(animation){const a=animation;const t=Math.min(1,(now-a.start)/a.duration);const k=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;camera.position.lerpVectors(a.fromPos,a.toPos,k);controls.target.lerpVectors(a.fromTarget,a.toTarget,k);camera.zoom=a.fromZoom+(a.toZoom-a.fromZoom)*k;camera.updateProjectionMatrix();if(t>=1)animation=null;}
 controls.update();
 if(!reducedMotion){waterWaves.forEach(l=>l.material.opacity=.22+Math.sin(now*.0006+l.userData.phase)*.1);if(selectionBeacon.visible)selectionBeacon.rotation.y=now*.0008;selectionRing.material.opacity=.65+Math.sin(now*.002)*.18;}
 renderer.render(scene,camera);if(frameCount%3===0)updateLabels();
}
let guideStarted=false;
function openGuideScene(){
 if(guideStarted)return;
 guideStarted=true;
 try{init();}catch(err){console.error('Campus scene could not initialize:',err);$('loading').hidden=true;$('error-panel').hidden=false;}
}

// Start with geographic 3D; phone location is requested only by its own button.
gpsUI.open({focus:false});
