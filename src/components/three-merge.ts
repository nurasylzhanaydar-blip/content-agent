import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Joins all meshes that share a material into one, so the GPU draws a building in a few calls
 * instead of hundreds. Meshes whose names match `keep` stay separate (they are animated).
 */
export function mergeByMaterial(root: THREE.Object3D, keep: (name: string) => boolean): THREE.Group {
  root.updateMatrixWorld(true);
  const out = new THREE.Group();
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (keep(o.name)) {
      const copy = m.clone();
      copy.applyMatrix4(m.matrixWorld.clone().multiply(m.matrix.clone().invert()));
      out.add(copy);
      return;
    }
    const g = m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    const geo = g.index ? g.toNonIndexed() : g;
    geo.applyMatrix4(m.matrixWorld);
    const mat = m.material as THREE.Material;
    groups.set(mat, [...(groups.get(mat) ?? []), geo]);
  });
  for (const [mat, geos] of groups) {
    const merged = mergeGeometries(geos, false);
    if (merged) out.add(new THREE.Mesh(merged, mat));
  }
  return out;
}

