import assert from 'node:assert/strict';
import {places,matchesQuery} from '../dist/data.js';
import {gates,roads,buildingParts,segmentProjection} from '../dist/map-data.js';
import {entranceEvidence,hasObservedEntrance} from '../dist/entrances.js';
import {findReferenceRoute} from '../dist/routing.js';
assert.equal(new Set(places.map(p=>p.id)).size,places.length,'地点 ID 必须唯一');
assert.equal(gates.length,7);
assert.equal(places.filter(p=>/^north-dorm-/.test(p.id)).length,9);
assert.equal(places.filter(p=>/^south-dorm-/.test(p.id)).length,27);
const onCampus=roads.filter(r=>!r.external);
const onRoad=point=>onCampus.some(r=>r.p.slice(1).some((b,i)=>segmentProjection(point,r.p[i],b).distance<.01));
let routes=0;
for(const start of gates)for(const dest of places.filter(p=>p.cat!=='gate'&&!['region','garden'].includes(p.kind))){
 const result=findReferenceRoute(start,dest);
 assert.ok(result,`${start.name} 到 ${dest.name} 应连通`);
 assert.ok(Math.hypot(result.points[0][0]-start.x,result.points[0][1]-start.z)<1,'起点应位于所选校门');
 for(let i=1;i<result.roadPointCount;i++){
  const a=result.points[i-1],b=result.points[i];
  for(let t=0;t<=1;t+=.1)assert.ok(onRoad([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]),'路径不得在路网之外抄近路');
 }
 if(hasObservedEntrance(dest)){
  assert.equal(result.endpointKind,'entrance');
  assert.deepEqual(result.points.at(-1),dest.entry.point,'终点必须到证据记录中的门厅，不应停在楼中心最近的路上');
  assert.deepEqual(result.points.slice(result.roadPointCount-1),dest.entry.approach,'末段只允许显式审核过的接近路线');
 }else{
  assert.notEqual(result.endpointKind,'entrance','没有实景定位的楼栋不能生成门口终点');
  assert.ok(onRoad(result.points.at(-1)),'非门厅路线停在路上');
 }
 assert.ok(result.approachGap<=120,'路线需接近目的地');routes++;
}
const example=findReferenceRoute(gates[0],places.find(p=>p.id==='teach-10'));
assert.equal(example.road,'腾飞路','10号楼须从已核对的门厅侧接近');
assert.equal(findReferenceRoute(gates[0],{x:10000,z:10000}),null,'远离校园的坐标应拒绝生成路线');
const side=places.find(p=>p.id==='teach-11'),sideRoute=findReferenceRoute(gates[0],side);
assert.equal(sideRoute.endpointKind,'side');assert.deepEqual(sideRoute.points.at(-1),[1344,686]);
assert.equal(side.entry.point,undefined,'文字仅确认方向，不能产生精确门位');
assert.equal(side.entry.approach,undefined,'不能把入口方向线索转成虚构的入楼通道');
assert.equal(findReferenceRoute(gates[0],places.find(p=>p.id==='teach-13')).endpointKind,'nearby');
for(const [id,e]of Object.entries(entranceEvidence)){
 assert.ok(e.sources.length&&e.checked&&e.evidence&&e.instruction,'新增入口必须有来源、核对日期与到达提示');
 for(const s of e.sources)assert.ok(/^https:\/\/(?:www|wfw)\.scuec\.edu\.cn\//.test(s.url),'证据链接必须来自学校官网');
 if(!e.approach)continue;
 assert.ok(onRoad(e.approach[0]),'门前通道起点必须接上已有道路');
 for(let i=1;i<e.approach.length;i++)for(let t=0;t<=1;t+=.025){
  const a=e.approach[i-1],b=e.approach[i],x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
  for(const blocks of Object.values(buildingParts))for(const [cx,cz,w,d]of blocks)assert.ok(!(Math.abs(x-cx)<w/2-.01&&Math.abs(z-cz)<d/2-.01),`${id} 的最后一段不得穿过已有楼翼`);
 }
 const p=places.find(p=>p.id===id);
 assert.equal(findReferenceRoute(gates[0],{...p,entry:{...e,roadId:'wrong-road'}}),null,'入口道路不匹配时应拒绝自动换边吸附');
 assert.equal(findReferenceRoute(gates[0],{...p,entry:{...e,point:[0,0]}}),null,'末段没有到门位时应拒绝路线');
}
console.log(`通过：${places.length} 个地点、7 个校门、36 栋学生公寓；${routes} 条路线连通，校内段沿路网。`);
console.log('通过：2 个实景门厅末段不穿楼；11号楼仅到北侧附近；未核实楼栋仍到道路；异常门位拒绝生成。');

for(const [query,id]of [['10号楼','teach-10'],['1号教学楼','teach-1'],['北3栋','north-dorm-3'],['北区宿舍3栋','north-dorm-3'],['南区5栋','south-dorm-5'],['南二门','gate-south-2']])assert.deepEqual(places.filter(p=>matchesQuery(p,query)).map(p=>p.id),[id],`精确查找：${query}`);
console.log('通过：教学楼、南北区宿舍与校门的常见搜索写法。');
