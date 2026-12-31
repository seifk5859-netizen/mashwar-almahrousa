from PIL import Image,ImageDraw,ImageFont,ImageFilter
import os,math
BASE=os.path.expanduser('~/workspace/projects/mashwar-almahrousa')
font='/usr/share/fonts/truetype/noto/NotoKufiArabic-Bold.ttf'
for size,name in [(1024,'logo-1024.png'),(512,'icon-512.png'),(192,'icon-192.png'),(180,'apple-touch-icon.png')]:
    s=size; im=Image.new('RGBA',(s,s),(0,0,0,0)); d=ImageDraw.Draw(im)
    # rounded square gradient-ish bands
    d.rounded_rectangle((s*.03,s*.03,s*.97,s*.97),radius=s*.18,fill=(7,35,52,255))
    d.rounded_rectangle((s*.03,s*.03,s*.97,s*.58),radius=s*.18,fill=(13,92,104,255))
    d.rectangle((s*.03,s*.42,s*.97,s*.58),fill=(13,92,104,255))
    # sun
    d.ellipse((s*.68,s*.12,s*.88,s*.32),fill=(255,190,64,255))
    # skyline / minaret / tower silhouettes
    sil=(5,24,38,255)
    buildings=[(.08,.34,.20,.62),(.20,.27,.32,.62),(.32,.38,.43,.62),(.58,.30,.70,.62),(.70,.40,.82,.62),(.82,.33,.93,.62)]
    for x1,y1,x2,y2 in buildings: d.rectangle((s*x1,s*y1,s*x2,s*y2),fill=sil)
    # minaret
    d.rectangle((s*.47,s*.20,s*.515,s*.62),fill=sil); d.polygon([(s*.455,s*.20),(s*.53,s*.20),(s*.492,s*.10)],fill=(255,190,64,255))
    d.ellipse((s*.455,s*.28,s*.53,s*.36),fill=sil)
    # windows
    for x in [.13,.25,.36,.63,.75,.86]:
        for y in [.42,.50,.56]: d.rectangle((s*x,s*y,s*(x+.025),s*(y+.035)),fill=(255,214,110,255))
    # road
    d.polygon([(s*.05,s*.97),(s*.36,s*.62),(s*.64,s*.62),(s*.95,s*.97)],fill=(18,24,30,255))
    d.line([(s*.50,s*.65),(s*.50,s*.72)],fill=(255,255,255,255),width=max(2,int(s*.012)))
    d.line([(s*.50,s*.78),(s*.50,s*.88)],fill=(255,255,255,255),width=max(2,int(s*.018)))
    # taxi front/side simplified
    d.rounded_rectangle((s*.24,s*.66,s*.76,s*.84),radius=s*.06,fill=(248,248,244,255))
    d.rounded_rectangle((s*.34,s*.56,s*.66,s*.70),radius=s*.05,fill=(248,248,244,255))
    d.rounded_rectangle((s*.38,s*.59,s*.62,s*.68),radius=s*.025,fill=(20,55,72,255))
    d.rectangle((s*.24,s*.76,s*.76,s*.84),fill=(15,20,24,255))
    d.ellipse((s*.30,s*.79,s*.42,s*.91),fill=(10,10,12,255)); d.ellipse((s*.58,s*.79,s*.70,s*.91),fill=(10,10,12,255))
    d.ellipse((s*.335,s*.825,s*.385,s*.875),fill=(210,215,218,255)); d.ellipse((s*.615,s*.825,s*.665,s*.875),fill=(210,215,218,255))
    d.rounded_rectangle((s*.43,s*.50,s*.57,s*.57),radius=s*.02,fill=(255,190,64,255))
    if s>=512:
        d.text((s*.50,s*.535),'أجرة',font=ImageFont.truetype(font,int(s*.045)),fill=(20,20,20,255),anchor='mm',direction='rtl',language='ar')
    # Nile wave
    pts=[]
    for i in range(101):
        x=s*(.08+.84*i/100); y=s*(.945+.012*math.sin(i/100*math.pi*6)); pts.append((x,y))
    d.line(pts,fill=(64,190,205,255),width=max(2,int(s*.014)))
    im.save(os.path.join(BASE,'public',name))
# horizontal logo with name
im=Image.new('RGBA',(1600,520),(0,0,0,0)); icon=Image.open(os.path.join(BASE,'public/logo-1024.png')).resize((480,480))
im.alpha_composite(icon,(20,20)); d=ImageDraw.Draw(im)
d.text((1240,190),'مشوار المحروسة',font=ImageFont.truetype(font,118),fill=(255,255,255,255),anchor='mm',direction='rtl',language='ar',stroke_width=3,stroke_fill=(7,35,52,255))
d.text((1240,330),'لعبة شوارع مصر',font=ImageFont.truetype(font,58),fill=(255,190,64,255),anchor='mm',direction='rtl',language='ar',stroke_width=2,stroke_fill=(7,35,52,255))
im.save(os.path.join(BASE,'public/logo-wide.png'))
print('logos done')
