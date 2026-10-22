import { roads, segmentProjection } from './map-data.js';
import { hasObservedEntrance } from './entrances.js';
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const minus=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export const canRoutePlace=p=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&!['region','garden'].includes(p.kind);
// In this source map north is +x and east is +z. Positive cross products
// therefore mean a RIGHT turn, regardless of how the user rotates the camera.
export function turnAt(incoming,outgoing){
 const angle=Math.atan2(cross(incoming,outgoing),incoming[0]*outgoing[0]+incoming[1]*outgoing[1])*180/Math.PI;
 return Math.abs(angle)>=150?'uturn':Math.abs(angle)<30?'straight':angle>0?'right':'left';
}
const bearing=v=>['北','东北','东','东南','南','西南','西','西北'][(Math.round(Math.atan2(v[1],v[0])*4/Math.PI)+8)%8];
const roadName=r=>r.unnamed?'连接通道':r.name;
export function buildInstructions(points,legs,originLabel,endpointLabel,destination){
 if(!legs.length)return [{kind:'arrive',symbol:'◎',title:'两地接近同一段道路',detail:'请在附近核对门牌和实际出入口，无需绕路。',pointIndex:0}];
 const first=legs[0],instructions=[{kind:'start',symbol:'↑',title:`沿${first.name}向${bearing(minus(points[1],points[0]))}出发`,detail:`起点：${originLabel}。${first.kind==='approach'?'沿虚线离开门厅，门前通道为示意。':'先在现场确认自己位于这段道路上。'}`,pointIndex:0}];
 for(let i=1;i<legs.length;i++){
  const previous=legs[i-1],next=legs[i],direction=minus(points[i+1],points[i]);
  const turn=turnAt(minus(points[i],points[i-1]),direction),changed=previous.id!==next.id;
  if(!changed&&turn==='straight')continue;
  const action={right:'右转',left:'左转',straight:'直行',uturn:'掉头'}[turn];
  const title=changed?`${action}进入${next.name}`:turn==='uturn'?`沿${next.name}掉头`:`沿${next.name}向${turn==='right'?'右':'左'}弯`;
  instructions.push({kind:turn,symbol:{right:'↱',left:'↰',straight:'↑',uturn:'↶'}[turn],title,detail:`接下来向${bearing(direction)}走${next.kind==='approach'?'；门前通道为虚线示意。':next.unnamed?'；此通道路名未核实，请对照图中路口。':'。'}`,pointIndex:i});
 }
 instructions.push({kind:'arrive',symbol:'◎',title:`到达${endpointLabel}`,detail:destination.entry?.instruction||(destination.cat==='gate'?'校门开放情况请看现场通知。':'请核对门牌，从附近道路寻找实际入口。'),pointIndex:points.length-1});
 return instructions;
}
// Routes stay on traced roads. Only explicit entrance records can add a
// schematic approach, in either direction. Drawing units are not metres.
export function findReferenceRoute(start,destination){
 if(!canRoutePlace(start)||!canRoutePlace(destination)||(start.id&&start.id===destination.id))return null;
 const segments=roads.filter(r=>!r.external).flatMap(r=>r.p.slice(1).map((b,i)=>({a:r.p[i],b,road:r,cuts:[{t:0,p:r.p[i]},{t:1,p:b}]})));
 const nearest=p=>segments.reduce((best,s)=>{const q=segmentProjection(p,s.a,s.b);return !best||q.distance<best.distance?{...q,s}:best;},null);
 const attach=p=>{
  const e=p.entry,observed=hasObservedEntrance(p),side=e?.status==='side-confirmed';
  if(e?.status==='observed'&&(!observed||e.point.length!==2||!e.point.every(Number.isFinite)))return null;
  const target=observed?e.approach[0]:side?e.nearby:[p.x,p.z];
  if(!Array.isArray(target)||target.length!==2||!target.every(Number.isFinite))return null;
  const snap=nearest(target);if(!snap||snap.distance>120)return null;
  if((observed||side)&&(snap.distance>.01||snap.s.road.id!==e.roadId))return null;
  if(observed&&(!e.approach.every(a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite))||dist(e.approach.at(-1),e.point)>.01))return null;
  const gate=p.cat==='gate'||p.id?.startsWith('gate');
  return {...snap,observed,kind:observed?'entrance':side?'side':gate?'gate':'nearby',label:observed||side?e.short:(p.short||p.name)+(gate?'':'附近道路')};
 };
 const first=attach(start),last=attach(destination);if(!first||!last)return null;
 first.s.cuts.push({t:first.t,p:first.point});last.s.cuts.push({t:last.t,p:last.point});
 for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
  const a=segments[i],b=segments[j],r=minus(a.b,a.a),s=minus(b.b,b.a),den=cross(r,s);
  if(Math.abs(den)<1e-8){
   for(const [seg,other] of [[a,b],[b,a]])for(const p of [seg.a,seg.b]){const q=segmentProjection(p,other.a,other.b);if(q.distance<.01)other.cuts.push({t:q.t,p});}
   continue;
  }
  const d=minus(b.a,a.a),t=cross(d,s)/den,u=cross(d,r)/den;
  if(t>=-1e-8&&t<=1+1e-8&&u>=-1e-8&&u<=1+1e-8){const p=[a.a[0]+t*r[0],a.a[1]+t*r[1]];a.cuts.push({t,p});b.cuts.push({t:u,p});}
 }
 const key=p=>p.map(v=>v.toFixed(3)).join(','),graph=new Map(),positions=new Map();
 const add=(p,q,road)=>{const a=key(p),b=key(q);positions.set(a,p);positions.set(b,q);if(!graph.has(a))graph.set(a,[]);if(a!==b)graph.get(a).push({to:b,cost:dist(p,q),road});};
 for(const s of segments){s.cuts.sort((a,b)=>a.t-b.t);for(let i=1;i<s.cuts.length;i++){const a=s.cuts[i-1].p,b=s.cuts[i].p;add(a,b,s.road);add(b,a,s.road);}}
 const source=key(first.point),target=key(last.point),cost=new Map([[source,0]]),prev=new Map(),pending=new Set(graph.keys());
 while(pending.size){let u=null,best=Infinity;for(const n of pending)if((cost.get(n)??Infinity)<best){u=n;best=cost.get(n);}if(u===null)break;pending.delete(u);if(u===target)break;
  for(const e of graph.get(u)||[]){const c=best+e.cost;if(c<(cost.get(e.to)??Infinity)){cost.set(e.to,c);prev.set(e.to,{from:u,road:e.road});}}
 }
 if(!cost.has(target))return null;
 const roadPoints=[positions.get(target)],edges=[];let at=target;
 while(at!==source){const e=prev.get(at);if(!e)return null;edges.unshift(e.road);at=e.from;roadPoints.unshift(positions.get(at));}
 const prefix=first.observed?start.entry.approach.slice(1).reverse().map(p=>[...p]):[];
 const suffix=last.observed?destination.entry.approach.slice(1).map(p=>[...p]):[];
 const points=[...prefix,...roadPoints,...suffix];
 const approachLeg=p=>({id:'approach-'+p.id,name:'门前通道 / 广场',kind:'approach'});
 const legs=[...prefix.map(()=>approachLeg(start)),...edges.map(r=>({id:r.id,name:roadName(r),kind:'road',unnamed:!!r.unnamed})),...suffix.map(()=>approachLeg(destination))];
 const steps=[];for(const r of edges){const name=roadName(r);if(steps.at(-1)!==name)steps.push(name);}
 return {points,legs,steps,road:last.s.road.name,near:last.point,approachGap:last.distance,originGap:first.distance,
  drawingLength:points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0),
  roadStartIndex:prefix.length,roadEndIndex:prefix.length+roadPoints.length-1,roadPointCount:prefix.length+roadPoints.length,
  originId:start.id,destinationId:destination.id,originKind:first.kind,originLabel:first.label,endpointKind:last.kind,endpointLabel:last.label,
  instructions:buildInstructions(points,legs,first.label,last.label,destination)};
}
