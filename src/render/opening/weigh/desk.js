import * as T from 'three';
import { at } from '../well/kit.js';
import { punches } from './type.js';

// The desk is bolted to the sill. Only the green hood leaves the mill material.
export async function desk(hall, cast) {
  const sill = at(hall, new T.Group(), 9, -.25, -1047.5);
  sill.rotation.y = -Math.PI / 2;
  const body = cast.place(sill, 'desk', 0, 0, 0, 0);
  const response = await fetch('./assets/opening/cabinet/wdesk.json');
  if (!response.ok) throw new Error('Missing desk pivots');
  const { shade: [start, count] } = await response.json();
  const hood = new T.BufferGeometry();
  for (const [name, attr] of Object.entries(body.geometry.attributes)) hood.setAttribute(name, attr);
  body.geometry.setDrawRange(0, start);
  hood.setDrawRange(start, count);
  const bank = new T.MeshStandardMaterial({
    name: 'Amsel desk lamp',
    color: 0x165231, emissive: 0x317949, roughness: .21, metalness: .14,
  });
  sill.add(new T.Mesh(hood, bank));
  const ink = punches(sill, 460, 0x281c14);
  ink.stamp('IF IT WEIGHS WRONG', -2.31, 1.79, -1.734, 1.87, .132);
  ink.stamp('DO NOT WEIGH IT AGAIN', -2.31, 1.59, -1.734, 2.21, .132);
  ink.stamp('CALL 44-C', -2.31, 1.4, -1.734, 1.01, .132);
  ink.finish();
  return out => { bank.emissiveIntensity = out ? 0 : 1.72; };
}
