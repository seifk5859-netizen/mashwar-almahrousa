import json,math,re,os
from collections import defaultdict,Counter
ORIGIN=(31.2650,32.3050)
def proj(lat,lon):return [round((lon-ORIGIN[1])*95200,1),round(-(lat-ORIGIN[0])*110540,1)]
def geom(e):
    if e.get('geometry'):return [proj(p['lat'],p['lon']) for p in e['geometry']]
    if e['type']=='node':return [proj(e['lat'],e['lon'])]
    return []
def center(pts):return [sum(p[0] for p in pts)/len(pts),sum(p[1] for p in pts)/len(pts)]
def area(pts):return abs(sum(pts[i][0]*pts[(i+1)%len(pts)][1]-pts[(i+1)%len(pts)][0]*pts[i][1] for i in range(len(pts)))/2)
els=json.load(open('assets-source/osm/portsaid-merged-12.json'))
widths={'motorway':22,'motorway_link':8,'trunk':20,'trunk_link':8,'primary':16,'primary_link':8,'secondary':13,'secondary_link':7,'tertiary':10,'tertiary_link':7,'unclassified':8,'residential':7,'living_street':6,'service':5,'pedestrian':6,'track':4,'path':2.2,'footway':2.2,'cycleway':2.5,'steps':2,'bridleway':2.5,'corridor':2,'construction':7,'proposed':7,'raceway':10,'busway':7,'escape':5}
roads=[];buildings=[];water=[];pois=[];areas=[];lines=[];points=[];addresses=[]
seen_poi=set()
for e in els:
    t=e.get('tags',{});pts=geom(e)
    # relation multipolygon outer rings
    polys=[]
    if e['type']=='relation':
        for m in e.get('members',[]):
            if m.get('geometry') and m.get('role') in ('outer',''):
                polys.append([proj(p['lat'],p['lon']) for p in m['geometry']])
    hw=t.get('highway')
    if hw in widths and len(pts)>1:
        w=widths[hw]
        try:
            lanes=float(str(t.get('lanes','')).split(';')[0]);w=max(w,lanes*3.4+1)
        except:pass
        if t.get('width'):
            try:w=float(re.sub(r'[^0-9.]','',str(t['width']).split(';')[0])) or w
            except:pass
        try:layer=int(float(t.get('layer',0)))
        except:layer=0
        roads.append({'p':pts,'w':round(min(max(w,1.5),34),1),'c':hw,'n':t.get('name') or t.get('name:ar') or '','ref':t.get('ref',''),'b':1 if t.get('bridge') and t.get('bridge')!='no' else 0,'o':1 if t.get('oneway') in ('yes','1','true') else (-1 if t.get('oneway')=='-1' else 0),'l':layer,'s':t.get('surface',''),'v':t.get('maxspeed',''),'lanes':t.get('lanes',''),'access':t.get('access',''),'service':t.get('service',''),'junction':t.get('junction','')})
    if t.get('building') and len(pts)>=4:
        p=pts[:-1] if pts[0]==pts[-1] else pts
        if len(p)>=3 and 12<=area(p)<=80000:
            try:h=float(t.get('height'))
            except:
                try:h=float(t.get('building:levels') or t.get('levels'))*3.1
                except:
                    h=9+((e['id']*2654435761)%1000)/1000*15
                    if t['building'] in ('house','residential','detached','villa'):h=6+((e['id']*97)%4)*3
                    if t['building']=='apartments':h=15+((e['id']*97)%8)*3
                    if t['building']=='mosque':h=12
            buildings.append({'p':p,'h':round(min(max(h,3),90),1),'t':t['building'],'n':t.get('name') or t.get('name:ar') or '','addr':((t.get('addr:housenumber','')+' '+t.get('addr:street','')).strip())})
    # water polygons only, clipped sane
    cand=[]
    if len(pts)>2 and (t.get('natural')=='water' or t.get('landuse')=='reservoir'):cand=[pts]
    if polys and (t.get('natural')=='water' or t.get('landuse')=='reservoir'):cand=polys
    for p in cand:
        xs=[x[0] for x in p];zs=[x[1] for x in p]
        if max(xs)-min(xs)<16000 and max(zs)-min(zs)<16000 and area(p)>200:water.append(p)
    # areas
    kind=t.get('landuse') or t.get('leisure') or t.get('natural') or t.get('aeroway') or t.get('amenity')
    area_polys=polys if polys else ([pts] if len(pts)>2 else [])
    if kind and area_polys and not t.get('building'):
        for p in area_polys:
            if len(p)>=3 and 80<=area(p)<=2500000:
                areas.append({'p':p,'k':kind,'n':t.get('name') or t.get('name:ar') or ''})
    # lines
    lk=None
    if t.get('railway') in ('rail','disused','construction','platform'):lk='railway'
    elif t.get('waterway'):lk='waterway:'+t['waterway']
    elif t.get('barrier') in ('wall','fence','hedge','retaining_wall'):lk='barrier:'+t['barrier']
    elif t.get('man_made') in ('pier','breakwater','quay','pipeline'):lk='man_made:'+t['man_made']
    elif t.get('power') in ('line','minor_line'):lk='power'
    elif t.get('aeroway') in ('runway','taxiway'):lk='aeroway:'+t['aeroway']
    if lk and len(pts)>1:lines.append({'p':pts,'k':lk,'n':t.get('name',''),'w':t.get('width','')})
    # points
    pk=t.get('barrier') if t.get('barrier') in ('gate','toll_booth','lift_gate','block','bollard') else None
    if t.get('man_made') in ('crane','tower','storage_tank','silo','mast'):pk='man_made:'+t['man_made']
    if t.get('power') in ('tower','pole'):pk='power:'+t['power']
    if t.get('natural')=='tree':pk='tree'
    if t.get('highway') in ('traffic_signals','bus_stop','crossing','street_lamp'):pk='highway:'+t['highway']
    if t.get('railway') in ('level_crossing','station','halt','buffer_stop'):pk='railway:'+t['railway']
    if pk and pts:points.append({'x':round(pts[0][0]),'z':round(pts[0][1]),'k':pk,'n':t.get('name','')})
    if t.get('addr:housenumber') and pts:
        addresses.append({'x':round(pts[0][0]),'z':round(pts[0][1]),'n':str(t['addr:housenumber']),'s':t.get('addr:street','')})
    # POIs: named or service, not street names alone
    name=t.get('name') or t.get('name:ar')
    service=t.get('amenity') or t.get('shop') or t.get('tourism') or t.get('leisure') or t.get('office') or t.get('craft') or t.get('healthcare') or t.get('aeroway') or t.get('railway') or t.get('place') or t.get('man_made') or t.get('historic')
    if (name and service) or (service and e['type']=='node'):
        c=pts[0] if e['type']=='node' and pts else (center(pts) if pts else None)
        if c:
            label=name or service
            key=(label,round(c[0]/40),round(c[1]/40),service)
            if key not in seen_poi:
                seen_poi.add(key)
                pois.append({'n':label,'x':round(c[0]),'z':round(c[1]),'k':service or '','addr':((t.get('addr:housenumber','')+' '+t.get('addr:street','')).strip())})
