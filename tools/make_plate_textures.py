from PIL import Image, ImageDraw, ImageFont
import os
root=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/assets-source/generated')
os.makedirs(root,exist_ok=True)
font='/usr/share/fonts/truetype/noto/NotoKufiArabic-Bold.ttf'
# Egyptian-style plate, fictional number
im=Image.new('RGB',(512,160),'white'); d=ImageDraw.Draw(im)
d.rounded_rectangle((4,4,508,156),radius=14,outline=(20,20,20),width=8)
d.rectangle((4,4,150,156),fill=(35,105,180))
d.text((77,48),'مصر',font=ImageFont.truetype(font,58),fill='white',anchor='mm',direction='rtl',language='ar')
d.text((330,55),'س م ر',font=ImageFont.truetype(font,54),fill=(15,15,15),anchor='mm',direction='rtl',language='ar')
d.text((330,118),'١٢٣٤',font=ImageFont.truetype(font,48),fill=(15,15,15),anchor='mm',direction='rtl',language='ar')
im.save(os.path.join(root,'egypt-plate.png'))
# taxi roof sign
im=Image.new('RGB',(512,192),(255,214,64)); d=ImageDraw.Draw(im)
d.rounded_rectangle((5,5,507,187),radius=24,outline=(20,20,20),width=10)
d.text((256,96),'أجرة',font=ImageFont.truetype(font,105),fill=(15,15,15),anchor='mm',direction='rtl',language='ar')
im.save(os.path.join(root,'taxi-sign.png'))
print(root)
