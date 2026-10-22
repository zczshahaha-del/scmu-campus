import { roads, segmentProjection } from './map-data.js';
import { hasObservedEntrance } from './entrances.js';
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const minus=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
// The graph stays on traced campus roads. Only an explicitly evidenced hall
// may append its documented schematic approach. Text-only evidence never
// becomes a door coordinate. Distances are drawing units, not metres.
export function findReferenceRoute(start,destination){
 const segments=roads.filter(r=>!r.external).flatMap(r=>r.p.slice(1).map((b,i)=>({a:r.p[i],b,road:r,cuts:[{t:0,p:r.p[i]},{t:1,p:b}]})));
 const nearest=p=>segments.reduce((best,s)=>{const q=segmentProjection(p,s.a,s.b);return !best||q.distance<best.distance?{...q,s}:best;},null);
 const observed=hasObservedEntrance(destination),entry=destination.entry;
 const targetPoint=observed?entry.approach[0]:entry?.status==='side-confirmed'?entry.nearby:[destination.x,destination.z];
 const first=nearest([start.x,start.z]),last=nearest(targetPoint);
 if(!first||!last||last.distance>120)return null;
 // Explicit destinations must attach exactly to the intended road. Do not
 // silently snap a stale entrance record to another side of the building.
 if((observed||entry?.status==='side-confirmed') && (last.distance>.01||last.s.road.id!==entry.roadId))return null;
 if(observed&&dist(entry.approach.at(-1),entry.point)>.01)return null;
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
 const points=[positions.get(target)],edges=[];let at=target;
 while(at!==source){const e=prev.get(at);if(!e)return null;edges.unshift(e.road);at=e.from;points.unshift(positions.get(at));}
 const steps=[];for(const r of edges){const name=r.unnamed?'连接通道':r.name;if(steps.at(-1)!==name)steps.push(name);}
 const roadPointCount=points.length;
 if(observed)points.push(...entry.approach.slice(1).map(p=>[...p]));
 const approachLength=observed?entry.approach.slice(1).reduce((sum,p,i)=>sum+dist(entry.approach[i],p),0):0;
 return {points,steps,road:last.s.road.name,near:last.point,drawingLength:cost.get(target)+approachLength,approachGap:last.distance,roadPointCount,
  endpointKind:observed?'entrance':entry?.status==='side-confirmed'?'side':'nearby',
  endpointLabel:observed?entry.short:entry?.status==='side-confirmed'?entry.short:(destination.short||destination.name)+'附近道路'};
}