# street-clean buildings minimally, exact footprint first
grid=defaultdict(list)
for r in roads:
    if r['c'] in ('footway','path','steps','cycleway'):continue
    for i in range(len(r['p'])-1):
        a,b=r['p'][i],r['p'][i+1]
        for gx in range(int(min(a[0],b[0])//80)-1,int(max(a[0],b[0])//80)+2):
            for gz in range(int(min(a[1],b[1])//80)-1,int(max(a[1],b[1])//80)+2):
                grid[(gx,gz)].append((a,b,r['w']/2+0.6))
def segdist(p,a,b):
    vx,vy=b[0]-a[0],b[1]-a[1];wx,wy=p[0]-a[0],p[1]-a[1]
    tt=max(0,min(1,(wx*vx+wy*vy)/max(1e-9,vx*vx+vy*vy)))
    return ((p[0]-(a[0]+vx*tt))**2+(p[1]-(a[1]+vy*tt))**2)**0.5
def hits(pts):
    samples=[]
    for i in range(len(pts)):
        a,b=pts[i],pts[(i+1)%len(pts)];n=max(1,int(math.hypot(a[0]-b[0],a[1]-b[1])//6))
        for j in range(n+1):samples.append([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n])
    samples.append(center(pts))
    return any(segdist(p,s[0],s[1])<s[2] for p in samples for s in grid.get((int(p[0]//80),int(p[1]//80)),[]))
clean=[];shrunk=0
for b in buildings:
    for scale in (1,0.94,0.88,0.8,0.7):
        c=center(b['p']);cand=[[round(c[0]+(p[0]-c[0])*scale,1),round(c[1]+(p[1]-c[1])*scale,1)] for p in b['p']]
        if not hits(cand):
            if scale<1:shrunk+=1
            clean.append(dict(b,p=cand));break
print('buildings',len(clean),'shrunk',shrunk,'removed',len(buildings)-len(clean))
out={'origin':ORIGIN,'roads':roads,'buildings':clean,'water':water,'pois':pois,'areas':areas,'lines':lines,'points':points,'addresses':addresses}
json.dump(out,open('public/assets/portsaid.json','w'),ensure_ascii=False,separators=(',',':'))
print({k:len(v) for k,v in out.items() if isinstance(v,list)})
print('road classes',Counter(r['c'] for r in roads).most_common())
print('poi kinds',Counter(p['k'] for p in pois).most_common(20))
print('bytes',os.path.getsize('public/assets/portsaid.json'))
from PIL import Image,ImageDraw
W,H=1800,1200;img=Image.new('RGB',(W,H),(18,42,52));d=ImageDraw.Draw(img)
def mp(p):return ((p[0]+12000)/24000*W,(p[1]+9000)/18000*H)
for poly in water:
    try:d.polygon([mp(p) for p in poly],fill=(20,105,135))
    except:pass
for a in areas:
    try:d.polygon([mp(p) for p in a['p']],fill=(70,110,70))
    except:pass
for b in clean:d.polygon([mp(p) for p in b['p']],fill=(205,180,145))
for r in roads:d.line([mp(p) for p in r['p']],fill=(245,220,120) if r['w']>10 else (190,195,190),width=2 if r['w']>10 else 1)
img.save('art/previews/portsaid-osm-map.png')
