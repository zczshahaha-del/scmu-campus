"""Build the public OSM subset used by the GPS view; no visitor data is used.
Input: an OSM API bbox XML extract. Re-run only when intentionally refreshing data.
"""
from xml.etree import ElementTree as E
from pathlib import Path
import json,sys,math
r=E.parse(sys.argv[1]).getroot()
ns={int(n.attrib['id']):[float(n.attrib['lon']),float(n.attrib['lat'])] for n in r.findall('node')}
ws={int(w.attrib['id']):w for w in r.findall('way')}
def tags(e):return {t.attrib['k']:t.attrib['v'] for t in e.findall('tag')}
def refs(w):return [int(n.attrib['ref']) for n in w.findall('nd')]
def coords(w):return [ns[n] for n in refs(w) if n in ns]
def inside(p,poly):
 c=False;j=len(poly)-1
 for i in range(len(poly)):
  a,b=poly[i],poly[j]
  if ((a[1]>p[1])!=(b[1]>p[1])) and p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]:c=not c
  j=i
 return c
boundary=coords(ws[481773049]);ways=[];buildings=[];land=[]
for w in ws.values():
 t=tags(w);p=coords(w);ids=refs(w)
 if len(p)!=len(ids) or len(p)<2:continue
 if t.get('building') or int(w.attrib['id']) in [524581498,520492350,524543284,524543281]:
  if any(inside(a,boundary) for a in p):buildings.append({'id':int(w.attrib['id']),'name':t.get('name',''),'p':p})
 if t.get('natural')=='water' or t.get('leisure') in ['park','track','pitch'] or int(w.attrib['id'])==98584145:
  if any(114.382<a[0]<114.392 and 30.481<a[1]<30.497 for a in p):land.append({'kind':'water' if t.get('natural')=='water' or int(w.attrib['id'])==98584145 else 'green','p':p})
 highway=t.get('highway')
 if not highway or highway in ['primary','primary_link','secondary','secondary_link','construction','proposed','motorway','motorway_link','trunk','trunk_link'] or t.get('area')=='yes':continue
 if t.get('foot') in ['no','private'] or t.get('access') in ['no','private'] and t.get('foot') not in ['yes','designated','permissive']:continue
 if t.get('tunnel') or int(t.get('layer','0'))<0:continue
 # Do not join geometric crossings: original OSM node IDs preserve connectivity.
 runs=[];run=[]
 for i in range(len(p)-1):
  a,b=p[i],p[i+1];mid=[(a[k]+b[k])/2 for k in [0,1]]
  if inside(a,boundary) and inside(b,boundary) and inside(mid,boundary):
   if not run:run=[[ids[i],*a]]
   run.append([ids[i+1],*b])
  elif run:runs.append(run);run=[]
 if run:runs.append(run)
 for k,run in enumerate(runs):ways.append({'id':str(w.attrib['id'])+'-'+str(k),'osmId':int(w.attrib['id']),'name':t.get('name','校内通道'),'unnamed':'name' not in t,'p':run,'kind':highway})
# Only named, matched OSM building footprints are GPS destinations. No schematic
# entrance gets promoted to an exact latitude/longitude.
matched={'library':524581498,'teach-1':1560510643,'teach-9':520492350,'teach-10':1560504264,'teach-11':524543281,'teach-13':524543283,'teach-15':524543284,'teach-16':959610335,'gym':524543468,'pool':959610333,'admin':1560504262,'dining-center':1560504263}
destinations={}
for id,wid in matched.items():
 p=coords(ws[wid]);center=[round((min(a[i] for a in p)+max(a[i] for a in p))/2,7) for i in [0,1]]
 destinations[id]={'geo':center,'osmWay':wid,'source':'https://www.openstreetmap.org/way/'+str(wid),'endpoint':'楼旁道路，入口请现场核对'}
# Fill building labels held on OSM multipolygon relations.
for rel in r.findall('relation'):
 t=tags(rel)
 if t.get('type')!='multipolygon' or not t.get('building') or not t.get('name'):continue
 outer=[int(m.attrib['ref']) for m in rel.findall('member') if m.attrib.get('role')=='outer' and m.attrib.get('type')=='way']
 for b in buildings:
  if b['id'] in outer:b['name']=t['name']
metadata={'coordinateSystem':'WGS84','checked':'2026-10-23','source':'https://www.openstreetmap.org/copyright','download':'https://www.openstreetmap.org/api/0.6/map?bbox=114.380,30.482,114.392,30.498','license':'ODbL-1.0','licenseUrl':'https://opendatacommons.org/licenses/odbl/1-0/','attribution':'© OpenStreetMap contributors','notes':'公开道路与建筑数据，未经实地步测；道路开放及楼门未核实。GPS 路线仅到已匹配建筑附近道路。'}
out={'metadata':metadata,'boundary':boundary,'roads':ways,'buildings':buildings,'land':land,'destinations':destinations}
Path('dist/campus-geo.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n')
print(f'GPS dataset: {len(ways)} road polylines, {len(buildings)} buildings, {len(destinations)} matched destinations')
