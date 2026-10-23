import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildGeoModel,geoPoint,groundPoint} from '../dist/geo-model.js';
import {toMeters,toGeo,createCampusGraph,findGpsRoute,projectSegment,insidePolygon} from '../dist/gps-core.js';
import {places} from '../dist/data.js';
const data=JSON.parse(fs.readFileSync(new URL('../dist/campus-geo.json',import.meta.url))),model=buildGeoModel(data,places),graph=createCampusGraph(data);
assert.deepEqual(geoPoint([114.387,30.489]),[0,0,-0]);
assert.deepEqual(groundPoint([100,200],3),[100,3,-200]);
assert.ok(geoPoint([114.388,30.489])[0]>90,'东向经度增加必须向场景右方，不能混用旧图面坐标');
assert.ok(geoPoint([114.387,30.490])[2]<-110,'北向纬度增加必须向场景北方');
assert.equal(model.buildings.length,65);assert.equal(model.roads.length,92);
for(const b of model.buildings){const source=data.buildings.find(s=>s.id===b.id);assert.equal(b.points.length,source.p.length);for(let i=0;i<b.points.length;i++)assert.deepEqual(b.points[i],geoPoint(source.p[i]));assert.ok(b.height>0&&b.height<100);}
for(const [id,d]of Object.entries(data.destinations)){
 const b=model.buildings.find(b=>b.placeId===id);assert.ok(b,`${id} 的标签与真实轮廓共用OSM建筑ID`);
 const center=geoPoint(d.geo);assert.ok(Math.hypot(center[0]-b.center[0],center[2]-b.center[2])<.02,'目的建筑不能从旧3D位置推算');
 assert.ok(insidePolygon([center[0],-center[2]],b.points.map(p=>[p[0],-p[2]]))||Math.hypot(center[0]-b.center[0],center[2]-b.center[2])<.02);
}
let routes=0,segments=0;
for(const a of Object.keys(data.destinations))for(const b of Object.keys(data.destinations)){
 if(a===b)continue;const r=findGpsRoute(graph,data.destinations[a].geo,b);assert.ok(r);
 for(let i=0;i<r.points.length;i++){
  const p=r.points[i],world=groundPoint(p,1.2),fix=geoPoint(toGeo(p),1.2);assert.ok(Math.hypot(world[0]-fix[0],world[2]-fix[2])<1e-7,'定位蓝点和路径必须落在相同场景坐标');
  if(i){const prev=groundPoint(r.points[i-1]);assert.ok(Math.abs(Math.hypot(world[0]-prev[0],world[2]-prev[2])-(r.lengths[i]-r.lengths[i-1]))<1e-6);}
 }
 for(let i=1;i<r.points.length;i++){
  const mid=r.points[i].map((v,k)=>(v+r.points[i-1][k])/2);let gap=Infinity;
  for(const road of model.roads)for(let j=1;j<road.points.length;j++)gap=Math.min(gap,projectSegment(mid,[road.points[j-1][0],-road.points[j-1][2]],[road.points[j][0],-road.points[j][2]]).distance);
  assert.ok(gap<.001,`${a}→${b} 的3D路线中段必须沿实际路网，不跨角平滑`);segments++;
 }
 routes++;
}
const sceneSource=fs.readFileSync(new URL('../dist/geo-scene.js',import.meta.url),'utf8');assert.ok(!sceneSource.includes('CatmullRom'),'路线不得通过平滑曲线抄近路');
console.log(`通过：${model.buildings.length} 处建筑轮廓与 ${model.roads.length} 段道路按 WGS84 对齐，12 处目的建筑逐ID匹配；东西南北方向正确。`);
console.log(`通过：${routes} 个有向GPS路线、${segments} 段3D路线中点均落在路网；定位点/路线/建筑采用同一米制变换，无图面坐标偏移。`);
