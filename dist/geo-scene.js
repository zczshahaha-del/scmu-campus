import * as THREE from './assets/three.module.js';
import {OrbitControls} from './assets/OrbitControls.js';
import {buildGeoModel,groundPoint} from './geo-model.js?v=20261023-geo3d1';
import {projectSegment} from './gps-core.js?v=20261023-geo3d1';

export function createGeoScene({host,data,places,onInteraction,onDestination,onUnavailable}){
 const model=buildGeoModel(data,places),scene=new THREE.Scene();
 host.dataset.coordinates='WGS84';host.dataset.buildings=String(model.buildings.length);host.dataset.roads=String(model.roads.length);
 scene.background=new THREE.Color('#e8efdf');
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.domElement.setAttribute('aria-label','真实坐标3D校园地图：单指平移，双指缩放，可切换旋转和2D俯视');
 host.append(renderer.domElement);
 const labels=document.createElement('div');labels.className='geo-labels';host.append(labels);
 const camera=new THREE.OrthographicCamera(-400,400,300,-300,.1,6000);
 const controls=new OrbitControls(camera,renderer.domElement);
 controls.enableDamping=true;controls.dampingFactor=.12;controls.screenSpacePanning=false;
 controls.maxPolarAngle=Math.PI/2.8;controls.minPolarAngle=.001;controls.enableRotate=false;
 controls.mouseButtons.LEFT=THREE.MOUSE.PAN;controls.touches.ONE=THREE.TOUCH.PAN;controls.zoomSpeed=1.15;
 controls.mouseButtons.RIGHT=THREE.MOUSE.ROTATE;
 scene.add(new THREE.HemisphereLight('#fffef4','#98aa91',2.1));
 const sun=new THREE.DirectionalLight('#fff8e6',2);sun.position.set(-400,900,450);scene.add(sun);
 const buildings=new THREE.Group(),routeGroup=new THREE.Group();scene.add(buildings,routeGroup);
 const meshes=[],labelItems=[],routeWidths=[];
 let mode='3d',yaw=0,rotating=false,active=false,frame=0,last=0,width=800,height=600,route=null,position=null,selected=null,followPoint=null;
 const mat=(color,opts={})=>new THREE.MeshStandardMaterial({color,roughness:.95,...opts});
 const flat=(points,color,y=0,depth=0,parent=scene)=>{
  const shape=new THREE.Shape();points.forEach((p,i)=>i?shape.lineTo(p[0],-p[2]):shape.moveTo(p[0],-p[2]));shape.closePath();
  const geometry=depth?new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false}):new THREE.ShapeGeometry(shape);geometry.rotateX(-Math.PI/2);
  const mesh=new THREE.Mesh(geometry,mat(color));mesh.position.y=y;parent.add(mesh);return mesh;
 };
 flat(model.boundary,'#d5e2c5',-.2);
 for(const land of model.land)flat(land.points,land.kind==='water'?'#91c5cd':'#b7cda2',land.kind==='water'?.04:.03);
 const addSegment=(parent,a,b,color,w,y,overlay=false)=>{
  const length=Math.hypot(b[0]-a[0],b[2]-a[2]);if(length<.01)return;
  const m=new THREE.Mesh(new THREE.BoxGeometry(1,.12,length),overlay?new THREE.MeshBasicMaterial({color,depthTest:false}):mat(color));
  m.position.set((a[0]+b[0])/2,y,(a[2]+b[2])/2);m.rotation.y=Math.atan2(b[0]-a[0],b[2]-a[2]);m.scale.x=w;m.renderOrder=overlay?30:1;parent.add(m);return m;
 };
 for(const road of model.roads)for(let i=1;i<road.points.length;i++){
  addSegment(scene,road.points[i-1],road.points[i],'#b8c1b1',road.width+2,.18);
  addSegment(scene,road.points[i-1],road.points[i],'#f5f3e8',road.width,.3);
 }
 function label(text,point,kind,placeId){
  const el=document.createElement(placeId?'button':'span');el.className='geo-label geo-'+kind;el.textContent=text;
  if(placeId){el.type='button';el.setAttribute('aria-label','在地图上选择'+text);el.onclick=()=>onDestination(placeId);}
  labels.append(el);labelItems.push({el,point,kind,placeId});return el;
 }
 for(const b of model.buildings){
  const mesh=flat(b.points,b.color,.45,b.height,buildings);mesh.userData.placeId=b.placeId;mesh.userData.baseColor=b.color;meshes.push(mesh);
  // A roof edge makes the true footprint visible without inventing facade details.
  const edge=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),new THREE.LineBasicMaterial({color:'#62858e',transparent:true,opacity:.48}));mesh.add(edge);
  if(b.name)label(b.name,[b.center[0],b.height+2,b.center[2]],'building',b.placeId);
 }
 const roadLabels=[];
 for(const road of model.roads){if(road.unnamed)continue;const p=road.points[Math.floor(road.points.length/2)];if(roadLabels.some(q=>Math.hypot(q[0]-p[0],q[2]-p[2])<55))continue;roadLabels.push(p);label(road.name,[p[0],.6,p[2]],'road');}
 const marker=new THREE.Group();marker.visible=false;scene.add(marker);
 const accuracy=new THREE.Mesh(new THREE.CircleGeometry(1,64),new THREE.MeshBasicMaterial({color:'#318df0',transparent:true,opacity:.16,depthWrite:false,side:THREE.DoubleSide}));accuracy.rotation.x=-Math.PI/2;accuracy.position.y=.65;marker.add(accuracy);
 const ring=new THREE.Mesh(new THREE.RingGeometry(.96,1,64),new THREE.MeshBasicMaterial({color:'#318df0',transparent:true,opacity:.55,depthWrite:false,side:THREE.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.y=.7;marker.add(ring);
 const dotCanvas=document.createElement('canvas');dotCanvas.width=64;dotCanvas.height=64;const ctx=dotCanvas.getContext('2d');ctx.fillStyle='white';ctx.beginPath();ctx.arc(32,32,29,0,Math.PI*2);ctx.fill();ctx.fillStyle='#237de1';ctx.beginPath();ctx.arc(32,32,21,0,Math.PI*2);ctx.fill();
 const dot=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(dotCanvas),depthTest:false}));dot.renderOrder=60;dot.position.y=2;marker.add(dot);
 const me=label('● 我在这里',[0,2,0],'me');me.hidden=true;
 const turnLabel=label('',[0,1,0],'turn');turnLabel.hidden=true;
 const connector=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({color:'#3589db',dashSize:3,gapSize:3,depthTest:false}));connector.renderOrder=31;scene.add(connector);
 const endLabel=label('终点 · 楼旁道路',[0,2,0],'end');endLabel.hidden=true;
 const disposeGroup=group=>{while(group.children.length){const child=group.children[0];group.remove(child);child.traverse(o=>{o.geometry?.dispose();if(o.material)Array.isArray(o.material)?o.material.forEach(m=>m.dispose()):o.material.dispose();});}};
 const unit=()=>((camera.right-camera.left)/camera.zoom)/width;
 function cameraOffset(){return mode==='2d'?new THREE.Vector3(0,1800,.001):new THREE.Vector3(Math.sin(yaw)*1100,1250,Math.cos(yaw)*1100);}
 function orient(){camera.position.copy(controls.target.clone().add(cameraOffset()));controls.update();}
 function safeCenter(){return {x:(width-48)/2,y:height*.54+10};}
 function placeCenter(point){
  const center=new THREE.Vector3(...groundPoint(point));controls.target.copy(center);orient();camera.updateMatrixWorld();
  const p=safeCenter(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(p.x/width*2-1,1-p.y/height*2),camera);
  const hit=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());
  if(hit){const delta=center.clone().sub(hit);controls.target.add(delta);camera.position.add(delta);controls.update();}
 }
 function setWidth(w){camera.zoom=width/Math.max(45,Math.min(3300,w));camera.updateProjectionMatrix();controls.update();}
 function fit(points){
  followPoint=null;if(!points.length)return;const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),center=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
  controls.target.set(...groundPoint(center));orient();camera.updateMatrixWorld();
  const projected=points.map(p=>new THREE.Vector3(...groundPoint(p)).project(camera)),px=projected.map(p=>p.x),py=projected.map(p=>p.y);
  const availableW=Math.max(80,width-108),availableH=Math.max(75,height-150);
  const current=(camera.right-camera.left)/camera.zoom,scale=Math.max((Math.max(...px)-Math.min(...px))*width/2/availableW,(Math.max(...py)-Math.min(...py))*height/2/availableH,.06);
  setWidth(current*scale*1.18);placeCenter(center);render();
 }
 function updateConnector(){
  connector.visible=false;if(!position||!route)return;let nearest;
  for(let i=1;i<route.points.length;i++){const p=projectSegment(position.point,route.points[i-1],route.points[i]);if(!nearest||p.distance<nearest.distance)nearest=p;}
  if(nearest&&nearest.distance>3&&nearest.distance<=65){connector.geometry.dispose();connector.geometry=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...groundPoint(position.point,1.1)),new THREE.Vector3(...groundPoint(nearest.point,1.1))]);connector.computeLineDistances();connector.visible=true;}
 }
 function setPosition(fix,quality='good'){
  position=fix;marker.visible=!!fix;me.hidden=!fix;if(!fix){connector.visible=false;render();return;}
  marker.position.set(...groundPoint(fix.point));accuracy.scale.setScalar(Math.max(2,fix.accuracy));ring.scale.setScalar(Math.max(2,fix.accuracy));dot.material.color.set(quality==='weak'?'#f6ba5b':'#ffffff');marker.userData.quality=quality;dot.material.opacity=quality==='stale'?.4:1;
  const item=labelItems.find(l=>l.el===me);item.point=groundPoint(fix.point,2);updateConnector();render();
 }
 function setRoute(next){
  route=next;disposeGroup(routeGroup);routeWidths.length=0;endLabel.hidden=!next;setTurn(null);
  if(next){
   for(let i=1;i<next.points.length;i++)for(const [color,w,y]of [['#fffef3',7,1],['#eb673c',4,1.2]]){
    const order=color==='#fffef3'?28:29,mesh=addSegment(routeGroup,groundPoint(next.points[i-1]),groundPoint(next.points[i]),color,w,y,true);if(mesh){mesh.renderOrder=order;routeWidths.push({mesh,pixels:w});}
    const join=new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.12,12),new THREE.MeshBasicMaterial({color,depthTest:false}));join.position.set(...groundPoint(next.points[i],y));join.renderOrder=order;routeGroup.add(join);routeWidths.push({mesh:join,pixels:w,round:true,joint:true});
   }
   for(const [index,p]of [[0,next.points[0]],[1,next.points.at(-1)]]){const mesh=new THREE.Mesh(new THREE.CylinderGeometry(1,1,.4,24),new THREE.MeshBasicMaterial({color:index?'#e95d36':'#27815b',depthTest:false}));mesh.position.set(...groundPoint(p,1.5));mesh.renderOrder=40;routeGroup.add(mesh);routeWidths.push({mesh,pixels:7,round:true});}
   labelItems.find(l=>l.el===endLabel).point=groundPoint(next.points.at(-1),2);
  }
  updateConnector();render();
 }
 function setTurn(step){turnLabel.hidden=!step;if(step){turnLabel.textContent=step.symbol+' 路口';labelItems.find(l=>l.el===turnLabel).point=groundPoint(step.point,2);}render();}
 function choose(id){selected=id;for(const mesh of meshes)mesh.material.color.set(mesh.userData.placeId===id?'#87b68d':mesh.userData.baseColor);render();}
 let renderPending=false;
 function render(){
  if(!active||renderPending||document.hidden)return;
  renderPending=true;
  requestAnimationFrame(()=>{renderPending=false;if(active&&!document.hidden)paint();});
 }
 function paint(){
  const u=unit();dot.scale.set(20*u,20*u,1);
  for(const {mesh,pixels,round,joint}of routeWidths){if(round)mesh.scale.set(joint?Math.max(2.5,pixels*u):pixels*u,1,joint?Math.max(2.5,pixels*u):pixels*u);else mesh.scale.x=Math.max(2.5,pixels*u);}
  renderer.render(scene,camera);const occupied=[],reserved=[...host.parentElement.querySelectorAll('.walk-top,.walk-tools,.walk-credit')].filter(el=>!el.hidden).map(el=>{const a=el.getBoundingClientRect(),h=host.getBoundingClientRect();return {l:a.left-h.left,r:a.right-h.left,t:a.top-h.top,b:a.bottom-h.top};});
  const priority={me:5,turn:4,end:3,building:2,road:0},visibleRoads=new Set();
  for(const l of [...labelItems].sort((a,b)=>Number(b.placeId===selected)-Number(a.placeId===selected)||priority[b.kind]-priority[a.kind])){
   if(l.el.hidden){l.el.style.display='none';continue;}const p=new THREE.Vector3(...l.point);if(mode==='2d'&&l.kind==='building')p.y=.8;p.project(camera);const x=(p.x*.5+.5)*width,y=(-p.y*.5+.5)*height+(l.kind==='turn'?30:0);
   const w=l.el.textContent.length*(l.kind==='road'?10:12)+20,h=l.kind==='road'?20:29,r={l:x-w/2,r:x+w/2,t:y-h,b:y};
   const collides=occupied.some(b=>r.l<b.r&&r.r>b.l&&r.t<b.b&&r.b>b.t),covered=reserved.some(b=>r.l<b.r&&r.r>b.l&&r.t<b.b&&r.b>b.t);
   const show=!(l.kind==='road'&&visibleRoads.has(l.el.textContent))&&p.z>-1&&p.z<1&&r.l>3&&r.r<width-3&&r.t>3&&r.b<height-8&&!covered&&(!collides||l.kind==='me'||l.kind==='turn');
   l.el.style.display=show?'block':'none';l.el.classList.toggle('selected',l.placeId===selected);if(show){if(l.kind==='road')visibleRoads.add(l.el.textContent);l.el.style.transform=`translate(${x}px,${y-12}px) translate(-50%,-100%)`;occupied.push(r);}
  }
 }
 function resize(){const r=host.getBoundingClientRect();if(!r.width||!r.height)return;const previous=(camera.right-camera.left)/camera.zoom;width=r.width;height=r.height;camera.left=-width/2;camera.right=width/2;camera.top=height/2;camera.bottom=-height/2;controls.minZoom=width/3300;controls.maxZoom=width/45;setWidth(previous);renderer.setSize(width,height);if(followPoint)placeCenter(followPoint);render();}
 const observer=new ResizeObserver(resize);observer.observe(host);
 controls.addEventListener('start',()=>{followPoint=null;onInteraction();});controls.addEventListener('change',render);
 let down;const activePointers=new Set();
 renderer.domElement.addEventListener('pointerdown',e=>{activePointers.add(e.pointerId);down=activePointers.size===1?{x:e.clientX,y:e.clientY,time:performance.now()}:null;});
 renderer.domElement.addEventListener('pointercancel',e=>{activePointers.delete(e.pointerId);down=null;});
 renderer.domElement.addEventListener('pointerup',e=>{
  activePointers.delete(e.pointerId);
  if(!down||Math.hypot(e.clientX-down.x,e.clientY-down.y)>7||performance.now()-down.time>600)return;
  const r=renderer.domElement.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
  const hit=ray.intersectObjects(meshes,false)[0];if(hit?.object.userData.placeId)onDestination(hit.object.userData.placeId);down=null;
 });
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();active=false;cancelAnimationFrame(frame);onUnavailable();});
 function loop(now){if(!active)return;frame=requestAnimationFrame(loop);if(now-last<32||document.hidden)return;last=now;controls.update();}
 resize();orient();
 return {
  fit,choose,setRoute,setPosition,setTurn,refresh:render,
  activate(){if(active)return;active=true;resize();frame=requestAnimationFrame(loop);render();},
  deactivate(){active=false;cancelAnimationFrame(frame);},
  follow(point){followPoint=point;if(mode==='3d'){const offset=camera.position.clone().sub(controls.target);yaw=Math.atan2(offset.x,offset.z);}setWidth(Math.min(320,Math.max(190,(camera.right-camera.left)/camera.zoom)));placeCenter(point);render();},
  zoom(factor){followPoint=null;setWidth((camera.right-camera.left)/camera.zoom*factor);render();},
  setMode(next){if(mode==='3d'){const offset=camera.position.clone().sub(controls.target);yaw=Math.atan2(offset.x,offset.z);}mode=next;host.dataset.view=mode;renderer.domElement.setAttribute('aria-label',mode==='3d'?'真实坐标3D校园地图：单指平移，双指缩放，可切换旋转':'真实坐标2D校园俯视地图：单指平移，双指缩放');buildings.scale.y=mode==='2d'?.015:1;controls.enableRotate=rotating&&mode==='3d';orient();render();},
  setRotating(on){rotating=on;controls.enableRotate=on&&mode==='3d';controls.mouseButtons.LEFT=on?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;controls.touches.ONE=on?THREE.TOUCH.ROTATE:THREE.TOUCH.PAN;},
  rotate(){const offset=camera.position.clone().sub(controls.target);yaw=Math.atan2(offset.x,offset.z)+Math.PI/4;orient();render();},
  get mode(){return mode;},
  // Exposed read-only for local regression checks and accessible diagnostics.
  get stats(){return {buildings:model.buildings.length,roads:model.roads.length,coordinateSystem:'WGS84',mode};}
 };
}
