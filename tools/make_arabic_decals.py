from PIL import Image, ImageDraw, ImageFont
import os
root=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/assets-source/sketchfab/generic-civil-pack/textures')
font='/usr/share/fonts/truetype/noto/NotoKufiArabic-Bold.ttf'
def canvas(w,h): return Image.new('RGBA',(w,h),(0,0,0,0))
def text(d,xy,s,size,fill):
    d.text(xy,s,font=ImageFont.truetype(font,size),fill=fill,anchor='mm',direction='rtl',language='ar')
def save(im,name):
    im.transpose(Image.FLIP_LEFT_RIGHT).save(os.path.join(root,name))
    print(name)
# ambulance
im=canvas(512,512); d=ImageDraw.Draw(im)
text(d,(256,125),'١٢٣',58,(20,70,180,255)); text(d,(256,205),'إسعاف',72,(20,70,180,255))
d.ellipse((186,255,326,395),fill=(20,70,180,255)); d.ellipse((216,278,326,372),fill=(255,255,255,255))
text(d,(256,445),'إسعاف',64,(20,70,180,255)); save(im,'decals_tex_baseColor.png')
# road service
im=canvas(1024,256); d=ImageDraw.Draw(im); d.rounded_rectangle((45,70,979,186),radius=18,fill=(15,15,15,255))
text(d,(512,128),'خدمة الطريق',82,(255,255,255,255)); save(im,'decals_tex_0_baseColor.png')
# school bus stop
im=canvas(1024,1024); d=ImageDraw.Draw(im)
pts=[(512,60),(760,170),(860,420),(760,670),(512,780),(264,670),(164,420),(264,170)]
d.polygon(pts,fill=(200,25,25,255),outline=(255,255,255,255),width=18); text(d,(512,420),'قف',190,(255,255,255,255))
d.rectangle((300,825,724,885),fill=(15,15,15,255)); d.rectangle((170,925,854,978),fill=(15,15,15,255)); save(im,'decals_tex_1_baseColor.png')
# fire
im=canvas(512,512); d=ImageDraw.Draw(im)
text(d,(256,70),'الحماية المدنية',54,(15,15,15,255)); text(d,(256,170),'إطفاء',76,(15,15,15,255))
text(d,(150,300),'١٨٠',92,(15,15,15,255)); text(d,(370,300),'نجدة',72,(15,15,15,255)); text(d,(256,430),'مطافئ',64,(15,15,15,255)); save(im,'firetruck_decals_baseColor.png')
# police
im=canvas(1024,1024); d=ImageDraw.Draw(im)
text(d,(512,365),'شرطة',120,(10,10,10,255)); text(d,(300,590),'١٢٢',150,(10,10,10,255)); text(d,(720,590),'نجدة',105,(10,10,10,255))
d.rectangle((170,790,854,900),fill=(10,10,10,255)); save(im,'police_decal_baseColor.png')
# post van
im=canvas(1024,512); d=ImageDraw.Draw(im)
text(d,(512,165),'بريد',150,(255,255,255,255)); text(d,(512,345),'توصيل',130,(255,255,255,255)); save(im,'postvan_decal_baseColor.png')
# city bus
im=canvas(512,512); d=ImageDraw.Draw(im); d.rectangle((15,225,497,285),fill=(255,205,30,255)); text(d,(430,410),'أتوبيس',58,(20,80,150,255)); save(im,'CityBus_decals_baseColor.png')
# taxi checker + ajra
im=canvas(1024,256); d=ImageDraw.Draw(im)
for i in range(16):
    for j in range(2):
        if (i+j)%2==0: d.rectangle((80+i*54,35+j*54,134+i*54,89+j*54),fill=(10,10,10,255))
text(d,(512,195),'أجرة',72,(10,10,10,255)); save(im,'taxi_decal_baseColor.png')
