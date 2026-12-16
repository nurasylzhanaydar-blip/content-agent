"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { mergeByMaterial } from "./three-merge";
import type { AgentDef, AgentStatus, Dept } from "@/lib/agents";

export type CityData = {
  departments: { id: Dept; name: string; icon: string }[];
  agents: AgentDef[];
  status: Record<string, AgentStatus>;
  stats: Record<Dept, string>;
  links?: { id: number; from: string; to: string }[];
};

/**
 * Where each department stands in the city and its colour.
 * The buildings themselves are Blender models in public/models/<dept>.glb (agents use agent.glb).
 */
const LAYOUT: Record<Dept, { x: number; z: number; color: number; scale: number }> = {
  hq: { x: 0, z: 0, color: 0xfbbf24, scale: 0.75 },
  content: { x: -32, z: -26, color: 0x3b82f6, scale: 1 },
  support: { x: 32, z: -26, color: 0x10b981, scale: 1 },
  video: { x: -32, z: 26, color: 0xa855f7, scale: 1 },
  docs: { x: 32, z: 26, color: 0xf59e0b, scale: 1 },
};
const DEPTS = Object.keys(LAYOUT) as Dept[];
const BRANCHES = DEPTS.filter((d) => d !== "hq");

const GREEN = new THREE.Color(0x34d399);
const RED = new THREE.Color(0xf87171);
const IDLE = new THREE.Color(0x7dd3fc);

type AgentMesh = {
  id: string;
  dept: Dept;
  group: THREE.Group;
  robot: THREE.Group;
  eyes: THREE.MeshStandardMaterial[];
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  label: HTMLDivElement;
  phase: number;
};

function label(cls: string): { obj: CSS2DObject; el: HTMLDivElement } {
  const el = document.createElement("div");
  el.className = cls;
  return { obj: new CSS2DObject(el), el };
}

/** A glowing material that stays bright enough for the bloom pass. */
function glow(color: number, boost = 2.2) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(boost), toneMapped: false });
}

/** Night sky: a gradient dome with stars. */
function sky(scene: THREE.Scene) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(380, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x02050d) },
        mid: { value: new THREE.Color(0x0a1733) },
        horizon: { value: new THREE.Color(0x2a1f4d) },
      },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader:
        "uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; varying vec3 vP;" +
        "void main(){ float h = clamp(vP.y,0.0,1.0); vec3 c = mix(horizon, mid, smoothstep(0.0,0.18,h)); c = mix(c, top, smoothstep(0.18,0.75,h)); gl_FragColor = vec4(c,1.0); }",
    }),
  );
  scene.add(dome);
  const n = 1400;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * Math.PI * 2;
    const v = 0.08 + Math.random() * 0.9;
    const r = 340;
    pos.set([r * Math.cos(u) * Math.sqrt(1 - v * v), r * v, r * Math.sin(u) * Math.sqrt(1 - v * v)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe3ff, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false })));
}

/** Ground, glowing avenues from the tower to each department and a ring road. */
function city(scene: THREE.Scene) {
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(240, 64),
    new THREE.MeshStandardMaterial({ color: 0x0a1422, roughness: 0.55, metalness: 0.4 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(240, 60, 0x1b3350, 0x12233a);
  const gm = grid.material as THREE.Material;
  gm.transparent = true;
  gm.opacity = 0.35;
  grid.position.y = 0.02;
  scene.add(grid);

  const asphalt = new THREE.MeshStandardMaterial({ color: 0x111c2b, roughness: 0.4, metalness: 0.5 });
  for (const d of BRANCHES) {
    const { x, z, color } = LAYOUT[d];
    const dist = Math.hypot(x, z);
    const start = 19;
    const end = dist - 9;
    const len = end - start;
    const angle = Math.atan2(x, z);
    const road = new THREE.Group();
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(6, len), asphalt);
    surface.rotation.x = -Math.PI / 2;
    surface.receiveShadow = true;
    road.add(surface);
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, len), glow(color, 1.6));
      edge.position.set(side * 3, 0.05, 0);
      road.add(edge);
    }
    road.rotation.y = angle;
    const mid = (start + end) / 2;
    road.position.set(Math.sin(angle) * mid, 0.04, Math.cos(angle) * mid);
    scene.add(road);
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(15.5, 19, 96), asphalt);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.receiveShadow = true;
  scene.add(ring);
  for (const r of [15.5, 19]) {
    const line = new THREE.Mesh(new THREE.TorusGeometry(r, 0.08, 6, 128), glow(0x67e8f9, 1.4));
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.06;
    scene.add(line);
  }
}

