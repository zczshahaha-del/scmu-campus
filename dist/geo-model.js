import {toMeters} from './gps-core.js?v=20261023-geo3d1';

// One metre in this scene is one metre in the local WGS84 projection.
// East is +X, north is -Z. Heights are illustrative, not surveyed elevations.
export const groundPoint = ([east,north],height=0) => [east,height,-north];
export const geoPoint = (geo,height=0) => groundPoint(toMeters(geo),height);
export function buildGeoModel(data,places){
 const catalog=new Map(places.map(p=>[p.id,p]));
 const matched=new Map(Object.entries(data.destinations).map(([id,d])=>[d.osmWay,{id,...d}]));
 return {
  boundary:data.boundary.map(p=>geoPoint(p)),
  land:data.land.map(l=>({kind:l.kind,points:l.p.map(p=>geoPoint(p))})),
  roads:data.roads.map(r=>({...r,points:r.p.map(p=>geoPoint(p.slice(1))),width:r.kind==='footway'||r.kind==='path'?3:6})),
  buildings:data.buildings.map(b=>{
   const d=matched.get(b.id),p=d&&catalog.get(d.id),points=b.p.map(g=>geoPoint(g));
   const center=[(Math.min(...points.map(v=>v[0]))+Math.max(...points.map(v=>v[0])))/2,0,(Math.min(...points.map(v=>v[2]))+Math.max(...points.map(v=>v[2])))/2];
   return {id:b.id,placeId:d?.id,name:p?.short||p?.name||b.name,points,center,height:p?.h||15,color:p?.cat==='food'?'#d59c72':p?.cat==='sport'?'#83a589':p?.cat==='service'?'#b6a27e':'#87aebb'};
  })
 };
}
