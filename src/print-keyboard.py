"""Generate the 1:1 DeskTouch sheet from the live 60-key layout. Python 3, ReportLab, Node.js."""
import json,subprocess,sys
from pathlib import Path
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
ROOT=Path(__file__).resolve().parent
S=json.loads((ROOT/'paper-layout.json').read_text())
K=json.loads(subprocess.check_output(['node','-e',"const k=require(process.argv[1]);process.stdout.write(JSON.stringify({keys:k.keys,shift:k.shifted}))",str(ROOT.parent/'app/key-engine.js')]))
W,H=S['page']
pitch=S['pitch']
left=(W-pitch*15)/2
for n,f in [('R','segoeui.ttf'),('M','seguisb.ttf'),('B','segoeuib.ttf'),('TC','msjh.ttc'),('TCB','msjhbd.ttc')]:
    pdfmetrics.registerFont(TTFont(n, 'C:/Windows/Fonts/'+f,subfontIndex=0))
target=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT.parent/'DeskTouch-A4.pdf'
c=canvas.Canvas(str(target),pagesize=(W*mm,H*mm),pageCompression=1,invariant=1)
c.setTitle('DeskTouch  /  Paper keyboard 01  /  A4')
c.setAuthor('DeskTouch')
c.setViewerPreference('PrintScaling','None')
def text(t,x,y,sz,font='M',gray=.08,align='left'):
    c.setFillGray(gray);c.setFont(font,sz)
    {'left':c.drawString,'center':c.drawCentredString,'right':c.drawRightString}[align](x*mm,(H-y)*mm,t)
def rect(x,y,w,h,f=0,r=0,stroke=None,lw=.25):
    c.setFillGray(f)
    if stroke is not None:c.setStrokeGray(stroke);c.setLineWidth(lw*mm)
    c.roundRect(x*mm,(H-y-h)*mm,w*mm,h*mm,r*mm,fill=1,stroke=stroke is not None)
def line(x,y,X,Y,g=.2,w=.25):
    c.setStrokeGray(g);c.setLineWidth(mm*w);c.line(mm*x,mm*(H-y),mm*X,mm*(H-Y))
def center(t,x,y,size,font='M',gray=.07):
    text(t,x,y+size*.125,size,font,gray,'center')
def arrow(x,y,d):
    line(x-3*d,y,x+3*d,y,.14,.46)
    for s in [-1,1]:line(x+3*d,y,x+.85*d,y+2*s,.14,.46)
# A quiet zone surrounds each marker. The 16-bit payload is white on black.
for (u,v),code in zip(S['centres'],S['bits']):
    b=S['edge']/6
    rect(u-b*3,v-b*3,b*6,b*6)
    for bit in range(16):
        if code>>bit&1:rect(u+((bit%4)-2)*b,v+((bit//4)-2)*b,b,b,1)
text('DeskTouch',39,21.3,20,'B',.025)
line(80,15.5,80,22,.58,.27)
text('紙鍵盤',85,21.2,14,'TCB',.09)
text('P A P E R    /    0 1',39.4,28.1,8.4,'M',.33)
text('Q W E R T Y     +     U S B   C A M E R A',85.3,28.1,7.7,'M',.33)
text('A4    /    100%',208,18.8,9.5,'B',.13)
text('50 mm',258,18.8,9.5,'M',.23,'right')
line(208,24.1,258,24.1,.09,.28)
for i in range(11):line(208+i*5,24.1,208+i*5,24.1+(3 if i%5==0 else 1.25),.09,.25)
# 15 units wide with 1:1 pitch. Fill stays inside the HP A4 printable region.
labels={'Backspace':'Backspace','Caps':'Caps Lock','ShiftR':'Shift','Enter':'Enter','Space':'Space','Left':'','Right':''}
for k in K['keys']:
    key=k['id'];x=left+k['x']*pitch;y=S['axis']+k['y']*pitch;w=k['w']*pitch-1.65;h=pitch-1.65
    fn=len(key)>1;home=key in ['f','j']
    rect(x-w/2,y-h/2,w,h,.945 if fn and key!='Space' else 1,2,0 if home else .23,.48 if home else .29)
    if key in ['Left','Right']:arrow(x,y,1 if key=='Right' else -1)
    elif fn:
        center(labels.get(key,key),x,y,11 if key=='Backspace' else 12,'M',.13)
    elif key in K['shift']:
        text(K['shift'][key],x-5.65,y-2.4,10.5,'M',.30)
        center(key,x+1.6,y+1.35,16.3,'M')
    else:
        center(key.upper(),x,y-.1,18.5,'B' if home else 'M',.035)
        if home:rect(x-2.55,y+5.6,5.1,.9,0,.4)
# A short legend leaves a blank wrist area just below the space bar.
line(39,174,258,174,.66,.2)
for x,n,main,sub in [(39,'01','固定紙張','橫向平放，空白鍵朝自己'),(115,'02','對準四角','先移開雙手，讓黑框完整入鏡'),(197,'03','等待鎖定','看到紙張已定位，再開始輕敲')]:
    text(n,x,186,10,'B',.35)
    text(main,x+9,186,10.5,'TCB',.08)
    text(sub,x+9,193,9.15,'TC',.26)
c.showPage();c.save()
print('A4 landscape, pitch',pitch,'mm, keys',len(K['keys']),'ink left',left+.825,'mm')
