// All GPS geometry is WGS84 from the public geographic dataset. The 3D
// illustration's drawing coordinates are deliberately never used here.
export const ORIGIN=[114.387,30.489];
const M=111195,C=Math.cos(ORIGIN[1]*Math.PI/180);
export const toMeters=([lon,lat])=>[(lon-ORIGIN[0])*M*C,(lat-ORIGIN[1])*M];
export const toGeo=([x,y])=>[x/(M*C)+ORIGIN[0],y/M+ORIGIN[1]];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function projectSegment(p,a,b){const x=b[0]-a[0],y=b[1]-a[1],length=x*x+y*y,t=length?Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/length)):0,q=[a[0]+x*t,a[1]+y*t];return {point:q,t,distance:distance(p,q)};}
export function insidePolygon(p,polygon){let c=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
export function createCampusGraph(data){
 const nodes=new Map(),adj=new Map(),edges=[];
 const add=(id,e)=>{if(!adj.has(id))adj.set(id,[]);adj.get(id).push(e);};
 for(const road of data.roads)for(let i=1;i<road.p.length;i++){
  const a=road.p[i-1],b=road.p[i],p=toMeters(a.slice(1)),q=toMeters(b.slice(1)),length=distance(p,q);if(length<.05)continue;
  nodes.set(a[0],p);nodes.set(b[0],q);const e={a:a[0],b:b[0],p,q,length,road};edges.push(e);
  add(e.a,{to:e.b,cost:length,road});add(e.b,{to:e.a,cost:length,road});
 }
 const nearest=p=>edges.reduce((best,edge)=>{const snap=projectSegment(p,edge.p,edge.q);return !best||snap.distance<best.distance?{...snap,edge}:best;},null);
 const boundary=data.boundary.map(toMeters);
 const contains=p=>insidePolygon(p,boundary)||boundary.slice(1).some((b,i)=>projectSegment(p,boundary[i],b).distance<35);
 return {nodes,adj,edges,nearest,contains,data};
}
function classify(a,b){const angle=Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1])*180/Math.PI;return Math.abs(angle)>150?'uturn':Math.abs(angle)<35?'straight':angle<0?'right':'left';}
const direction=v=>['北','东北','东','东南','南','西南','西','西北'][(Math.round(Math.atan2(v[0],v[1])*4/Math.PI)+8)%8];
export function findGpsRoute(graph,startGeo,destinationId){
 const destination=graph.data.destinations[destinationId];if(!destination)return null;
 const rawStart=toMeters(startGeo);if(!graph.contains(rawStart))return null;
 const first=graph.nearest(rawStart),last=graph.nearest(toMeters(destination.geo));if(!first||!last||first.distance>65||last.distance>120)return null;
 const source='gps-source',target='gps-target',adj=new Map([...graph.adj].map(([id,list])=>[id,[...list]])),positions=new Map(graph.nodes);
 const add=(a,b,cost,road)=>{if(!adj.has(a))adj.set(a,[]);adj.get(a).push({to:b,cost,road});};
 for(const [key,snap]of [[source,first],[target,last]]){positions.set(key,snap.point);const e=snap.edge;for(const [id,p]of [[e.a,e.p],[e.b,e.q]]){const cost=distance(p,snap.point);add(key,id,cost,e.road);add(id,key,cost,e.road);}}
 if(first.edge===last.edge){const cost=distance(first.point,last.point);add(source,target,cost,first.edge.road);add(target,source,cost,first.edge.road);}
 const costs=new Map([[source,0]]),previous=new Map(),pending=new Set(adj.keys());
 while(pending.size){let at=null,min=Infinity;for(const id of pending)if((costs.get(id)??Infinity)<min){at=id;min=costs.get(id);}if(at===null)break;pending.delete(at);if(at===target)break;
  for(const e of adj.get(at)||[]){const next=min+e.cost;if(next<(costs.get(e.to)??Infinity)){costs.set(e.to,next);previous.set(e.to,{from:at,road:e.road});}}
 }
 if(!costs.has(target))return null;
 const reversed=[{id:target,point:positions.get(target)}];let at=target;
 while(at!==source){const e=previous.get(at);if(!e)return null;reversed[reversed.length-1].road=e.road;at=e.from;reversed.push({id:at,point:positions.get(at)});}
 const ordered=reversed.reverse(),points=[ordered[0].point],legs=[];
 for(let i=1;i<ordered.length;i++){const q=ordered[i].point;if(distance(points.at(-1),q)<.05)continue;legs.push(ordered[i].road);points.push(q);}
 const lengths=[0];for(let i=1;i<points.length;i++)lengths.push(lengths.at(-1)+distance(points[i-1],points[i]));
 const steps=[];
 if(legs.length){const a=points[0],b=points[1];steps.push({kind:'start',symbol:'↑',pointIndex:0,progress:0,title:`沿${legs[0].name}向${direction([b[0]-a[0],b[1]-a[1]])}出发`});}
 for(let i=1;i<legs.length;i++){
  const a=points[i-1],b=points[i],c=points[i+1],turn=classify([b[0]-a[0],b[1]-a[1]],[c[0]-b[0],c[1]-b[1]]),changed=legs[i-1].name!==legs[i].name;
  if(!changed&&turn==='straight')continue;
  const action={left:'左转',right:'右转',straight:'直行',uturn:'掉头'}[turn];
  steps.push({kind:turn,symbol:{left:'↰',right:'↱',straight:'↑',uturn:'↶'}[turn],pointIndex:i,progress:lengths[i],title:changed?`${action}进入${legs[i].name}`:`沿${legs[i].name}${turn==='uturn'?'掉头':turn==='left'?'向左弯':'向右弯'}`});
 }
 steps.push({kind:'arrive',symbol:'◎',pointIndex:points.length-1,progress:lengths.at(-1),title:'到达目的楼栋附近道路'});
 return {destinationId,destination,points,legs,lengths,steps,total:lengths.at(-1),startGap:first.distance,endGap:last.distance};
}
export function validateFix(position,now=Date.now()){
 const c=position?.coords||position,timestamp=position?.timestamp;
 if(!c||![c.longitude,c.latitude,c.accuracy,timestamp].every(Number.isFinite)||Math.abs(c.longitude)>180||Math.abs(c.latitude)>90||c.accuracy<0)return {ok:false,status:'invalid'};
 const fix={longitude:c.longitude,latitude:c.latitude,accuracy:c.accuracy,timestamp,point:toMeters([c.longitude,c.latitude])};
 if(timestamp>now+2000||now-timestamp>10000)return {ok:false,status:'stale',fix};
 if(c.accuracy>25)return {ok:false,status:'weak',fix};
 return {ok:true,fix};
}
export const isPositionJump=(last,fix)=>!!last&&distance(last.point,fix.point)>Math.max(40,(fix.timestamp-last.timestamp)/1000*5+last.accuracy+fix.accuracy);
export class GpsNavigator{
 constructor(route){this.route=route;this.progress=0;this.last=null;this.resetConfirmation();this.offCount=0;this.arrived=false;this.acquiring=true;this.anchorProgress=0;this.announced=new Set();}
 resetConfirmation(){this.confirmSince=null;}
 confirm(timestamp){
  if(this.confirmSince===null)this.confirmSince=timestamp;
  return timestamp-this.confirmSince>=800;
 }
 update(position,now=Date.now()){
  const valid=validateFix(position,now);if(!valid.ok){this.resetConfirmation();return {...valid,progress:this.progress};}
  const fix=valid.fix,last=this.last;
  if(last&&fix.timestamp<=last.timestamp){this.resetConfirmation();return {status:'stale',fix,progress:this.progress};}
  if(isPositionJump(last,fix)){this.resetConfirmation();return {status:'jump',fix,progress:this.progress};}
  const r=this.route,candidates=[];
  for(let i=1;i<r.points.length;i++){const snap=projectSegment(fix.point,r.points[i-1],r.points[i]);candidates.push({...snap,index:i-1,progress:r.lengths[i-1]+snap.t*(r.lengths[i]-r.lengths[i-1])});}
  if(!candidates.length){const gap=distance(fix.point,r.points[0]);this.last=fix;if(gap>15){this.resetConfirmation();return {status:'offroute',fix,progress:0};}return {status:this.confirm(fix.timestamp)?'arrived':'verifying',fix,progress:0,stepIndex:0,remaining:gap,turnDistance:gap};}
  candidates.sort((a,b)=>a.distance-b.distance||a.progress-b.progress);const best=candidates[0];
  if(best.distance>Math.max(25,fix.accuracy+8)){this.offCount++;this.resetConfirmation();return {status:this.offCount>=2?'offroute':'verifying',fix,progress:this.progress};}
  if(candidates.some(c=>Math.abs(c.progress-best.progress)>55&&c.distance-best.distance<Math.max(6,fix.accuracy/2))){this.resetConfirmation();return {status:'ambiguous',fix,progress:this.progress};}
  if(!last){this.acquiring=true;this.anchorProgress=best.progress;}
  if(last&&best.progress<this.progress-25){this.resetConfirmation();return {status:'backward',fix,progress:this.progress};}
  if(last&&best.progress-(this.acquiring?this.anchorProgress:this.progress)>Math.max(45,(fix.timestamp-last.timestamp)/1000*5+fix.accuracy+10)){this.resetConfirmation();return {status:'jump',fix,progress:this.progress};}
  this.offCount=0;
  this.last=fix;
  if(!this.confirm(fix.timestamp))return {status:'verifying',fix,progress:this.progress};
  this.acquiring=false;this.progress=Math.max(this.progress,best.progress);
  const passedMargin=Math.max(7,fix.accuracy+5);let stepIndex=r.steps.findIndex(s=>s.kind!=='start'&&s.progress+passedMargin>=this.progress);if(stepIndex<0)stepIndex=r.steps.length-1;
  const step=r.steps[stepIndex],remaining=Math.max(0,r.total-this.progress),turnDistance=Math.max(0,step.progress-this.progress);
  const atEnd=distance(fix.point,r.points.at(-1))<=Math.max(10,fix.accuracy*.8)&&remaining<=15;
  if(atEnd)this.arrived=true;
  const status=this.arrived?'arrived':turnDistance<=30?'approaching':'tracking';
  const announcementKey=this.arrived?'arrived':status==='approaching'?'approach-'+stepIndex:null;
  const announcement=announcementKey&&!this.announced.has(announcementKey)?this.arrived?'已到目的楼栋附近道路，请核对入口。':step.kind==='arrive'?'即将到达目的楼栋附近道路。':'前方'+step.title:null;
  if(announcementKey)this.announced.add(announcementKey);
  return {status,fix,progress:this.progress,stepIndex,remaining,turnDistance,road:r.legs[best.index]?.name||'校内通道',announcement};
 }
}
export class LocationSession{
 constructor({geolocation,onPosition,onError}){this.geolocation=geolocation;this.onPosition=onPosition;this.onError=onError;this.watchId=null;this.generation=0;}
 start(){
  if(this.watchId!==null)return;const generation=++this.generation;
  if(!this.geolocation){this.onError({code:0});return;}
  try{const id=this.geolocation.watchPosition(p=>{if(this.generation===generation)this.onPosition(p);},e=>{if(this.generation!==generation)return;if(e.code===1)this.stop();this.onError(e);},{enableHighAccuracy:true,maximumAge:0,timeout:15000});if(this.generation===generation)this.watchId=id;else this.geolocation.clearWatch(id);}catch{this.onError({code:0});}
 }
 stop(){this.generation++;if(this.watchId!==null)this.geolocation?.clearWatch(this.watchId);this.watchId=null;}
}
