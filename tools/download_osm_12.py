import json, os, time, urllib.request, urllib.parse
# overall Port Said + Port Fouad + airport + bridges + salt pans
south,west,north,east=31.13,32.17,31.33,32.43
rows,cols=3,4
for r in range(rows):
 for c in range(cols):
  idx=r*cols+c+1
  s=south+(north-south)*r/rows; n=south+(north-south)*(r+1)/rows
  w=west+(east-west)*c/cols; e=west+(east-west)*(c+1)/cols
  out=f'assets-source/osm/tiles-12/tile-{idx:02d}.json'
  if os.path.exists(out) and os.path.getsize(out)>1000:
      print(idx,'exists',os.path.getsize(out));continue
  query=f'[out:json][timeout:180];(node({s},{w},{n},{e});way({s},{w},{n},{e});relation({s},{w},{n},{e}););out body geom;'
  req=urllib.request.Request('https://overpass-api.de/api/interpreter',data=urllib.parse.urlencode({'data':query}).encode(),headers={'User-Agent':'MashwarAlMahrousa/0.1 Port Said game OSM import'})
  print(idx,'bbox',s,w,n,e,flush=True)
  with urllib.request.urlopen(req,timeout=240) as resp: data=resp.read()
  open(out,'wb').write(data)
  j=json.loads(data);print(idx,'bytes',len(data),'elements',len(j.get('elements',[])),flush=True)
  time.sleep(2)
