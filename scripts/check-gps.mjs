import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCampusGraph,findGpsRoute,toGeo,toMeters,validateFix,GpsNavigator,LocationSession,insidePolygon} from '../dist/gps-core.js';
const data=JSON.parse(fs.readFileSync(new URL('../dist/campus-geo.json',import.meta.url))),graph=createCampusGraph(data),ids=Object.keys(data.destinations);
assert.equal(ids.length,12);assert.ok(data.metadata.coordinateSystem==='WGS84'&&data.metadata.license==='ODbL-1.0');
for(const geo of [[114.387,30.489],[114.39,30.495]]){const roundtrip=toGeo(toMeters(geo));assert.ok(Math.hypot(roundtrip[0]-geo[0],roundtrip[1]-geo[1])<1e-10);}
let routes=0;
for(const a of ids)for(const b of ids){if(a===b)continue;const r=findGpsRoute(graph,data.destinations[a].geo,b);assert.ok(r,`${a}→${b}`);assert.ok(r.total>0&&r.endGap<120);assert.equal(r.legs.length,r.points.length-1);assert.ok(r.points.every(p=>p.every(Number.isFinite)));assert.equal(r.steps.at(-1).kind,'arrive');for(let i=1;i<r.points.length;i++)assert.ok(r.lengths[i]>r.lengths[i-1]);routes++;}
assert.equal(findGpsRoute(graph,[0,0],'library'),null);assert.equal(findGpsRoute(graph,[114.387,30.489],'south-dorm-5'),null,'未匹配宿舍不得推断GPS目的地');
const geo=p=>toGeo(p),road=(id,name,points)=>({id,name,p:points.map(([node,x,y])=>[node,...geo([x,y])])});
const synthetic={boundary:[[-20,-20],[140,-20],[140,140],[-20,140],[-20,-20]].map(geo),roads:[road('east','甲路',[[1,0,0],[2,100,0]]),road('north','乙路',[[2,100,0],[3,100,100]])],destinations:{a:{geo:geo([0,0])},b:{geo:geo([100,100])}}};
const sg=createCampusGraph(synthetic),forward=findGpsRoute(sg,synthetic.destinations.a.geo,'b'),reverse=findGpsRoute(sg,synthetic.destinations.b.geo,'a');
assert.deepEqual(forward.steps.map(s=>s.kind),['start','left','arrive']);assert.deepEqual(reverse.steps.map(s=>s.kind),['start','right','arrive']);
const route={points:[[0,0],[100,0],[100,100],[200,100]],legs:[{name:'甲路'},{name:'乙路'},{name:'丙路'}],lengths:[0,100,200,300],steps:[{kind:'start',progress:0,title:'沿甲路出发'},{kind:'left',progress:100,title:'左转进入乙路'},{kind:'right',progress:200,title:'右转进入丙路'},{kind:'arrive',progress:300,title:'到达附近道路'}],total:300};
let time=1000000;
const fix=(p,{accuracy=4,age=0,timestamp=time}={})=>{const [longitude,latitude]=geo(p);return {coords:{longitude,latitude,accuracy},timestamp:timestamp-age};};
const nav=new GpsNavigator(route);let state;
const announcements=[];
for(const p of [...Array.from({length:51},(_,i)=>[i*2,0]),...Array.from({length:50},(_,i)=>[100,(i+1)*2]),...Array.from({length:50},(_,i)=>[100+(i+1)*2,100])]){
 time+=2000;state=nav.update(fix(p),time);if(state.announcement)announcements.push(state.announcement);
 if(p[0]===80&&p[1]===0){assert.equal(state.status,'approaching');assert.equal(state.stepIndex,1);}
 if(p[0]===100&&p[1]===14)assert.equal(state.stepIndex,2,'经过第一个路口后自动提示下一个路口');
}
assert.equal(state.status,'arrived');assert.equal(announcements.filter(t=>t.includes('左转')).length,1,'同一路口不得重复播报');assert.equal(announcements.filter(t=>t.includes('右转')).length,1);
const atDestination=new GpsNavigator({points:[[0,0]],legs:[],lengths:[0],steps:[{kind:'arrive',progress:0,title:'到达附近道路'}],total:0});
time+=2000;assert.equal(atDestination.update(fix([0,0]),time).status,'verifying');time+=2000;assert.equal(atDestination.update(fix([0,0]),time).status,'arrived');
// Phones can report several fixes within a second. Confirmation must still advance.
for (const sampledRoute of [route, atDestination.route]) {
 const rapid = new GpsNavigator(sampledRoute);
 const point = [0,0];
 for(let i=0;i<4;i++){time+=500;state=rapid.update(fix(point),time);}
 assert.equal(state.status,sampledRoute===route?'tracking':'arrived','连续半秒定位必须能确认');
 time+=500;rapid.update(fix(point,{accuracy:80}),time);
 time+=500;assert.equal(rapid.update(fix(point),time).status,'verifying','恢复后重新确认');
 time+=500;assert.equal(rapid.update(fix(point),time).status,'verifying');
 time+=500;assert.notEqual(rapid.update(fix(point),time).status,'verifying');
}
const uncertainTurn=new GpsNavigator(route);
time+=2000;uncertainTurn.update(fix([90,0],{accuracy:20}),time);time+=2000;uncertainTurn.update(fix([95,0],{accuracy:20}),time);time+=2000;assert.equal(uncertainTurn.update(fix([100,19],{accuracy:20}),time).stepIndex,1,'在定位误差范围内不提前越过路口步骤');
const cautious=new GpsNavigator(route);
time+=2000;cautious.update(fix([0,0]),time);time+=2000;cautious.update(fix([4,0]),time);const before=cautious.progress;
time+=2000;assert.equal(cautious.update(fix([90,0],{accuracy:60}),time).status,'weak');assert.equal(cautious.progress,before);
time+=2000;assert.equal(cautious.update(fix([90,0],{age:11000}),time).status,'stale');assert.equal(cautious.progress,before);
time+=2000;assert.equal(cautious.update(fix([400,200]),time).status,'jump');assert.equal(cautious.progress,before);
const lost=new GpsNavigator(route);time+=2000;lost.update(fix([0,70]),time);time+=2000;assert.equal(lost.update(fix([1,70]),time).status,'offroute');assert.equal(lost.progress,0);
assert.equal(validateFix({coords:{latitude:NaN,longitude:114,accuracy:2},timestamp:time},time).status,'invalid');assert.equal(validateFix(fix([0,0],{timestamp:time+4000}),time).status,'stale');
const ambiguousRoute={points:[[0,0],[100,0],[100,100],[0,100],[0,8],[100,8]],lengths:[0,100,200,300,392,492],legs:Array.from({length:5},()=>({name:'通道'})),steps:[{kind:'start',progress:0},{kind:'arrive',progress:492}],total:492};
time+=2000;assert.equal(new GpsNavigator(ambiguousRoute).update(fix([50,2],{accuracy:20}),time).status,'ambiguous','并行路段无法区分时不切步');
let success,error,options,active=0,cleared=0,updates=0,lastError;
const provider={watchPosition(s,e,o){success=s;error=e;options=o;active++;return 7;},clearWatch(id){assert.equal(id,7);active--;cleared++;}};
const session=new LocationSession({geolocation:provider,onPosition:()=>updates++,onError:e=>lastError=e.code});
session.start();session.start();assert.equal(active,1);assert.equal(options.enableHighAccuracy,true);assert.equal(options.maximumAge,0);success(fix([0,0]));assert.equal(updates,1);
error({code:3});assert.equal(lastError,3);assert.equal(active,1,'超时后继续等更新');session.stop();assert.equal(active,0);success(fix([0,0]));assert.equal(updates,1,'停止后晚到的回调必须丢弃');
session.start();error({code:1});assert.equal(active,0,'拒绝权限后清理watch');assert.equal(lastError,1);
let syncCleared=0;const synchronous=new LocationSession({geolocation:{watchPosition(s,e){e({code:1});return 9;},clearWatch(id){assert.equal(id,9);syncCleared++;}},onPosition(){},onError(){}});synchronous.start();assert.equal(syncCleared,1);assert.equal(synchronous.watchId,null);
console.log(`通过：${ids.length} 个GPS目的地、${routes} 个有向路线；WGS84换算、道路连接与左右转。`);
console.log('通过：连续模拟步行自动切步、每路口一次提示、到达；低精度/旧位置/漂移/偏航/并行路歧义不推进。');
console.log('通过：高精度定位参数、拒绝/超时、停止及晚到回调清理；未匹配地点不伪造GPS坐标。');
