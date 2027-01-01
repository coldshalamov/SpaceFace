import math
parts = []
joint='whole'
def mark(key):
    global joint
    joint=key
def add(m,cmd):
    parts.append(f'p{len(parts)}m{m}_{joint} = {cmd}')
def bevel(b):
    return f' | bevel(all,{b})' if b else ''
def plate(m,x,y,z,w,h,d,b=0,c=0):
    if c:
        a,l=w/2,h/2
        poly(m,[(x+i,y+j) for i,j in [(-a+c,-l),(a-c,-l),(a,-l+c),(a,l-c),
             (a-c,l),(-a+c,l),(-a,l-c),(-a,-l+c)]],z,d,b)
    else:
        add(m,f'box({w},{d},{h}){bevel(b)} | move({x},{-z},{y})')
def poly(m,p,z,d,b=0):
    add(m,f'extrude2d({p},{-z-d/2},{-z+d/2},plane="xz"){bevel(b)}')
def pin(m,x,y,z,r,d,n=8,axis='y'):
    add(m,f'cyl({r},{d},segs={n},axis={axis}) | move({x},{-z},{y})')
def tube(m,r,*p,n=6):
    add(m,f'tube({[(x,-z,y) for x,y,z in p]},r={r},segs={n})')
def brace(m,a,b,z,w,d,lip=0):
    x,y=a
    dx,dy=b[0]-x,b[1]-y
    l=math.hypot(dx,dy)
    u,v=-dy*w/(2*l),dx*w/(2*l)
    poly(m,[(x+u,y+v),(x-u,y-v),(x+dx-u,y+dy-v),(x+dx+u,y+dy+v)],z,d,lip)

