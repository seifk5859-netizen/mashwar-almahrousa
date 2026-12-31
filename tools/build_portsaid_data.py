import json, math, re
from collections import defaultdict
ORIGIN=(31.2650,32.3050)
def proj(lat,lon):
    return [round((lon-ORIGIN[1])*95200,1), round(-(lat-ORIGIN[0])*110540,1)]
def geom(e):
    g=e.get('geometry') or []
    return [proj(p['lat'],p['lon']) for p in g]
def center(pts):
    return [sum(p[0] for p in pts)/len(pts),sum(p[1] for p in pts)/len(pts)]
core=json.load(open('assets-source/osm/portsaid-core.json'))['elements']
bld=json.load(open('assets-source/osm/portsaid-buildings.json'))['elements']
roads=[]; water=[]; pois=[]; seen=set()
widths={'motorway':22,'trunk':20,'primary':16,'secondary':13,'tertiary':10,'unclassified':8,'residential':7,'living_street':6,'service':5,'pedestrian':6}
for e in core:
    t=e.get('tags',{}); pts=geom(e)
    if t.get('highway') in widths and len(pts)>1:
        lanes=t.get('lanes')
        try: w=max(widths[t['highway']], float(lanes)*3.4+1)
        except: w=widths[t['highway']]
        if t.get('width'):
            try:w=float(re.sub(r'[^0-9.]','',t['width'])) or w
            except:pass
        roads.append({'p':pts,'w':round(min(w,30),1),'c':t['highway'],'n':t.get('name',''),'b':1 if t.get('bridge') else 0,'o':1 if t.get('oneway')=='yes' else 0})
    if (t.get('natural')=='water' or t.get('waterway')) and len(pts)>2:
        water.append(pts)
    name=t.get('name') or t.get('name:ar')
    if name and (e['type']=='node' or pts):
        c=proj(e['lat'],e['lon']) if e['type']=='node' else center(pts)
        key=(name,round(c[0]/50),round(c[1]/50))
        if key not in seen:
            seen.add(key); pois.append({'n':name,'x':round(c[0]),'z':round(c[1]),'k':t.get('amenity') or t.get('tourism') or t.get('leisure') or t.get('aeroway') or t.get('railway') or ''})
buildings=[]
for e in bld:
    t=e.get('tags',{}); pts=geom(e)
    if not t.get('building') or len(pts)<4:continue
    if pts[0]==pts[-1]:pts=pts[:-1]
    if len(pts)<3:continue
    c=center(pts)
    # shrink 8% toward centroid: OSM footprints must not enter streets
    pts=[[round(c[0]+(p[0]-c[0])*0.92,1),round(c[1]+(p[1]-c[1])*0.92,1)] for p in pts]
    area=abs(sum(pts[i][0]*pts[(i+1)%len(pts)][1]-pts[(i+1)%len(pts)][0]*pts[i][1] for i in range(len(pts)))/2)
    if area<18 or area>60000:continue
    levels=t.get('building:levels') or t.get('levels')
    try:h=float(levels)*3.1
    except:
        h=9+((e['id']*2654435761)%1000)/1000*15
        if t['building'] in ('house','residential'):h=7+((e['id']*97)%5)*3
        if t['building'] in ('apartments',):h=15+((e['id']*97)%8)*3
    buildings.append({'p':pts,'h':round(min(h,75),1),'t':t['building'],'n':t.get('name','')})
# named places from buildings file
for e in bld:
    t=e.get('tags',{}); name=t.get('name')
    if name and t.get('place'):
        c=proj(e['lat'],e['lon']) if e['type']=='node' else center(geom(e))
        pois.append({'n':name,'x':round(c[0]),'z':round(c[1]),'k':'place:'+t['place']})
# Remove/shrink buildings entering streets (OSM errors Seif explicitly flagged)
from collections import defaultdict
grid=defaultdict(list)
for r in roads:
    for i in range(len(r['p'])-1):
        a,b=r['p'][i],r['p'][i+1]
        for gx in range(int(min(a[0],b[0])//80)-1,int(max(a[0],b[0])//80)+2):
            for gz in range(int(min(a[1],b[1])//80)-1,int(max(a[1],b[1])//80)+2):
                grid[(gx,gz)].append((a,b,r['w']/2+1.2))
def segdist(p,a,b):
    vx,vy=b[0]-a[0],b[1]-a[1]; wx,wy=p[0]-a[0],p[1]-a[1]
    t=max(0,min(1,(wx*vx+wy*vy)/max(1e-9,vx*vx+vy*vy)))
    return ((p[0]-(a[0]+vx*t))**2+(p[1]-(a[1]+vy*t))**2)**0.5
def hits_road(pts):
    samples=[]
    for i in range(len(pts)):
        a,b=pts[i],pts[(i+1)%len(pts)]; n=max(1,int(((a[0]-b[0])**2+(a[1]-b[1])**2)**0.5//6))
        for j in range(n+1):samples.append([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n])
    samples.append(center(pts))
    for p in samples:
        for seg in grid.get((int(p[0]//80),int(p[1]//80)),[]):
            if segdist(p,seg[0],seg[1])<seg[2]:return True
    return False
clean=[]
for b in buildings:
    pts=b['p']
    for scale in (1,0.82,0.64,0.46):
        c=center(pts); cand=[[round(c[0]+(p[0]-c[0])*scale,1),round(c[1]+(p[1]-c[1])*scale,1)] for p in pts]
        if not hits_road(cand): b=dict(b,p=cand); clean.append(b); break
print('buildings street-clean',len(clean),'removed',len(buildings)-len(clean))
buildings=clean
out={'origin':ORIGIN,'roads':roads,'buildings':buildings,'water':water,'pois':pois}
json.dump(out,open('public/assets/portsaid.json','w'),ensure_ascii=False,separators=(',',':'))
print({k:len(v) for k,v in out.items() if isinstance(v,list)})
import os;print('bytes',os.path.getsize('public/assets/portsaid.json'))
# preview map
from PIL import Image,ImageDraw
W,H=1600,1100; img=Image.new('RGB',(W,H),(18,42,52)); d=ImageDraw.Draw(img)
def mp(p):return ((p[0]+9000)/18000*W,(p[1]+8500)/17000*H)
for poly in water:d.polygon([mp(p) for p in poly],fill=(20,105,135))
for b in buildings:d.polygon([mp(p) for p in b['p']],fill=(205,180,145))
for r in roads:d.line([mp(p) for p in r['p']],fill=(245,220,120) if r['c'] in ('primary','trunk','motorway') else (190,195,190),width=2 if r['w']>10 else 1)
img.save('art/previews/portsaid-osm-map.png')
print('preview art/previews/portsaid-osm-map.png')
