import assert from 'node:assert/strict';
import {places} from '../dist/data.js';
import {roads,segmentProjection} from '../dist/map-data.js';
import {hasObservedEntrance} from '../dist/entrances.js';
import {findReferenceRoute,canRoutePlace,turnAt,buildInstructions} from '../dist/routing.js';
import {createFavorites,FAVORITES_KEY} from '../dist/favorites.js';
const routable=places.filter(canRoutePlace),get=id=>places.find(p=>p.id===id);
assert.equal(routable.length,76);
const campus=roads.filter(r=>!r.external),checkedSegments=new Set();
const onRoad=p=>campus.some(r=>r.p.slice(1).some((q,i)=>segmentProjection(p,r.p[i],q).distance<.01));
let count=0;
for(const start of routable)for(const dest of routable){
 if(start.id===dest.id){assert.equal(findReferenceRoute(start,dest),null);continue;}
 const r=findReferenceRoute(start,dest);assert.ok(r,`${start.name} → ${dest.name}`);
 assert.equal(r.legs.length,r.points.length-1);assert.ok(r.drawingLength>=0&&Number.isFinite(r.drawingLength));
 assert.ok(r.originGap<=120&&r.approachGap<=120);
 assert.ok(r.points.every(p=>p.length===2&&p.every(Number.isFinite)));
 for(let i=0;i<r.legs.length;i++){
  const a=r.points[i],b=r.points[i+1];assert.ok(Math.hypot(b[0]-a[0],b[1]-a[1])>.0001,'不能生成零长度路段');
  const isRoad=i>=r.roadStartIndex&&i<r.roadEndIndex;assert.equal(r.legs[i].kind,isRoad?'road':'approach');
  if(!isRoad)continue;
  const key=JSON.stringify([a,b]);if(checkedSegments.has(key))continue;checkedSegments.add(key);
  for(let t=0;t<=1;t+=.1)assert.ok(onRoad([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]),'任意起终点的校内段不得脱离路网');
 }
 for(const [p,origin]of [[start,true],[dest,false]]){
  const endpoint=origin?r.points[0]:r.points.at(-1),kind=origin?r.originKind:r.endpointKind;
  if(hasObservedEntrance(p)){
   assert.equal(kind,'entrance');assert.deepEqual(endpoint,p.entry.point);
   assert.deepEqual(origin?r.points.slice(0,r.roadStartIndex+1):r.points.slice(r.roadEndIndex),origin?[...p.entry.approach].reverse():p.entry.approach,'门厅接近通道需要双向一致');
  }else{
   assert.ok(onRoad(endpoint));assert.notEqual(kind,'entrance');
   if(p.entry.status==='side-confirmed')assert.deepEqual(endpoint,p.entry.nearby);
  }
 }
 assert.equal(r.instructions.at(-1).kind,'arrive');assert.equal(r.instructions.at(-1).pointIndex,r.points.length-1);
 assert.ok(r.instructions.every((s,i)=>s.title&&s.detail&&s.pointIndex>=0&&s.pointIndex<r.points.length&&(!i||s.pointIndex>r.instructions[i-1].pointIndex)));
 count++;
}
assert.equal(findReferenceRoute({x:10000,z:10000},get('gate')),null);
assert.equal(findReferenceRoute(get('north-dorm'),get('gate')),null);
assert.equal(findReferenceRoute(undefined,get('gate')),null);
const ten=get('teach-10'),fifteen=get('teach-15');
assert.equal(findReferenceRoute({...ten,entry:{...ten.entry,roadId:'wrong-road'}},get('gate')),null);
assert.equal(findReferenceRoute({...ten,entry:{...ten.entry,point:[NaN,1]}},get('gate')),null);
const outward=findReferenceRoute(ten,fifteen),returning=findReferenceRoute(fifteen,ten);
assert.deepEqual(outward.points,[...returning.points].reverse());assert.equal(outward.drawingLength,returning.drawingLength);
const N=[1,0],E=[0,1],S=[-1,0],W=[0,-1];
for(const [incoming,right,left]of [[N,E,W],[E,S,N],[S,W,E],[W,N,S]]){
 assert.equal(turnAt(incoming,right),'right');assert.equal(turnAt(incoming,left),'left');
 assert.equal(turnAt(incoming,incoming),'straight');assert.equal(turnAt(incoming,incoming.map(v=>-v)),'uturn');
 assert.equal(turnAt(right.map(v=>-v),incoming.map(v=>-v)),'left','反向走时必须翻转左右转');
}
const fixture=buildInstructions([[0,0],[10,0],[10,10],[20,10]],['a','b','c'].map(id=>({id,name:id,kind:'road'})),'起点','终点',{});
assert.deepEqual(fixture.map(s=>s.kind),['start','right','left','arrive']);assert.match(fixture[0].title,/向北出发/);
assert.equal(buildInstructions([[0,0]],[],'起点','终点',{}).length,1,'共用道路落点不应制造转弯');
const data=new Map(),storage={getItem:key=>data.get(key)??null,setItem:(key,v)=>data.set(key,v)};
let fav=createFavorites(routable.map(p=>p.id),storage);assert.deepEqual(fav.list(),[]);
assert.equal(fav.toggle('south-dorm-5').persistent,true);fav.toggle('teach-10');
fav=createFavorites(routable.map(p=>p.id),storage);assert.deepEqual(fav.list(),['south-dorm-5','teach-10'],'重新载入后收藏保留');
fav.toggle('teach-10');assert.deepEqual(fav.list(),['south-dorm-5']);
fav.toggle('not-a-place');assert.deepEqual(fav.list(),['south-dorm-5']);
data.set(FAVORITES_KEY,'["gate","gate","deleted",1]');fav.reload();assert.deepEqual(fav.list(),['gate']);
data.set(FAVORITES_KEY,'invalid json');assert.doesNotThrow(()=>fav.reload());fav.toggle('teach-10');assert.equal(fav.persistent,true,'损坏记录能通过新收藏恢复');
const blocked=createFavorites(['gate'],{getItem(){throw Error('SecurityError');},setItem(){throw Error('QuotaExceededError');}});
assert.equal(blocked.toggle('gate').persistent,false);assert.ok(blocked.has('gate'),'禁用存储时本次会话仍可收藏');
console.log(`通过：${routable.length} 个起终点、${count} 个有向组合；${checkedSegments.size} 段路线采样沿路网；正反向门厅通道一致。`);
console.log('通过：四个方位的左右转、反向提示、同点与异常数据处理；收藏重载、移除、去重、损坏及存储禁用。');
