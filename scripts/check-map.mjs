import assert from 'node:assert/strict';
import {places,matchesQuery} from '../dist/data.js';
import {gates,roads,segmentProjection} from '../dist/map-data.js';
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
 for(let i=1;i<result.points.length;i++){
  const a=result.points[i-1],b=result.points[i];
  for(let t=0;t<=1;t+=.1)assert.ok(onRoad([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]),'路径不得在路网之外抄近路');
 }
 assert.ok(result.approachGap<=120,'终点应为楼旁道路');routes++;
}
const example=findReferenceRoute(gates[0],places.find(p=>p.id==='teach-10'));
assert.deepEqual(example.steps,['团结路','林荫路','奋进路','展翼路']);
assert.equal(findReferenceRoute(gates[0],{x:10000,z:10000}),null,'远离校园的坐标应拒绝生成路线');
console.log(`通过：${places.length} 个地点、7 个校门、36 栋学生公寓；${routes} 条参考路线连通且始终沿路网。`);

for(const [query,id]of [['10号楼','teach-10'],['1号教学楼','teach-1'],['北3栋','north-dorm-3'],['北区宿舍3栋','north-dorm-3'],['南区5栋','south-dorm-5'],['南二门','gate-south-2']])assert.deepEqual(places.filter(p=>matchesQuery(p,query)).map(p=>p.id),[id],`精确查找：${query}`);
console.log('通过：教学楼、南北区宿舍与校门的常见搜索写法。');
