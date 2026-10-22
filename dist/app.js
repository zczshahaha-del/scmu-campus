import * as THREE from './assets/three.module.js';
import { OrbitControls } from './assets/OrbitControls.js';
import { places, categories, tour } from './data.js';

const $ = id => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const point = (x,z,y=0) => new THREE.Vector3((x-1024)*.4,y,(z-700)*.4);
const byId = new Map(places.map(p=>[p.id,p]));
let activeCategory='all', searchQuery='', selectedId=null, sceneReady=false;
let tourIndex=-1, tourTimer=null, tourPaused=false, toastTimer=null;
let renderer, scene, camera, controls, animation=null, selectionRing, selectionBeacon;
let lastFrame=0, frameCount=0, isTop=false, pointerStart=null, lastViewSize={w:0,h:0};
const groups=new Map(), pickables=[], labelNodes=new Map(), occupied=[], waterWaves=[];
const up=new THREE.Vector3(0,1,0), raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2();
const sceneEl=$('scene'), stage=$('map-stage');

const icons={
  study:'<path d="M4 20V6l8-3 8 3v14H4ZM9 20v-5h6v5M8 8h1m6 0h1M8 11h1m6 0h1"/>',
  life:'<path d="M4 21V3h16v18H4ZM8 7h1m6 0h1M8 11h1m6 0h1M8 15h1m6 0h1M10 21v-3h4v3"/>',
  food:'<path d="M6 3v7m-3-7v5a3 3 0 0 0 6 0V3M6 11v10M18 3c-3 0-4 8-2 9h3M19 3v18"/>',
  sport:'<circle cx="12" cy="12" r="9"/><path d="m12 7 5 4-2 6H9l-2-6 5-4ZM12 3v4M3 10l4 1m2 6-2 3m8-3 2 3m0-9 4-1"/>',
  culture:'<path d="m3 9 9-6 9 6H3ZM5 11v7m5-7v7m4-7v7m5-7v7M3 21h18M3 18h18"/>',
  service:'<path d="M4 21V4h16v17H4ZM9 8h6m-3-3v6M9 21v-6h6v6"/>'
};
const icon=cat=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[cat]+'</svg>';