/** Simple stand-in shown until (or if) a Blender model cannot be loaded. */
function placeholder(dept: Dept): THREE.Object3D {
  const h = dept === "hq" ? 30 : 16;
  const m = new THREE.Mesh(
    dept === "hq" ? new THREE.CylinderGeometry(1.5, 3, h, 16) : new THREE.BoxGeometry(9, h, 8),
    new THREE.MeshStandardMaterial({ color: LAYOUT[dept].color, metalness: 0.6, roughness: 0.2, transparent: true, opacity: 0.35 }),
  );
  m.position.y = h / 2;
  return m;
}

export default function City3D({ data, onSelect, lite = false, onSlow, focus = null }: { data: CityData | null; onSelect?: (dept: Dept) => void; lite?: boolean; onSlow?: () => void; focus?: Dept | null }) {
  const mount = useRef<HTMLDivElement>(null);
  const dataRef = useRef<CityData | null>(null);
  dataRef.current = data;
  const sceneRef = useRef<{ sync: (d: CityData) => void; fly: (d: Dept | null) => void } | null>(null);
  const focusRef = useRef<Dept | null>(focus);
  focusRef.current = focus;

  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    const width = () => host.clientWidth;
    const height = () => host.clientHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !lite, powerPreference: "high-performance" });
    } catch {
      host.innerHTML = '<p style="color:#cbd5e1;padding:24px">3D көрініс бұл компьютерде ашылмады (WebGL жоқ).</p>';
      return;
    }
    const dpr = lite ? 1 : Math.min(window.devicePixelRatio, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width(), height());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !lite;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const labels = new CSS2DRenderer();
    labels.setSize(width(), height());
    labels.domElement.className = "city3d-labels";
    host.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0b1630, 0.0055);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.35;

    const camera = new THREE.PerspectiveCamera(38, width() / height(), 0.5, 900);
    camera.position.set(0, 66, 112);

    const controls = new OrbitControls(camera, labels.domElement);
    controls.target.set(0, 6, 0);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.25;
    controls.maxPolarAngle = Math.PI / 2.12;
    controls.minDistance = 12;
    controls.maxDistance = 220;
    controls.zoomSpeed = 1.2;
    // Camera flight: to a building (orbit 360° around it) or back to the whole city.
    let goal: { target: THREE.Vector3; cam: THREE.Vector3 } | null = null;
    controls.addEventListener("start", () => {
      controls.autoRotate = false;
      goal = null;
    });
    function fly(dept: Dept | null) {
      if (!dept) {
        goal = { target: new THREE.Vector3(0, 6, 0), cam: new THREE.Vector3(0, 66, 112) };
        controls.autoRotateSpeed = 0.25;
      } else {
        const { x, z } = LAYOUT[dept];
        const out = new THREE.Vector2(x, z);
        if (out.lengthSq() < 1) out.set(0, 1);
        out.normalize();
        const near = dept === "hq" ? 62 : 44;
        goal = { target: new THREE.Vector3(x, dept === "hq" ? 16 : 10, z), cam: new THREE.Vector3(x + out.x * near, dept === "hq" ? 34 : 24, z + out.y * near) };
        controls.autoRotateSpeed = 0.8;
      }
      controls.autoRotate = true;
    }

    scene.add(new THREE.HemisphereLight(0x9ec5ff, 0x0b1020, 0.55));
    const moon = new THREE.DirectionalLight(0xc7dcff, 1.2);
    moon.position.set(-50, 90, 40);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    moon.shadow.bias = -0.0004;
    Object.assign(moon.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 260 });
    scene.add(moon);
    const warm = new THREE.PointLight(0xffb347, 260, 60, 2);
    warm.position.set(0, 30, 0);
    scene.add(warm);

    sky(scene);
    city(scene);

    // Post-processing: bloom makes the neon strips, screens and the golden sphere glow.
    const composer = new EffectComposer(renderer);
    composer.setPixelRatio(Math.min(dpr, 1.25));
    composer.setSize(width(), height());
    composer.addPass(new RenderPass(scene, camera));
    if (!lite) composer.addPass(new UnrealBloomPass(new THREE.Vector2(width(), height()), 0.55, 0.4, 0.92));
    composer.addPass(new OutputPass());

    // Buildings: Blender models, clickable, each with a floating label.
    const loader = new GLTFLoader();
    const clickable: { mesh: THREE.Object3D; dept: Dept }[] = [];
    const deptLabels: Partial<Record<Dept, { el: HTMLDivElement; obj: CSS2DObject }>> = {};
    const beacons: THREE.Mesh[] = [];
    let hqSphere: THREE.Object3D | null = null;
    let disposed = false;

    for (const dept of DEPTS) {
      const { x, z, scale, color } = LAYOUT[dept];
      const holder = new THREE.Group();
      holder.position.set(x, 0, z);
      const stand = placeholder(dept);
      holder.add(stand);
      scene.add(holder);
      clickable.push({ mesh: holder, dept });

      const l = label("city3d-dept");
      l.obj.position.set(x, dept === "hq" ? 38 : 26, z);
      scene.add(l.obj);
      l.el.dataset.dept = dept;
      deptLabels[dept] = l;

      // A soft pool of light under each department in its colour.
      const pool = new THREE.Mesh(
        new THREE.CircleGeometry(dept === "hq" ? 16 : 13, 48),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.05, depthWrite: false }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.05, z);
      scene.add(pool);

      loader.load(
        `/models/${dept}.glb`,
        (gltf) => {
          if (disposed) return;
          const model = mergeByMaterial(gltf.scene, (n) => n.startsWith("HQ_Sphere"));
          model.scale.setScalar(scale);
          model.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.castShadow = true;
            m.receiveShadow = true;
            // Blender's emission strengths are tuned for Eevee; tame them so only the neon really glows.
            const mat = m.material as THREE.MeshStandardMaterial;
            if (mat.emissiveIntensity > 1) mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 3) * 0.6;
            else if (mat.emissiveIntensity > 0) mat.emissiveIntensity *= 0.5;
            if (o.name.startsWith("HQ_Sphere")) hqSphere = o;
          });
          holder.remove(stand);
          holder.add(model);
          const box = new THREE.Box3().setFromObject(model);
          l.obj.position.y = box.max.y + 3;
          // A beam of light from the roof that pulses while the department works.
          if (dept !== "hq") {
            const beam = new THREE.Mesh(
              new THREE.CylinderGeometry(0.25, 1.4, 60, 16, 1, true),
              new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
            );
            beam.position.set(x, box.max.y + 30, z);
            beam.visible = false;
            beam.userData.dept = dept;
            scene.add(beam);
            beacons.push(beam);
          }
        },
        undefined,
        () => {
          /* keep the stand-in */
        },
      );
    }

    // Agents: Blender robots hovering around their department, tinted in its colour.
    const agents: AgentMesh[] = [];
    const ringGeo = new THREE.RingGeometry(0.95, 1.2, 40);
    let robotTemplate: THREE.Group | null = null;
    let robotFailed = false;
    const pendingRobots: AgentMesh[] = [];
    const capsuleRobot = (a: AgentMesh) => {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.6, 1.2, 4, 12), new THREE.MeshStandardMaterial({ color: LAYOUT[a.dept].color }));
      body.position.y = 1.4;
      a.robot.add(body);
    };
    const dressRobot = (a: AgentMesh) => {
      if (!robotTemplate) return;
      const r = robotTemplate.clone(true);
      const tint = new THREE.Color(LAYOUT[a.dept].color);
      r.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.name === "AIO_agent_body") {
          const c = mat.clone();
          c.color.copy(new THREE.Color(0xf1f5f9).lerp(tint, 0.55));
          m.material = c;
        } else if (mat.name === "AIO_agent_eye") {
          const c = mat.clone();
          m.material = c;
          a.eyes.push(c);
        }
      });
      r.scale.setScalar(1.5);
      a.robot.clear();
      a.robot.add(r);
    };
    loader.load(
      "/models/agent.glb",
      (gltf) => {
        if (disposed) return;
        robotTemplate = mergeByMaterial(gltf.scene, () => false);
        pendingRobots.splice(0).forEach(dressRobot);
        if (dataRef.current) sync(dataRef.current);
      },
      undefined,
      () => {
        robotFailed = true;
        pendingRobots.splice(0).forEach(capsuleRobot);
      },
    );

    const placeAgents = (defs: AgentDef[]) => {
      const byDept = new Map<Dept, AgentDef[]>();
      for (const a of defs) byDept.set(a.dept, [...(byDept.get(a.dept) ?? []), a]);
      for (const [dept, list] of byDept) {
        const { x, z } = LAYOUT[dept];
        const toCenter = Math.atan2(-z, -x);
        list.forEach((a, i) => {
          let ax: number, az: number;
          if (dept === "hq") {
            const ang = Math.PI * 0.25 + (i - (list.length - 1) / 2) * 0.25;
            ax = Math.cos(ang) * 13;
            az = Math.sin(ang) * 13;
          } else {
            // In an arc on the side of the building that faces the tower.
            const spread = 1.3;
            const ang = toCenter + (list.length === 1 ? 0 : (i / (list.length - 1) - 0.5) * spread);
            ax = x + Math.cos(ang) * 11.5;
            az = z + Math.sin(ang) * 11.5;
          }
          const group = new THREE.Group();
          group.position.set(ax, 0, az);
          if (dept === "hq") group.lookAt(ax * 3, 0, az * 3);
          else group.lookAt(0, 0, 0);
          const robot = new THREE.Group();
          group.add(robot);
          const ring = new THREE.Mesh(
            ringGeo,
            new THREE.MeshBasicMaterial({ color: IDLE.clone(), transparent: true, opacity: 0.9, toneMapped: false, side: THREE.DoubleSide }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.08;
          group.add(ring);
          const l = label("city3d-agent");
          l.obj.position.set(0, 4.6, 0);
          group.add(l.obj);
          scene.add(group);
          const am: AgentMesh = { id: a.id, dept, group, robot, eyes: [], ring, label: l.el, phase: Math.random() * Math.PI * 2 };
          agents.push(am);
          if (robotTemplate) dressRobot(am);
          else if (robotFailed) capsuleRobot(am);
          else pendingRobots.push(am);
        });
      }
    };

    // Light packets flying between the tower and busy departments.
    const packets: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; speed: number }[] = [];
    const packetGeo = new THREE.SphereGeometry(0.45, 12, 10);
    const point = (d: Dept) => new THREE.Vector3(LAYOUT[d].x, d === "hq" ? 26 : 14, LAYOUT[d].z);
    const sendPacket = (from: Dept, to: Dept, color: number, size = 1) => {
      const mesh = new THREE.Mesh(packetGeo, glow(color, 3));
      mesh.scale.setScalar(size);
      scene.add(mesh);
      packets.push({ mesh, from: point(from), to: point(to), t: 0, speed: 0.3 + Math.random() * 0.15 });
    };
    const spawnPacket = (dept: Dept) => (Math.random() < 0.5 ? sendPacket("hq", dept, LAYOUT[dept].color) : sendPacket(dept, "hq", LAYOUT[dept].color));
    // Hand-overs between departments (a clip to content, client questions to content...): a bigger packet.
    const seenLinks = new Set<number>();
    let linksPrimed = false;

    function sync(d: CityData) {
      if (agents.length === 0) placeAgents(d.agents);
      for (const l of d.links ?? []) {
        if (seenLinks.has(l.id)) continue;
        seenLinks.add(l.id);
        if (!linksPrimed || !(l.from in LAYOUT) || !(l.to in LAYOUT)) continue;
        for (let k = 0; k < 3; k++) setTimeout(() => sendPacket(l.from as Dept, l.to as Dept, LAYOUT[l.from as Dept].color, 1.8), k * 350);
      }
      linksPrimed = true;
      for (const dep of d.departments) {
        const l = deptLabels[dep.id];
        if (!l) continue;
        const busy = d.agents.filter((a) => a.dept === dep.id && d.status[a.id]?.state === "working").length;
        l.el.style.setProperty("--accent", `#${LAYOUT[dep.id].color.toString(16).padStart(6, "0")}`);
        l.el.innerHTML = `<b>${dep.icon} ${dep.name}</b>${busy ? ` <span class="busy">● ${busy} жұмыста</span>` : ""}<small>${d.stats[dep.id] ?? ""}</small>`;
      }
      for (const a of agents) {
        const def = d.agents.find((x) => x.id === a.id);
        const s = d.status[a.id];
        const state = s?.state ?? "idle";
        const c = state === "working" ? GREEN : state === "error" ? RED : IDLE;
        a.ring.material.color.copy(c).multiplyScalar(state === "idle" ? 0.8 : 2);
        for (const e of a.eyes) e.emissive.copy(c);
        a.label.className = `city3d-agent ${state}`;
        a.label.innerHTML =
          state === "idle"
            ? `${def?.avatar ?? ""}`
            : `${def?.avatar ?? ""} ${def?.name ?? a.id}${state === "working" && s?.task ? `<small>${s.task.slice(0, 48)}</small>` : ""}`;
        a.label.title = def?.name ?? a.id;
      }
    }
    sceneRef.current = { sync, fly };
    if (focusRef.current) fly(focusRef.current);
    if (dataRef.current) sync(dataRef.current);

    // Clicking a building opens its department.
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downAt = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (downAt = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return; // it was a drag
      // The orbit controls capture the pointer, so find a clicked label by position.
      const tag = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>("[data-dept]")).find(Boolean);
      if (tag?.dataset.dept) return onSelect?.(tag.dataset.dept as Dept);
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
      composer.setSize(width(), height());
      labels.setSize(width(), height());
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(host);

    const timer = new THREE.Timer();
    let lastSpawn = 0;
    let frame = 0;
    // Watch the frame rate for a few seconds; on a weak computer ask for the light mode.
    let probeFrames = 0;
    let probeTime = 0;
    const tick = (now?: number) => {
      frame = requestAnimationFrame(tick);
      if (document.hidden) return;
      timer.update(now);
      const dt = Math.min(timer.getDelta(), 0.1);
      const t = timer.getElapsed();
      if (!lite && t > 4 && probeFrames >= 0) {
        probeFrames++;
        probeTime += dt;
        if (probeFrames === 120) {
          if (probeTime / probeFrames > 1 / 28) onSlow?.();
          probeFrames = -1;
        }
      }
      if (goal) {
        const k = Math.min(1, dt * 2.2);
        controls.target.lerp(goal.target, k);
        camera.position.lerp(goal.cam, k);
        if (camera.position.distanceTo(goal.cam) < 0.3) goal = null;
      }
      controls.update();
      if (hqSphere) hqSphere.rotation.y += dt * 0.25;
      warm.intensity = 240 + Math.sin(t * 1.5) * 50;

      const d = dataRef.current;
      const busyDept = (dep: Dept) => !!d && d.agents.some((a) => a.dept === dep && d.status[a.id]?.state === "working");
      for (const a of agents) {
        const working = d?.status[a.id]?.state === "working";
        a.robot.position.y = 0.35 + Math.sin(t * (working ? 6 : 1.6) + a.phase) * (working ? 0.35 : 0.15);
        a.robot.rotation.y = working ? Math.sin(t * 2 + a.phase) * 0.6 : 0;
        a.ring.scale.setScalar(working ? 1 + Math.sin(t * 5 + a.phase) * 0.18 : 1);
      }
      for (const b of beacons) {
        const m = b.material as THREE.MeshBasicMaterial;
        const target = busyDept(b.userData.dept as Dept) ? 0.18 + Math.sin(t * 3) * 0.06 : 0;
        m.opacity += (target - m.opacity) * Math.min(1, dt * 3);
        b.visible = m.opacity > 0.005;
      }
      // A new packet every ~0.6 s for each busy department.
      if (d && t - lastSpawn > 0.6) {
        lastSpawn = t;
        for (const dep of BRANCHES) if (busyDept(dep)) spawnPacket(dep);
      }
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        p.t += dt * p.speed;
        p.mesh.position.lerpVectors(p.from, p.to, p.t);
        p.mesh.position.y += Math.sin(p.t * Math.PI) * 12;
        if (p.t >= 1) {
          scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          packets.splice(i, 1);
        }
      }
      composer.render();
      labels.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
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
      envTex.dispose();
      pmrem.dispose();
      composer.dispose();
      renderer.dispose();
      host.innerHTML = "";
      sceneRef.current = null;
    };
  }, [onSelect, lite, onSlow]);

  useEffect(() => {
    if (data) sceneRef.current?.sync(data);
  }, [data]);

  useEffect(() => {
    sceneRef.current?.fly(focus);
  }, [focus]);

  return <div ref={mount} className="city3d" />;
}
