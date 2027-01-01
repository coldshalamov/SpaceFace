"""Rigid bodies are closed Sculta castings. Sort once and store ranges in the resting mesh."""
import json
import numpy as np

def pack(out,name,chunks):
    ranges={}
    all_data=[]
    start=0
    for key,rows in chunks.items():
        data=np.asarray(rows,dtype='<f4')
        all_data.append(data)
        # Volume centroid of the union of manufactured stock, counting overlaps as weld.
        a,b,c=data[:,:3].astype(float).reshape(-1,3,3).transpose(1,0,2)
        volume=np.einsum('ij,ij->i',a,np.cross(b,c))
        if 'Far' not in name:
            pivot=np.average((a+b+c)/4,axis=0,weights=volume)
            ranges[key]=[start,len(rows),*pivot.round(5)]
        start+=len(rows)
    if ranges:
        (out/(name+'.json')).write_text(json.dumps(ranges,indent=2)+'\n')
    target=out/(name+'.bin')
    packed=np.concatenate(all_data).tobytes()
    if not target.exists() or target.read_bytes()!=packed:
        swap=target.with_suffix('.part')
        swap.write_bytes(packed)
        swap.replace(target)

