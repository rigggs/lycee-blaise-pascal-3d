import json, sys  # usage : python3 -I detect_vegetation.py <vue_aerienne> <veg.json>  (calage prévu pour la capture Google Maps : pixel = (949 + x/0.163, 622 - y/0.163))
from PIL import Image
import numpy as np
from scipy import ndimage as nd
CX,CY,M=949,622,0.163
im=Image.open(sys.argv[1]).convert('RGB'); a=np.asarray(im).astype(int)
R,G,B=a[...,0],a[...,1],a[...,2]
H,W=R.shape
valid=np.zeros_like(R,bool); valid[140:1035,92:1915]=True
# masquer les éléments d'interface (barre de recherche, boutons)
for (x0,y0,x1,y1) in [(110,160,600,220),(640,160,1760,210),(110,915,215,1015),(1710,860,1900,1020),(1800,150,1910,215),(540,1020,1915,1040),(1840,860,1910,980)]: valid[y0:y1,x0:x1]=False
tree=valid&(G>R+5)&(G>B+5)&(G<150)&((R+G+B)<330)
grass=valid&~tree&(((R>140)&(G>120)&(B<120)&(R-B>45))|((G>R+8)&(G>B+15)&(G>=110)))
tree=nd.binary_opening(tree,iterations=2); grass=nd.binary_opening(nd.binary_closing(grass,iterations=3),iterations=3)
out=np.zeros((H,W,3),'uint8'); out[...]=(a*0.35).astype('uint8'); out[grass]=[230,200,60]; out[tree]=[0,200,0]
Image.fromarray(out).save('veg.png')
def toM(px,py): return [round((px-CX)*M,2), round((CY-py)*M,2)]
lab,n=nd.label(tree); trees=[]
for i,sl in enumerate(nd.find_objects(lab)):
    m=(lab[sl]==i+1); area=m.sum()*M*M
    if area<6: continue
    ys,xs=np.nonzero(m); 
    # gros bosquets : on les découpe en plusieurs arbres
    r=(area/np.pi)**.5
    if r<4.5: trees.append(toM(xs.mean()+sl[1].start, ys.mean()+sl[0].start)+[round(r,1)])
    else:
        step=int(7/M)
        for yy in range(0,m.shape[0],step):
            for xx in range(0,m.shape[1],step):
                sub=m[yy:yy+step,xx:xx+step]
                if sub.mean()>0.45:
                    sy,sx=np.nonzero(sub); trees.append(toM(xx+sx.mean()+sl[1].start, yy+sy.mean()+sl[0].start)+[3.4])
lab,n=nd.label(grass); lawns=[]
import shapely.geometry as sg
from skimage import measure
for i in range(1,n+1):
    m=(lab==i)
    if m.sum()*M*M<25: continue
    cs=measure.find_contours(np.pad(m,1).astype(float),0.5)
    c=max(cs,key=len)
    poly=sg.Polygon([toM(p[1]-1,p[0]-1) for p in c]).buffer(0).simplify(0.8)
    if poly.geom_type!='Polygon' or poly.area<25: continue
    lawns.append([[round(x,1),round(y,1)] for x,y in list(sg.polygon.orient(poly,1.0).exterior.coords)[:-1]])
print(len(trees),'trees',len(lawns),'lawns')
json.dump({'trees':trees,'lawns':lawns},open(sys.argv[2],'w'))
