import json,urllib.parse,urllib.request,os,time
centers=[]
for lat in [31.17,31.21,31.25,31.29]:
 for lon in [32.21,32.27,32.33,32.39]:centers.append((lat,lon))
photos={}
for lat,lon in centers:
 params={'action':'query','format':'json','generator':'geosearch','ggscoord':f'{lat}|{lon}','ggsradius':10000,'ggslimit':500,'ggsnamespace':6,'prop':'imageinfo','iiprop':'url|size|extmetadata|mime','iiurlwidth':640}
 url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(params)
 req=urllib.request.Request(url,headers={'User-Agent':'MashwarAlMahrousa/0.1 research'})
 try:
  data=json.load(urllib.request.urlopen(req,timeout=60))
 except Exception as e:
  print(lat,lon,e);continue
 pages=data.get('query',{}).get('pages',{})
 for p in pages.values():
  ii=(p.get('imageinfo') or [{}])[0]
  if ii.get('mime','').startswith('image/'):
   photos[p['title']]={'title':p['title'],'url':ii.get('url'),'thumb':ii.get('thumburl'),'width':ii.get('width'),'height':ii.get('height'),'license':(ii.get('extmetadata') or {}).get('LicenseShortName',{}).get('value'),'artist':(ii.get('extmetadata') or {}).get('Artist',{}).get('value')}
 print(lat,lon,len(pages),'total',len(photos),flush=True);time.sleep(0.5)
# category searches
for cat in ['Category:Port Said','Category:Port Fouad','Category:Suez Canal','Category:Port Said Governorate']:
 params={'action':'query','format':'json','generator':'categorymembers','gcmtitle':cat,'gcmtype':'file','gcmlimit':500,'prop':'imageinfo','iiprop':'url|size|extmetadata|mime','iiurlwidth':640}
 url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(params)
 req=urllib.request.Request(url,headers={'User-Agent':'MashwarAlMahrousa/0.1 research'})
 try:data=json.load(urllib.request.urlopen(req,timeout=60))
 except Exception as e:print(cat,e);continue
 for p in data.get('query',{}).get('pages',{}).values():
  ii=(p.get('imageinfo') or [{}])[0]
  if ii.get('mime','').startswith('image/'):
   photos[p['title']]={'title':p['title'],'url':ii.get('url'),'thumb':ii.get('thumburl'),'width':ii.get('width'),'height':ii.get('height'),'license':(ii.get('extmetadata') or {}).get('LicenseShortName',{}).get('value'),'artist':(ii.get('extmetadata') or {}).get('Artist',{}).get('value')}
 print(cat,'total',len(photos),flush=True)
os.makedirs('research/photos',exist_ok=True)
json.dump(list(photos.values()),open('research/photos/commons-manifest.json','w'),ensure_ascii=False,indent=1)
print('FINAL',len(photos))
