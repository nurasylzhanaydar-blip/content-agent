"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { AgentDef, AgentStatus, Dept } from "@/lib/agents";

export type CityData = {
  departments: { id: Dept; name: string; icon: string }[];
  agents: AgentDef[];
  status: Record<string, AgentStatus>;
  stats: Record<Dept, string>;
};

/** Where each department stands in the city, its colour and the page it opens. */
const LAYOUT: Record<Dept, { x: number; z: number; color: number; href: string }> = {
  hq: { x: 0, z: 0, color: 0xf5f1e6, href: "/" },
  content: { x: -16, z: -12, color: 0x3b82f6, href: "/content" },
  support: { x: 16, z: -12, color: 0x10b981, href: "/support" },
  video: { x: -16, z: 12, color: 0xa855f7, href: "/video" },
  docs: { x: 16, z: 12, color: 0xf59e0b, href: "/docs" },
};

const GREEN = new THREE.Color(0x34d399);
const RED = new THREE.Color(0xf87171);
const GREY = new THREE.Color(0x94a3b8);

type AgentMesh = {
  id: string;
  dept: Dept;
  group: THREE.Group;
  body: THREE.Mesh<THREE.CapsuleGeometry, THREE.MeshStandardMaterial>;
  ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  label: HTMLDivElement;
  baseY: number;
  phase: number;
};

function label(html: string, cls: string): { obj: CSS2DObject; el: HTMLDivElement } {
  const el = document.createElement("div");
  el.className = cls;
  el.innerHTML = html;
  return { obj: new CSS2DObject(el), el };
}

/** A block of offices with lit windows. */
function officeBlock(w: number, h: number, d: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25, transparent: true, opacity: 0.92 }),
  );
  body.position.y = h / 2;
  g.add(body);
  // Windows: a few rows of small emissive panels on the front and sides.
  const win = new THREE.MeshBasicMaterial({ color: 0xfff7d6 });
  const winGeo = new THREE.PlaneGeometry(0.7, 0.5);
  const rows = Math.floor(h / 1.4);
  for (let r = 0; r < rows; r++) {
    for (let c = -1; c <= 1; c++) {
      if (Math.random() < 0.35) continue;
      const m = new THREE.Mesh(winGeo, win);
      m.position.set(c * (w / 3.2), 1 + r * 1.4, d / 2 + 0.01);
      g.add(m);
      const s = m.clone();
      s.rotation.y = Math.PI / 2;
      s.position.set(w / 2 + 0.01, 1 + r * 1.4, c * (d / 3.2));
      g.add(s);
    }
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.3, d + 0.3), new THREE.MeshStandardMaterial({ color: 0x1f2937 }));
  roof.position.y = h + 0.15;
  g.add(roof);
  return g;
}

/** The head-office tower: a tall white lattice trunk with a golden sphere on top. */
function tower(): { group: THREE.Group; sphere: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial> } {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.2 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 1.2, 24), new THREE.MeshStandardMaterial({ color: 0xcbd5e1 }));
  base.position.y = 0.6;
  g.add(base);
  // Trunk made of several slanted posts that splay out at the top, like branches.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 15, 8), white);
    post.position.set(Math.cos(a) * 0.9, 8.5, Math.sin(a) * 0.9);
    post.rotation.z = Math.cos(a) * -0.08;
    post.rotation.x = Math.sin(a) * 0.08;
    g.add(post);
  }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, 16, 12), white);
  core.position.y = 9;
  g.add(core);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 0.9, 1.6, 16, 1, true), white);
  cup.position.y = 16.6;
  g.add(cup);
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(2.1, 32, 24),
    new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xb45309, emissiveIntensity: 0.4, metalness: 0.8, roughness: 0.25 }),
  );
  sphere.position.y = 19;
  g.add(sphere);
  return { group: g, sphere };
}