function filteredPlaces(){return places.filter(p=>(activeCategory==='all'||p.cat===activeCategory)&&(!searchQuery||[p.name,p.short,p.zone,categories[p.cat].name,...p.tags].join(' ').toLowerCase().includes(searchQuery)));}
function renderFilters(){
  $('filters').replaceChildren();
  for(const [id,cat] of Object.entries(categories)){
    const b=document.createElement('button');b.type='button';b.className='filter'+(id===activeCategory?' active':'');b.textContent=cat.name;b.setAttribute('aria-pressed',String(id===activeCategory));
    b.onclick=()=>{activeCategory=id;renderFilters();renderList();};$('filters').append(b);
  }
}
function renderList(){
  const items=filteredPlaces().sort((a,b)=>(b.priority||0)-(a.priority||0));
  $('result-count').textContent=items.length+' 个地点';
  $('result-title').textContent=searchQuery?'搜索结果':activeCategory==='all'?'探索校园':categories[activeCategory].name;
  $('place-list').replaceChildren();
  if(!items.length){const n=document.createElement('p');n.className='empty';n.textContent='暂时没有找到这个地点。试试楼号、“食堂”或“图书馆”。';$('place-list').append(n);}
  for(const p of items){
    const b=document.createElement('button');b.type='button';b.className='place-item'+(selectedId===p.id?' selected':'');b.dataset.place=p.id;b.setAttribute('aria-label',p.name+'，'+p.zone);b.setAttribute('aria-pressed',String(selectedId===p.id));b.style.setProperty('--cat',categories[p.cat].color);
    b.innerHTML='<span class="place-icon">'+icon(p.cat)+'</span><span class="place-copy"><strong>'+p.name+'</strong><small>'+p.zone+'</small></span><span class="arrow" aria-hidden="true">↗</span>';
    b.onclick=()=>selectPlace(p.id);$('place-list').append(b);
  }
  if(sceneReady){const matches=new Set(items.map(p=>p.id));for(const [id,g]of groups){g.userData.matches=matches.has(id);g.traverse(o=>{if(o.isMesh&&o.userData.roof){o.material.opacity=matches.has(id)?1:.35;o.material.transparent=!matches.has(id);}});}updateLabels();}
}
function showToast(text){clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3200);}
function renderDetail(p){
  const d=$('detail');d.style.setProperty('--cat',categories[p.cat].color);d.hidden=false;
  d.innerHTML='<div class="detail-top"><span class="detail-kind"><i></i>'+categories[p.cat].name+'</span><button class="detail-close" id="close-detail" aria-label="关闭建筑介绍">×</button></div><h2>'+p.name+'</h2><div class="detail-zone">'+p.zone+'</div><p>'+p.brief+'</p><div class="detail-tags">'+p.tags.map(t=>'<span>'+t+'</span>').join('')+'</div><p class="detail-tip">'+p.tip+'</p>'+(p.link?'<a class="detail-link" href="'+p.link+'" target="_blank" rel="noopener noreferrer">查看图书馆官网 ↗</a>':'');
  $('close-detail').onclick=clearSelection;
}
function selectPlace(id,{fromTour=false,move=true}={}){
  const p=byId.get(id);if(!p)return;
  if(!fromTour&&tourIndex>=0)stopTour(false);
  selectedId=id;renderDetail(p);setMobileMenu(false);
  document.querySelectorAll('.place-item').forEach(el=>{const on=el.dataset.place===id;el.classList.toggle('selected',on);el.setAttribute('aria-pressed',String(on));});
  if(sceneReady){
    controls.autoRotate=false;syncRotateButton();
    const target=point(p.x,p.z,Math.min(p.h*.35,15));
    const big=['dorm-north','dorm-south','garden'].includes(p.kind);
    if(move)flyTo(target,big?1.65:p.kind==='library'?2.65:2.5,isTop?topOffset():null);
    const r=Math.max(p.w,p.d)*.4*.58;
    selectionRing.position.copy(point(p.x,p.z,.85));selectionRing.scale.set(r,r,r);selectionRing.visible=true;
    selectionBeacon.position.copy(point(p.x,p.z,p.h+8));selectionBeacon.visible=p.kind!=='garden';
    updateLabels();
  }
}
function clearSelection(){selectedId=null;$('detail').hidden=true;if(sceneReady){selectionRing.visible=false;selectionBeacon.visible=false;}document.querySelectorAll('.place-item').forEach(el=>{el.classList.remove('selected');el.setAttribute('aria-pressed','false');});updateLabels();}
function setMobileMenu(open){$('sidebar').classList.toggle('open',open);$('mobile-menu').setAttribute('aria-expanded',String(open));$('mobile-menu').textContent=open?'关闭 ×':'☷ 查找地点';}
function openSources(){if(!$('sources-dialog').open)$('sources-dialog').showModal();}
$('search').addEventListener('input',e=>{searchQuery=e.target.value.trim().toLowerCase();renderList();});
$('sources-button').onclick=openSources;$('close-sources').onclick=()=>$('sources-dialog').close();
$('sources-dialog').addEventListener('click',e=>{if(e.target===$('sources-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
$('mobile-menu').onclick=()=>setMobileMenu(!$('sidebar').classList.contains('open'));
$('error-map').onclick=openSources;$('retry-button').onclick=()=>location.reload();
document.addEventListener('keydown',e=>{if(e.key==='Escape'){setMobileMenu(false);if(tourIndex>=0)stopTour();else clearSelection();}});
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
$('start-tour').onclick=()=>{if(!sceneReady){showToast('三维画面尚未就绪，可先查看地点目录。');return;}activeCategory='all';searchQuery='';$('search').value='';renderFilters();renderList();tourPaused=reducedMotion;goTour(0);};
$('tour-prev').onclick=()=>goTour(tourIndex-1);$('tour-next').onclick=()=>{if(tourIndex===tour.length-1){stopTour(true);showToast('导览结束，开始自由探索吧。');}else goTour(tourIndex+1);};
$('tour-pause').onclick=()=>{tourPaused=!tourPaused;$('tour-pause').textContent=tourPaused?'继续':'暂停';$('tour-pause').setAttribute('aria-pressed',String(tourPaused));scheduleTour();};
$('tour-close').onclick=()=>stopTour();
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(tourTimer);else scheduleTour();});

const cache=new Map();
function material(color,opts={}){const key=color+JSON.stringify(opts);if(!cache.has(key))cache.set(key,new THREE.MeshStandardMaterial({color,roughness:.85,...opts}));return cache.get(key);}
function box(parent,w,h,d,x=0,y=0,z=0,mat){const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y+h/2,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;}
function shapeMesh(coords,y,depth,mat){const s=new THREE.Shape();coords.forEach(([x,z],i)=>{const p=point(x,z);i?s.lineTo(p.x,-p.z):s.moveTo(p.x,-p.z);});s.closePath();const g=depth?new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:false}):new THREE.ShapeGeometry(s);g.rotateX(-Math.PI/2);const m=new THREE.Mesh(g,mat);m.position.y=y;m.receiveShadow=true;if(depth)m.castShadow=true;scene.add(m);return m;}
function pathLine(coords,width,color,y=.35){const mat=material(color);for(let i=1;i<coords.length;i++){const a=point(...coords[i-1],y),b=point(...coords[i],y),v=b.clone().sub(a);const m=box(scene,width,.12,v.length(),(a.x+b.x)/2,y,(a.z+b.z)/2,mat);m.rotation.y=Math.atan2(v.x,v.z);m.castShadow=false;const c=new THREE.Mesh(new THREE.CylinderGeometry(width/2,width/2,.13,10),mat);c.position.copy(a);scene.add(c);}}
function paintText(text,x,z,w,d,{color='#5d867c',font='500 46px sans-serif',sub=''}={}){
 const c=document.createElement('canvas');c.width=768;c.height=192;const cx=c.getContext('2d');cx.clearRect(0,0,c.width,c.height);cx.fillStyle=color;cx.font=font;cx.textAlign='center';cx.textBaseline='middle';cx.fillText(text,384,sub?70:96);if(sub){cx.font='18px sans-serif';cx.fillText(sub,384,132);}const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));m.rotation.x=-Math.PI/2;m.position.copy(point(x,z,.65));scene.add(m);return m;
}
function inside(x,y,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))c=!c;}return c;}
const landBoundary=[[170,298],[1228,298],[1228,528],[1507,588],[1514,850],[1665,850],[1665,783],[1874,783],[1880,1068],[240,1068],[200,1054],[175,1026]];
const lakeBoundary=[[198,298],[1228,298],[1228,467],[1218,532],[1191,589],[1151,657],[1122,667],[773,668],[747,678],[726,697],[648,650],[640,596],[605,550],[577,492],[555,451],[515,414],[477,393],[425,387],[383,392],[336,407],[288,421],[245,427],[215,419],[198,397]];
const inlet=[[647,651],[724,697],[702,742],[681,794],[668,835],[607,834],[628,768],[638,708]];
function buildTerrain(){
 shapeMesh(landBoundary,-7,7,material('#d9e2ca'));
 shapeMesh(lakeBoundary,.12,.24,material('#86c5c3',{roughness:.28,metalness:.08}));
 shapeMesh(inlet,.12,.24,material('#86c5c3',{roughness:.28,metalness:.08}));
 shapeMesh([[1200,661],[1235,686],[1305,695],[1360,700],[1372,717],[1360,728],[1298,726],[1240,705],[1195,684]],.17,.15,material('#93ceca'));
 // Main paths follow the spatial relationships of the school's published guide map.
 const roads=[
  {p:[[192,435],[198,1015],[229,1043],[1877,1043]],w:6.5,c:'#c7cfc4'},
  {p:[[211,1060],[1880,1060]],w:5.5,c:'#bbc7bc'},
  {p:[[231,536],[379,536],[395,486],[469,485]],w:4},
  {p:[[240,746],[389,746],[540,747],[670,793],[719,818],[915,866],[1085,866]],w:4.2},
  {p:[[227,806],[387,806],[393,966],[395,1035]],w:3.5},
  {p:[[390,488],[390,736]],w:3.5},
  {p:[[519,530],[518,645],[571,645],[648,650],[725,697],[765,686],[1128,686],[1230,532],[1494,602],[1495,1043]],w:4.5},
  {p:[[535,750],[530,809],[530,954],[681,954],[681,1042]],w:4},
  {p:[[239,903],[511,903]],w:3.5},
  {p:[[276,536],[276,793]],w:3},
  {p:[[415,631],[509,631]],w:3},
  {p:[[543,667],[608,665]],w:3},
  {p:[[718,819],[729,780],[755,719],[780,699],[900,744]],w:3},
  {p:[[915,687],[915,847],[865,919]],w:3.5},
  {p:[[965,687],[965,783],[1061,783],[1062,686]],w:3},
  {p:[[1104,686],[1104,862],[1095,952],[1095,1031]],w:4},
  {p:[[1046,809],[1030,839],[1008,849],[981,841],[968,812]],w:3},
  {p:[[710,817],[698,852],[699,932],[753,934],[801,889],[1080,889]],w:2.5},
  {p:[[1010,1046],[1010,866]],w:5},
  {p:[[691,963],[785,1005],[997,1020],[1494,1020]],w:4},
  {p:[[890,952],[1253,952],[1420,952]],w:4},
  {p:[[1140,689],[1176,780],[1150,844],[1173,952]],w:3.2},
  {p:[[1173,833],[1420,843],[1490,843]],w:4},
  {p:[[1266,836],[1266,1020]],w:3.5},
  {p:[[1412,718],[1412,1022]],w:4},
  {p:[[1231,735],[1407,735]],w:3},
  {p:[[1511,952],[1656,952],[1656,789]],w:4},
  {p:[[1663,1034],[1861,1034],[1860,801],[1684,801]],w:3.8},
  {p:[[1738,811],[1738,1033]],w:3.2},
  {p:[[1795,809],[1795,1032]],w:3.2},
  {p:[[1662,869],[1858,869]],w:3.2},
  {p:[[1663,935],[1859,935]],w:3.2}
 ];
 for(const r of roads)pathLine(r.p,r.w,r.c||'#f5f1df');
 pathLine([[544,747],[680,791]],6,'#f6edd6',1.2);
 pathLine([[640,648],[720,695]],5,'#efe9d8',1.2);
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
 if(p.kind==='library'){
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
 while(coords.length<330&&attempts++<22000){const x=183+rand()*1674,z=388+rand()*649;if(!inside(x,z,landBoundary)||inside(x,z,lakeBoundary)||inside(x,z,inlet))continue;if(occupied.some(b=>Math.abs(x-b.x)<b.w/2+6&&Math.abs(z-b.z)<b.d/2+6))continue;const p=point(x,z);if(coords.some(c=>c.p.distanceTo(p)<5.3))continue;coords.push({p,h:4+rand()*4,r:2.1+rand()*1.8,shade:rand()});}
 const trunks=new THREE.InstancedMesh(new THREE.CylinderGeometry(.35,.5,1,5),material('#ae9b77'),coords.length);
 const crowns=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),material('#7a9a6b'),coords.length);const dummy=new THREE.Object3D();
 coords.forEach((c,i)=>{dummy.position.copy(c.p);dummy.position.y=c.h*.4;dummy.scale.set(1,c.h*.8,1);dummy.updateMatrix();trunks.setMatrixAt(i,dummy.matrix);dummy.position.y=c.h*.75;dummy.scale.set(c.r,c.r*1.4,c.r);dummy.rotation.y=i;dummy.updateMatrix();crowns.setMatrixAt(i,dummy.matrix);crowns.setColorAt(i,new THREE.Color(c.shade>.88?'#b8ab70':c.shade>.5?'#87a471':'#6e9165'));});trunks.castShadow=true;crowns.castShadow=true;crowns.receiveShadow=true;scene.add(trunks,crowns);
}
function createLabels(){
 for(const p of places){const b=document.createElement('button');b.className='map-label';b.type='button';b.style.setProperty('--cat',categories[p.cat].color);b.innerHTML='<i class="label-dot"></i>'+ (p.short||p.name);b.setAttribute('aria-label','查看'+p.name);b.onclick=()=>selectPlace(p.id);$('labels').append(b);labelNodes.set(p.id,b);}
}
function updateLabels(){
 if(!sceneReady||!camera)return;const rects=[],w=sceneEl.clientWidth,h=sceneEl.clientHeight, matches=new Set(filteredPlaces().map(p=>p.id));
 const sorted=[...places].sort((a,b)=>((b.id===selectedId?100:0)+(b.priority||0))-((a.id===selectedId?100:0)+(a.priority||0)));
 for(const p of sorted){
   const b=labelNodes.get(p.id),active=p.id===selectedId;
   if(!active&&(!matches.has(p.id)||(camera.zoom<1.6&&activeCategory==='all'&&!searchQuery&&(p.priority||0)<5))){b.style.display='none';continue;}
   const pos=point(p.x,p.z,p.h+7).project(camera);const x=(pos.x*.5+.5)*w,y=(-pos.y*.5+.5)*h;const width=(p.short||p.name).length*10+28,height=29;
   const r={l:x-width/2-4,r:x+width/2+4,t:y-height-14,b:y+8};
   const crowded=rects.some(k=>r.l<k.r&&r.r>k.l&&r.t<k.b&&r.b>k.t);
   const visible=(pos.z>-1&&pos.z<1&&x>30&&x<w-25&&y>65&&y<h-60)&&(!crowded||active);
   b.style.display=visible?'flex':'none';b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));
   if(visible){b.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-100%)';rects.push(r);}
 }
 const origin=new THREE.Vector3(0,0,0).project(camera),north=new THREE.Vector3(40,0,0).project(camera);const angle=Math.atan2(north.x-origin.x,north.y-origin.y)*180/Math.PI;$('compass-arrow').style.transform='rotate('+angle+'deg)';
}
function flyTo(target,zoom,offset=null){
 if(!sceneReady)return;controls.autoRotate=false;syncRotateButton();
 const direction=offset||camera.position.clone().sub(controls.target);
 const to=target.clone().add(direction);
 if(reducedMotion){controls.target.copy(target);camera.position.copy(to);camera.zoom=zoom;camera.updateProjectionMatrix();controls.update();updateLabels();return;}
 animation={start:performance.now(),duration:1050,fromPos:camera.position.clone(),toPos:to,fromTarget:controls.target.clone(),toTarget:target.clone(),fromZoom:camera.zoom,toZoom:zoom};
}
function isMobile(){return window.innerWidth<=760;}
function defaultOffset(){return isMobile()?new THREE.Vector3(660,820,80):new THREE.Vector3(80,560,660);}
function topOffset(){return isMobile()?new THREE.Vector3(.1,850,.001):new THREE.Vector3(0,850,.1);}
function resetView(){
 if(!sceneReady)return;if(tourIndex>=0)stopTour();clearSelection();isTop=false;updateViewButtons();controls.maxPolarAngle=Math.PI/2.3;flyTo(point(1020,720),1,defaultOffset());$('view-state').textContent='自由探索';
}
function updateViewButtons(){$('view-3d').classList.toggle('active',!isTop);$('view-top').classList.toggle('active',isTop);$('view-3d').setAttribute('aria-pressed',String(!isTop));$('view-top').setAttribute('aria-pressed',String(isTop));}
$('view-top').onclick=()=>{if(!sceneReady)return;isTop=true;updateViewButtons();flyTo(controls.target,camera.zoom,topOffset());$('view-state').textContent='平面鸟瞰';};
$('view-3d').onclick=()=>{if(!sceneReady)return;isTop=false;updateViewButtons();flyTo(controls.target,camera.zoom,defaultOffset());$('view-state').textContent='自由探索';};
$('reset-view').onclick=resetView;
function zoomBy(factor){if(!sceneReady)return;animation=null;camera.zoom=THREE.MathUtils.clamp(camera.zoom*factor,.7,5);camera.updateProjectionMatrix();controls.update();updateLabels();}
$('zoom-in').onclick=()=>zoomBy(1.25);$('zoom-out').onclick=()=>zoomBy(.8);
function syncRotateButton(){if(!controls)return;$('rotate-button').setAttribute('aria-pressed',String(controls.autoRotate));$('rotate-button').setAttribute('aria-label',controls.autoRotate?'暂停自动旋转':'开启自动旋转');}
$('rotate-button').onclick=()=>{if(!sceneReady)return;animation=null;if(tourIndex>=0)stopTour();if(isTop){isTop=false;updateViewButtons();camera.position.copy(controls.target.clone().add(defaultOffset()));}controls.autoRotate=!controls.autoRotate;syncRotateButton();$('view-state').textContent=controls.autoRotate?'环绕校园':'自由探索';};
function resize(){if(!renderer)return;const w=sceneEl.clientWidth,h=sceneEl.clientHeight;if(!w||!h)return;const aspect=w/h,mobile=isMobile();const span=mobile?440:790;camera.left=-span/2;camera.right=span/2;camera.top=span/2/aspect;camera.bottom=-span/2/aspect;camera.updateProjectionMatrix();renderer.setSize(w,h);if(lastViewSize.mobile!==undefined&&lastViewSize.mobile!==mobile){animation=null;camera.position.copy(controls.target.clone().add(isTop?topOffset():defaultOffset()));controls.update();}lastViewSize={w,h,mobile};updateLabels();}
function onPick(e){
 if(!pointerStart||Math.hypot(e.clientX-pointerStart.x,e.clientY-pointerStart.y)>7||performance.now()-pointerStart.time>600)return;
 const r=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);
 const intersections=raycaster.intersectObjects(pickables,false);if(intersections.length){let obj=intersections[0].object;while(obj&&!obj.userData.placeId)obj=obj.parent;if(obj?.userData.placeId)selectPlace(obj.userData.placeId);}else if($('sidebar').classList.contains('open'))setMobileMenu(false);
 pointerStart=null;
}
function init(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.13;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;sceneEl.append(renderer.domElement);
 scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-400,400,300,-300,.1,4000);camera.position.copy(point(1020,720).add(defaultOffset()));
 controls=new OrbitControls(camera,renderer.domElement);controls.target.copy(point(1020,720));controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI/2.3;controls.minPolarAngle=.001;controls.minZoom=.7;controls.maxZoom=5;controls.zoomSpeed=.8;controls.rotateSpeed=.65;controls.panSpeed=.7;controls.autoRotateSpeed=.45;controls.screenSpacePanning=false;controls.listenToKeyEvents(sceneEl);controls.update();
 scene.add(new THREE.HemisphereLight('#fff9e8','#afc3b2',2.25));
 const sun=new THREE.DirectionalLight('#fff1da',2.8);sun.position.set(-180,340,-130);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-470,right:470,top:390,bottom:-390,near:1,far:1100});sun.shadow.bias=-.0002;sun.shadow.normalBias=.8;sun.shadow.radius=3;scene.add(sun);scene.add(new THREE.AmbientLight('#ffffff',.5));
 buildTerrain();for(const p of places)campusBuilding(p);addContextBuildings();buildTrees();
 selectionRing=new THREE.Mesh(new THREE.RingGeometry(.97,1,80),new THREE.MeshBasicMaterial({color:'#2c8769',transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));selectionRing.rotation.x=-Math.PI/2;selectionRing.visible=false;scene.add(selectionRing);
 selectionBeacon=new THREE.Mesh(new THREE.OctahedronGeometry(2.2,0),material('#d49a59',{emissive:'#d49a59',emissiveIntensity:.1}));selectionBeacon.visible=false;scene.add(selectionBeacon);
 createLabels();sceneReady=true;resize();renderList();$('loading').hidden=true;
 renderer.domElement.addEventListener('pointerdown',e=>{pointerStart={x:e.clientX,y:e.clientY,time:performance.now()};});renderer.domElement.addEventListener('pointerup',onPick);renderer.domElement.addEventListener('pointercancel',()=>pointerStart=null);
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();sceneReady=false;$('error-panel').hidden=false;});
 controls.addEventListener('start',()=>{animation=null;if(tourIndex>=0&&!tourPaused){tourPaused=true;clearTimeout(tourTimer);$('tour-pause').textContent='继续';$('tour-pause').setAttribute('aria-pressed','true');}controls.autoRotate=false;syncRotateButton();});
 controls.addEventListener('change',()=>{if(!animation){const polar=controls.getPolarAngle();if(isTop&&polar>.08){isTop=false;updateViewButtons();$('view-state').textContent='自由探索';}}});
 new ResizeObserver(resize).observe(sceneEl);
 if(selectedId)selectPlace(selectedId);
 requestAnimationFrame(frame);
}
function frame(now){
 requestAnimationFrame(frame);if(!sceneReady||document.hidden)return;if(now-lastFrame<23)return;lastFrame=now;frameCount++;
 if(animation){const a=animation;const t=Math.min(1,(now-a.start)/a.duration);const k=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;camera.position.lerpVectors(a.fromPos,a.toPos,k);controls.target.lerpVectors(a.fromTarget,a.toTarget,k);camera.zoom=a.fromZoom+(a.toZoom-a.fromZoom)*k;camera.updateProjectionMatrix();if(t>=1)animation=null;}
 controls.update();
 if(!reducedMotion){waterWaves.forEach(l=>l.material.opacity=.22+Math.sin(now*.0006+l.userData.phase)*.1);if(selectionBeacon.visible)selectionBeacon.rotation.y=now*.0008;selectionRing.material.opacity=.65+Math.sin(now*.002)*.18;}
 renderer.render(scene,camera);if(frameCount%2===0)updateLabels();
}
try{init();}catch(err){console.error('Campus scene could not initialize:',err);$('loading').hidden=true;$('error-panel').hidden=false;}
