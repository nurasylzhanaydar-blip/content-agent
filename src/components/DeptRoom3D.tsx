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
import type { AgentDef, AgentStatus, Dept } from "@/lib/agents";
import { mergeByMaterial } from "./three-merge";

export type RoomData = {
  agents: AgentDef[];
  status: Record<string, AgentStatus>;
  stats: Record<Dept, string>;
  departments: { id: Dept; name: string; icon: string; about: string }[];
};

const COLORS: Record<Dept, number> = { hq: 0xfbbf24, content: 0x3b82f6, support: 0x10b981, video: 0xa855f7, docs: 0xf59e0b };

type Seat = {
  id: string;
  robot: THREE.Group;
  screen: THREE.MeshBasicMaterial;
  eyes: THREE.MeshStandardMaterial[];
  card: HTMLDivElement;
  phase: number;
};

/** Inside a department: every agent at its desk, its screen showing what it is doing right now. */
export default function DeptRoom3D({ dept, data, lite = false }: { dept: Dept; data: RoomData | null; lite?: boolean }) {
  const mount = useRef<HTMLDivElement>(null);
  const dataRef = useRef<RoomData | null>(null);
  dataRef.current = data;
  const syncRef = useRef<((d: RoomData) => void) | null>(null);

  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    const W = () => host.clientWidth;
    const H = () => host.clientHeight;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !lite });
    } catch {
      host.innerHTML = '<p style="color:#cbd5e1;padding:24px">3D көрініс бұл компьютерде ашылмады.</p>';
      return;
    }
    const color = COLORS[dept];
    renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(W(), H());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = !lite;
    host.appendChild(renderer.domElement);
    const labels = new CSS2DRenderer();
    labels.setSize(W(), H());
    labels.domElement.className = "city3d-labels";
    host.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060b17);
    scene.fog = new THREE.Fog(0x060b17, 40, 90);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.3;

    const camera = new THREE.PerspectiveCamera(40, W() / H(), 0.3, 200);
    // The camera stands inside the room: drag to look around 360°.
    camera.fov = 62;
    camera.updateProjectionMatrix();
    camera.position.set(0, 7.5, 12.5);
    const controls = new OrbitControls(camera, labels.domElement);
    controls.target.set(0, 3.2, 2);
    controls.enableDamping = true;
    controls.minDistance = 3;
    controls.maxDistance = 11.5;
    controls.minPolarAngle = 0.45;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.35;
    controls.addEventListener("start", () => (controls.autoRotate = false));

    scene.add(new THREE.HemisphereLight(0xbfd6ff, 0x0b1020, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(8, 20, 14);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -25, right: 25, top: 20, bottom: -20 });
    scene.add(key);
    const accent = new THREE.PointLight(color, 120, 30, 2);
    accent.position.set(0, 8, -6);
    scene.add(accent);
    const fill = new THREE.PointLight(0xdbeafe, 90, 34, 2);
    fill.position.set(0, 10, 10);
    scene.add(fill);

    // Room: glossy floor, back wall with a neon line, a big wall screen, ceiling light panels.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 34), new THREE.MeshStandardMaterial({ color: 0x0d1626, roughness: 0.25, metalness: 0.6 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(46, 23, 0x1e3a5f, 0x13243b);
    grid.position.y = 0.01;
    scene.add(grid);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0f1b2e, roughness: 0.6, metalness: 0.3 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(46, 16, 0.4), wallMat);
    back.position.set(0, 8, -11);
    back.receiveShadow = true;
    scene.add(back);
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 16, 28), wallMat);
      wall.position.set(side * 23, 8, 2);
      scene.add(wall);
    }
    const front = new THREE.Mesh(new THREE.BoxGeometry(46, 16, 0.4), wallMat);
    front.position.set(0, 8, 16);
    scene.add(front);
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(46, 0.3, 28), wallMat);
    ceiling.position.set(0, 12.6, 2);
    scene.add(ceiling);
    const neon = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), toneMapped: false });
    const line = new THREE.Mesh(new THREE.BoxGeometry(44, 0.12, 0.1), neon);
    line.position.set(0, 0.9, -10.75);
    scene.add(line);
    const line2 = line.clone();
    line2.position.y = 11.2;
    scene.add(line2);
    for (const y of [0.9, 11.2]) {
      const f = line.clone();
      f.position.set(0, y, 15.75);
      scene.add(f);
      for (const side of [-1, 1]) {
        const sl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 27), neon);
        sl.position.set(side * 22.75, y, 2);
        scene.add(sl);
      }
    }
    const wallScreen = new THREE.Mesh(new THREE.PlaneGeometry(16, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.18) }));
    wallScreen.position.set(0, 8, -10.7);
    scene.add(wallScreen);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(16.4, 6.4, 0.1), new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.8, roughness: 0.3 }));
    frame.position.set(0, 8, -10.78);
    scene.add(frame);
    const board = document.createElement("div");
    board.className = "room-board";
    const boardObj = new CSS2DObject(board);
    boardObj.position.set(0, 8.4, -10.6);
    scene.add(boardObj);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xdbeafe, toneMapped: false });
    for (const x of [-12, 0, 12]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(6, 0.08, 1.2), panelMat);
      p.position.set(x, 11.8, 0);
      scene.add(p);
    }

    // Desks for the department's agents.
    const deskMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.35, metalness: 0.2 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.7 });
    const monMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.6 });
    const seats: Seat[] = [];
    let robotTemplate: THREE.Group | null = null;
    const pending: Seat[] = [];
    const dress = (s: Seat) => {
      if (!robotTemplate) return;
      const r = robotTemplate.clone(true);
      r.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.name === "AIO_agent_body") {
          const c = mat.clone();
          c.color.copy(new THREE.Color(0xf1f5f9).lerp(new THREE.Color(color), 0.5));
          m.material = c;
        } else if (mat.name === "AIO_agent_eye") {
          const c = mat.clone();
          m.material = c;
          s.eyes.push(c);
        }
      });
      r.scale.setScalar(2);
      s.robot.add(r);
    };
    let disposed = false;
    new GLTFLoader().load(
      "/models/agent.glb",
      (g) => {
        if (disposed) return;
        robotTemplate = mergeByMaterial(g.scene, () => false);
        pending.splice(0).forEach(dress);
      },
      undefined,
      () => {
        for (const s of pending.splice(0)) {
          const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 1, 4, 10), new THREE.MeshStandardMaterial({ color }));
          body.position.y = 1.2;
          s.robot.add(body);
        }
      },
    );

    const build = (agents: AgentDef[]) => {
      const n = agents.length;
      const perRow = Math.min(n, 4);
      agents.forEach((a, i) => {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const inRow = Math.min(perRow, n - row * perRow);
        const x = (col - (inRow - 1) / 2) * 9;
        const z = -3 + row * 8;
        const desk = new THREE.Group();
        desk.position.set(x, 0, z);
        const top = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 2), deskMat);
        top.position.y = 1.55;
        top.castShadow = top.receiveShadow = true;
        desk.add(top);
        for (const lx of [-2, 2]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 1.8), legMat);
          leg.position.set(lx, 0.75, 0);
          desk.add(leg);
        }
        // Two monitors turned towards the room so their screens are visible.
        const screenMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, toneMapped: false });
        for (const side of [-1, 1]) {
          const mon = new THREE.Group();
          const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.05, 0.08), monMat);
          mon.add(body);
          const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.9), screenMat);
          scr.position.z = 0.045;
          mon.add(scr);
          const stand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.4, 0.1), legMat);
          stand.position.y = -0.7;
          mon.add(stand);
          mon.position.set(side * 1.45, 2.25, 0.35);
          mon.rotation.y = side * -0.5;
          desk.add(mon);
        }
        const keyb = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.45), monMat);
        keyb.position.set(0, 1.66, 0.6);
        desk.add(keyb);
        scene.add(desk);

        // The robot sits behind the desk, facing the room.
        const robot = new THREE.Group();
        robot.position.set(x, 0, z - 1.8);
        scene.add(robot);
        const card = document.createElement("div");
        card.className = "room-card";
        const cardObj = new CSS2DObject(card);
        cardObj.position.set(x, row ? 4.2 : 5.6, z - 1.8);
        scene.add(cardObj);
        const seat: Seat = { id: a.id, robot, screen: screenMat, eyes: [], card, phase: Math.random() * 6 };
        seats.push(seat);
        if (robotTemplate) dress(seat);
        else pending.push(seat);
      });
    };

    const GREEN = new THREE.Color(0x34d399);
    const RED = new THREE.Color(0xf87171);
    const IDLE = new THREE.Color(0x7dd3fc);
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    function sync(d: RoomData) {
      const mine = d.agents.filter((a) => a.dept === dept);
      if (!seats.length) build(mine);
      const dep = d.departments.find((x) => x.id === dept);
      const busy = mine.filter((a) => d.status[a.id]?.state === "working").length;
      board.innerHTML = `<b>${dep?.icon ?? ""} ${esc(dep?.name ?? "")}</b><span>${esc(dep?.about ?? "")}</span><em>${busy ? `● ${busy} агент жұмыста` : "Барлығы дайын, тапсырма күтуде"}</em><small>${esc(d.stats[dept] ?? "")}</small>`;
      for (const s of seats) {
        const def = mine.find((a) => a.id === s.id);
        const st = d.status[s.id];
        const state = st?.state ?? "idle";
        s.card.className = `room-card ${state}`;
        s.card.innerHTML =
          `<b>${def?.avatar ?? ""} ${esc(def?.name ?? s.id)}</b>` +
          `<span>${state === "working" ? `${esc(st.task.slice(0, 70))}<i class="dots"><i></i><i></i><i></i></i>` : state === "error" ? `⚠️ ${esc(st.task.slice(0, 70))}` : esc(def?.role ?? "")}</span>` +
          `<small>${state === "working" ? "жұмыс істеп жатыр" : state === "error" ? "қате" : "бос"} · бүгін ${st?.done ?? 0}</small>`;
        const c = state === "working" ? GREEN : state === "error" ? RED : IDLE;
        for (const e of s.eyes) e.emissive.copy(c);
        s.screen.color.copy(state === "working" ? new THREE.Color(color).multiplyScalar(1.6) : state === "error" ? RED.clone().multiplyScalar(0.8) : new THREE.Color(0x1e293b));
      }
    }
    syncRef.current = sync;
    if (dataRef.current) sync(dataRef.current);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    if (!lite) composer.addPass(new UnrealBloomPass(new THREE.Vector2(W(), H()), 0.5, 0.4, 0.9));
    composer.addPass(new OutputPass());

    const ro = new ResizeObserver(() => {
      camera.aspect = W() / H();
      camera.updateProjectionMatrix();
      renderer.setSize(W(), H());
      composer.setSize(W(), H());
      labels.setSize(W(), H());
    });
    ro.observe(host);

    const timer = new THREE.Timer();
    let frameId = 0;
    const tick = (now?: number) => {
      frameId = requestAnimationFrame(tick);
      if (document.hidden) return;
      timer.update(now);
      const t = timer.getElapsed();
      controls.update();
      const d = dataRef.current;
      for (const s of seats) {
        const working = d?.status[s.id]?.state === "working";
        s.robot.position.y = 0.2 + Math.sin(t * (working ? 7 : 1.5) + s.phase) * (working ? 0.12 : 0.1);
        s.robot.rotation.y = working ? Math.sin(t * 1.3 + s.phase) * 0.35 : 0;
        if (working) s.screen.color.offsetHSL(0, 0, Math.sin(t * 9 + s.phase) * 0.004);
      }
      composer.render();
      labels.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mat = m.material as THREE.Material | THREE.Material[];
          (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
        }
      });
      env.dispose();
      pmrem.dispose();
      composer.dispose();
      renderer.dispose();
      host.innerHTML = "";
      syncRef.current = null;
    };
  }, [dept, lite]);

  useEffect(() => {
    if (data) syncRef.current?.(data);
  }, [data]);

  return <div ref={mount} className="room3d" />;
}