export default function City3D({ data, onSelect }: { data: CityData | null; onSelect?: (dept: Dept) => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const dataRef = useRef<CityData | null>(null);
  dataRef.current = data;
  const sceneRef = useRef<{ sync: (d: CityData) => void } | null>(null);

  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    const width = () => host.clientWidth;
    const height = () => host.clientHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    } catch {
      host.innerHTML = '<p style="color:#cbd5e1;padding:24px">3D көрініс бұл компьютерде ашылмады (WebGL жоқ).</p>';
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width(), height());
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const labels = new CSS2DRenderer();
    labels.setSize(width(), height());
    labels.domElement.className = "city3d-labels";
    host.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1622);
    scene.fog = new THREE.Fog(0x0b1622, 70, 140);

    const camera = new THREE.PerspectiveCamera(42, width() / height(), 0.1, 400);
    camera.position.set(45, 42, 46);

    const controls = new OrbitControls(camera, labels.domElement);
    controls.target.set(5, 4, -4);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.35;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minDistance = 25;
    controls.maxDistance = 110;
    controls.addEventListener("start", () => (controls.autoRotate = false));

    scene.add(new THREE.HemisphereLight(0xbcd7ff, 0x0b1622, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(30, 50, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45 });
    scene.add(sun);

    // Ground, streets and plazas.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x13202e }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const grid = new THREE.GridHelper(200, 100, 0x1e3a52, 0x172a3b);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    grid.position.y = 0.01;
    scene.add(grid);
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x1f2d3d });
    for (const d of ["content", "support", "video", "docs"] as Dept[]) {
      const { x, z } = LAYOUT[d];
      const len = Math.hypot(x, z);
      const road = new THREE.Mesh(new THREE.PlaneGeometry(2.4, len), roadMat);
      road.rotation.x = -Math.PI / 2;
      road.rotation.z = -Math.atan2(x, z);
      road.position.set(x / 2, 0.02, z / 2);
      scene.add(road);
    }

    // Buildings and their plazas, clickable.
    const clickable: { mesh: THREE.Object3D; dept: Dept }[] = [];
    const deptLabels: Partial<Record<Dept, HTMLDivElement>> = {};
    const SIZES: Record<Exclude<Dept, "hq">, [number, number, number]> = {
      content: [7, 9, 6],
      support: [6, 7, 6],
      video: [7, 6, 7],
      docs: [6, 8, 6],
    };
    let sphere: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial> | null = null;
    for (const dept of Object.keys(LAYOUT) as Dept[]) {
      const { x, z, color } = LAYOUT[dept];
      const plaza = new THREE.Mesh(
        new THREE.CylinderGeometry(dept === "hq" ? 7 : 8, dept === "hq" ? 7 : 8, 0.25, 40),
        new THREE.MeshStandardMaterial({ color: dept === "hq" ? 0x334155 : 0x1e293b }),
      );
      plaza.position.set(x, 0.12, z);
      plaza.receiveShadow = true;
      scene.add(plaza);

      let b: THREE.Group;
      let top: number;
      if (dept === "hq") {
        const t = tower();
        b = t.group;
        sphere = t.sphere;
        top = 22.5;
      } else {
        const [w, h, d] = SIZES[dept];
        b = officeBlock(w, h, d, color);
        b.position.set(-1.2, 0, -1.5);
        top = h + 2;
      }
      const holder = new THREE.Group();
      holder.add(b);
      holder.position.set(x, 0.25, z);
      holder.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
      });
      scene.add(holder);
      clickable.push({ mesh: holder, dept });
      swapInModel(holder, dept);

      const l = label("", "city3d-dept");
      l.obj.position.set(x, top, z);
      scene.add(l.obj);
      l.el.addEventListener("click", () => onSelect?.(dept));
      deptLabels[dept] = l.el;
    }

    // A Blender model in public/models/<dept>.glb (hq, content, support, video, docs) replaces the built-in building.
    const loader = new GLTFLoader();
    function swapInModel(holder: THREE.Group, dept: Dept) {
      const url = `/models/${dept}.glb`;
      fetch(url, { method: "HEAD" })
        .then((r) => {
          if (!r.ok || !(r.headers.get("content-type") ?? "").includes("model")) return;
          loader.load(url, (gltf) => {
            const model = gltf.scene;
            model.traverse((o) => {
              if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
            });
            // Fit the model to roughly the size of the built-in building.
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const target = dept === "hq" ? 22 : 9;
            model.scale.setScalar(target / Math.max(size.y, 0.001));
            const fitted = new THREE.Box3().setFromObject(model);
            model.position.y -= fitted.min.y;
            holder.clear();
            holder.add(model);
          });
        })
        .catch(() => {});
    }

    // Agents: little figures standing on each plaza.
    const agents: AgentMesh[] = [];
    const capsule = new THREE.CapsuleGeometry(0.45, 0.8, 4, 10);
    const head = new THREE.SphereGeometry(0.38, 16, 12);
    const ringGeo = new THREE.TorusGeometry(0.85, 0.07, 8, 32);
    const placeAgents = (defs: AgentDef[]) => {
      const byDept = new Map<Dept, AgentDef[]>();
      for (const a of defs) byDept.set(a.dept, [...(byDept.get(a.dept) ?? []), a]);
      for (const [dept, list] of byDept) {
        const { x, z, color } = LAYOUT[dept];
        list.forEach((a, i) => {
          const angle = dept === "hq" ? Math.PI * 0.25 : Math.PI * 0.15 + (i / Math.max(list.length, 1)) * Math.PI * 0.9;
          const r = dept === "hq" ? 5 : 5.6;
          const ax = x + Math.cos(angle) * r;
          const az = z + Math.sin(angle) * r;
          const group = new THREE.Group();
          const body = new THREE.Mesh(capsule, new THREE.MeshStandardMaterial({ color: dept === "hq" ? 0xfbbf24 : color, roughness: 0.5 }));
          body.position.y = 0.85;
          body.castShadow = true;
          group.add(body);
          const h = new THREE.Mesh(head, new THREE.MeshStandardMaterial({ color: 0xf1d3b3 }));
          h.position.y = 1.9;
          group.add(h);
          const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: GREY, transparent: true, opacity: 0.9 }));
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.3;
          group.add(ring);
          group.position.set(ax, 0.25, az);
          group.lookAt(x, 0.25, z);
          scene.add(group);
          const l = label("", "city3d-agent");
          l.obj.position.set(0, 2.9, 0);
          group.add(l.obj);
          agents.push({ id: a.id, dept, group, body, ring, label: l.el, baseY: 0.25, phase: Math.random() * Math.PI * 2 });
        });
      }
    };

    // Data packets flying between the tower and busy departments.
    const packets: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; speed: number }[] = [];
    const packetGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const spawnPacket = (dept: Dept) => {
      const { x, z, color } = LAYOUT[dept];
      const out = Math.random() < 0.5;
      const a = new THREE.Vector3(0, 1.2, 0);
      const b = new THREE.Vector3(x, 1.2, z);
      const mesh = new THREE.Mesh(packetGeo, new THREE.MeshBasicMaterial({ color }));
      scene.add(mesh);
      packets.push({ mesh, from: out ? a : b, to: out ? b : a, t: 0, speed: 0.25 + Math.random() * 0.2 });
    };

    const sync = (d: CityData) => {
      if (agents.length === 0) placeAgents(d.agents);
      for (const dep of d.departments) {
        const el = deptLabels[dep.id];
        if (!el) continue;
        const busy = d.agents.filter((a) => a.dept === dep.id && d.status[a.id]?.state === "working").length;
        el.innerHTML = `<b>${dep.icon} ${dep.name}</b>${busy ? ` <span class="busy">● ${busy} жұмыста</span>` : ""}<small>${d.stats[dep.id] ?? ""}</small>`;
      }
      for (const a of agents) {
        const def = d.agents.find((x) => x.id === a.id);
        const s = d.status[a.id];
        const state = s?.state ?? "idle";
        a.ring.material.color.copy(state === "working" ? GREEN : state === "error" ? RED : GREY);
        a.body.material.emissive.setHex(state === "working" ? 0x0f5132 : 0x000000);
        a.label.className = `city3d-agent ${state}`;
        a.label.innerHTML = state === "idle" ? `${def?.avatar ?? ""}` : `${def?.avatar ?? ""} ${def?.name ?? a.id}${state === "working" && s?.task ? `<small>${s.task.slice(0, 48)}</small>` : ""}`;
        a.label.title = def?.name ?? a.id;
      }
    };
    sceneRef.current = { sync };
    if (dataRef.current) sync(dataRef.current);

    // Clicking a building opens its department.
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downAt = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (downAt = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return; // it was a drag
      const rect = labels.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects(clickable.map((c) => c.mesh), true)[0];
      if (!hit) return;
      const c = clickable.find((x) => {
        let o: THREE.Object3D | null = hit.object;
        while (o) {
          if (o === x.mesh) return true;
          o = o.parent;
        }
        return false;
      });
      if (c) onSelect?.(c.dept);
    };
    labels.domElement.addEventListener("pointerdown", onDown);
    labels.domElement.addEventListener("pointerup", onUp);

    const onResize = () => {
      camera.aspect = width() / height();
      camera.updateProjectionMatrix();
      renderer.setSize(width(), height());
      labels.setSize(width(), height());
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(host);

    const clock = new THREE.Clock();
    let lastSpawn = 0;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (document.hidden) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const t = clock.elapsedTime;
      controls.update();
      if (sphere) sphere.rotation.y += dt * 0.3;

      const d = dataRef.current;
      for (const a of agents) {
        const working = d?.status[a.id]?.state === "working";
        a.group.position.y = a.baseY + (working ? Math.abs(Math.sin(t * 5 + a.phase)) * 0.45 : 0);
        a.ring.scale.setScalar(working ? 1 + Math.sin(t * 4 + a.phase) * 0.15 : 1);
      }
      // A new packet every ~0.7 s along the road of each busy department.
      if (d && t - lastSpawn > 0.7) {
        lastSpawn = t;
        for (const dep of ["content", "support", "video", "docs"] as Dept[]) {
          if (d.agents.some((a) => a.dept === dep && d.status[a.id]?.state === "working")) spawnPacket(dep);
        }
      }
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        p.t += dt * p.speed;
        p.mesh.position.lerpVectors(p.from, p.to, p.t);
        p.mesh.position.y = 1.2 + Math.sin(p.t * Math.PI) * 3;
        if (p.t >= 1) {
          scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          packets.splice(i, 1);
        }
      }
      renderer.render(scene, camera);
      labels.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      labels.domElement.removeEventListener("pointerdown", onDown);
      labels.domElement.removeEventListener("pointerup", onUp);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mat = m.material as THREE.Material | THREE.Material[];
          (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
        }
      });
      renderer.dispose();
      host.innerHTML = "";
      sceneRef.current = null;
    };
  }, [onSelect]);

  useEffect(() => {
    if (data) sceneRef.current?.sync(data);
  }, [data]);

  return <div ref={mount} className="city3d" />;
}
