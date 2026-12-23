import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ContainerLoad, PlacedBox, UnitSystem } from '../types';
import { cmToDisplay, dimUnitLabel, formatDims, kgToDisplay, weightUnitLabel } from '../engine/units';
import type { CapturedViews } from './ReportModal';

export type CameraPreset = 'iso' | 'front' | 'side' | 'top' | 'door';

export interface Viewport3DHandle {
  setCameraPreset: (preset: CameraPreset) => void;
  captureScreenshot: () => string;
  captureFourViews: () => CapturedViews;
}

interface Viewport3DProps {
  load: ContainerLoad;
  visibleStep: number;
  selectedId: string | null;
  hiddenItemIds: Set<string>;
  showWalls: boolean;
  showLabels: boolean;
  showCog: boolean;
  showAxles: boolean;
  wireframe: boolean;
  issueIds: Set<string>;
  unit: UnitSystem;
  onSelectBox: (instanceId: string | null) => void;
}

interface HoverInfo {
  box: PlacedBox;
  x: number;
  y: number;
}

const SCALE = 0.01; // 1 cm = 0.01 scene units (1m = 1 unit)

function createFloorTexture(category: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  if (category === 'india-rail') {
    ctx.fillStyle = '#d8dee6';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 512; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
  } else {
    // Clean timber plank / plywood container floor
    ctx.fillStyle = '#e5dccb';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 42) {
      ctx.fillStyle = (y / 42) % 2 === 0 ? 'rgba(180,155,115,0.12)' : 'rgba(255,255,255,0.1)';
      ctx.fillRect(0, y, 512, 42);
      ctx.strokeStyle = 'rgba(120, 95, 65, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLabelSprite(text: string, bgColor = '#0f172a'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 48, 12);
  ctx.fill();

  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.1, 0.275, 1);
  return sprite;
}

function createBoxFaceTexture(
  box: PlacedBox,
  cache: Map<string, THREE.CanvasTexture>,
): THREE.CanvasTexture {
  const key = `${box.sku}|${box.color}|${box.priority}|${box.keepUpright}|${box.fragile}|${box.nonStackable}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Base matte-satin surface
  ctx.fillStyle = box.color;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle top light / bottom shade bevel for physical depth
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.16)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Tape seam strip near top
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(18, 18, 220, 14);

  // Crisp inner card badge
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.roundRect(22, 82, 212, 92, 10);
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px "JetBrains Mono", monospace';
  ctx.fillText(box.sku.slice(0, 9), 128, 118);

  ctx.fillStyle = '#475569';
  ctx.font = '600 20px "Inter", sans-serif';
  const tags = [`G${box.priority}`];
  if (box.keepUpright) tags.push('UP');
  if (box.nonStackable) tags.push('NO STACK');
  else if (box.fragile) tags.push('FRAGILE');
  ctx.fillText(tags.join(' · '), 128, 152);

  // Up arrows badge at bottom corner when keepUpright
  if (box.keepUpright) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(42, 224);
    ctx.lineTo(42, 198);
    ctx.lineTo(32, 208);
    ctx.moveTo(42, 198);
    ctx.lineTo(52, 208);
    ctx.stroke();
  }

  // Border framing
  ctx.strokeStyle = 'rgba(15,23,42,0.22)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 250);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    load,
    visibleStep,
    selectedId,
    hiddenItemIds,
    showWalls,
    showLabels,
    showCog,
    showAxles,
    wireframe,
    issueIds,
    unit,
    onSelectBox,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const containerGroupRef = useRef<THREE.Group | null>(null);
  const boxesGroupRef = useRef<THREE.Group | null>(null);
  const overlayGroupRef = useRef<THREE.Group | null>(null);
  const studioFloorRef = useRef<THREE.Mesh | null>(null);
  const texCacheRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const boxMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const loadRef = useRef<ContainerLoad>(load);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);

  loadRef.current = load;

  const moveCameraToPreset = (preset: CameraPreset) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const c = loadRef.current.container;
    const L = c.length * SCALE;
    const W = c.width * SCALE;
    const H = c.height * SCALE;
    const maxDim = Math.max(L, W, H);
    const hasCab = c.category === 'india-truck';
    const target = new THREE.Vector3(hasCab ? -0.15 : 0, H * 0.42, 0);
    ctrl.target.copy(target);

    switch (preset) {
      case 'front':
        cam.position.set(-maxDim * (hasCab ? 1.28 : 1.15), H * 0.65, 0.01);
        break;
      case 'side':
        cam.position.set(hasCab ? -0.25 : 0, H * 0.55, maxDim * (hasCab ? 1.36 : 1.25));
        break;
      case 'top':
        cam.position.set(hasCab ? -0.25 : 0, maxDim * (hasCab ? 1.44 : 1.35), 0.01);
        break;
      case 'door':
        cam.position.set(maxDim * 1.15, H * 0.65, 0.01);
        break;
      case 'iso':
      default:
        cam.position.set(
          maxDim * (hasCab ? 1.08 : 0.86),
          maxDim * (hasCab ? 0.62 : 0.56),
          maxDim * (hasCab ? 1.14 : 0.92),
        );
        break;
    }
    ctrl.update();
    rendererRef.current?.render(sceneRef.current!, cam);
  };

  useImperativeHandle(ref, () => ({
    setCameraPreset: (preset) => moveCameraToPreset(preset),
    captureScreenshot: () => {
      if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return '';
      rendererRef.current.render(sceneRef.current, cameraRef.current);
      return rendererRef.current.domElement.toDataURL('image/png');
    },
    captureFourViews: () => {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      if (!renderer || !scene || !cam || !ctrl) {
        return { iso: '', side: '', top: '', door: '' };
      }
      const prevPos = cam.position.clone();
      const prevTarget = ctrl.target.clone();

      const snap = (p: CameraPreset) => {
        moveCameraToPreset(p);
        renderer.render(scene, cam);
        return renderer.domElement.toDataURL('image/png');
      };

      const views: CapturedViews = {
        iso: snap('iso'),
        side: snap('side'),
        top: snap('top'),
        door: snap('door'),
      };

      cam.position.copy(prevPos);
      ctrl.target.copy(prevTarget);
      ctrl.update();
      renderer.render(scene, cam);
      return views;
    },
  }));

  // Initialize Three.js scene once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#edf1f6');
    scene.fog = new THREE.Fog('#edf1f6', 24, 52);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight),
      0.05,
      120,
    );
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 1.2;
    controls.maxDistance = 38;
    controlsRef.current = controls;

    // Studio Lighting
    const hemi = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 1.15);
    scene.add(hemi);

    const key = new THREE.DirectionalLight('#ffffff', 1.1);
    key.position.set(10, 16, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 45;
    const d = 12;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0004;
    scene.add(key);

    const fill = new THREE.DirectionalLight('#dbeafe', 0.45);
    fill.position.set(-10, 6, -8);
    scene.add(fill);

    // Subtle matte studio pedestal floor (no harsh wireframe grid)
    const studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64),
      new THREE.MeshStandardMaterial({ color: '#e6ebf2', roughness: 0.96, metalness: 0.0 }),
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -0.08;
    studioFloor.receiveShadow = true;
    scene.add(studioFloor);
    studioFloorRef.current = studioFloor;

    const containerGroup = new THREE.Group();
    const boxesGroup = new THREE.Group();
    const overlayGroup = new THREE.Group();
    scene.add(containerGroup);
    scene.add(boxesGroup);
    scene.add(overlayGroup);
    containerGroupRef.current = containerGroup;
    boxesGroupRef.current = boxesGroup;
    overlayGroupRef.current = overlayGroup;

    // Pointer raycasting for hover + click select
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const getHitBox = (ev: PointerEvent): PlacedBox | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const targets = Array.from(boxMeshesRef.current.values());
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        return (hits[0].object.userData?.placedBox as PlacedBox) ?? null;
      }
      return null;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const hit = getHitBox(ev);
      if (hit) {
        renderer.domElement.style.cursor = 'pointer';
        setHoverInfo({ box: hit, x: ev.clientX, y: ev.clientY });
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoverInfo(null);
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (moved > 5) return; // Ignore orbit drags
      const hit = getHitBox(ev);
      onSelectBox(hit ? hit.instanceId : null);
    };

    const onPointerLeave = () => setHoverInfo(null);

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const resizeObs = new ResizeObserver(() => {
      if (!mount) return;
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(mount);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    moveCameraToPreset('iso');

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-frame camera cleanly when container ID changes
  useEffect(() => {
    moveCameraToPreset('iso');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load.container.id]);

  // Rebuild container shell, wheels/rails, axles, dimension labels
  useEffect(() => {
    const group = containerGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) group.remove(group.children[0]);

    const c = load.container;
    const L = c.length * SCALE;
    const W = c.width * SCALE;
    const H = c.height * SCALE;
    const isTruck = c.category === 'india-truck';
    if (studioFloorRef.current) {
      studioFloorRef.current.position.y = isTruck ? -0.58 : -0.08;
    }

    // Cargo floor
    const floorTex = createFloorTexture(c.category);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(L, 0.06, W),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85, metalness: 0.05 }),
    );
    floor.position.set(0, -0.03, 0);
    floor.receiveShadow = true;
    group.add(floor);

    // Architectural frame outline
    const frameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(L, H, W));
    const frame = new THREE.LineSegments(
      frameGeo,
      new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.8 }),
    );
    frame.position.set(0, H / 2, 0);
    group.add(frame);

    // Semi-transparent side/back/roof walls
    if (showWalls) {
      const wallMat = new THREE.MeshPhysicalMaterial({
        color: c.category === 'india-rail' ? '#94a3b8' : '#cbd5e1',
        transparent: true,
        opacity: 0.14,
        roughness: 0.25,
        metalness: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
      frontWall.rotation.y = Math.PI / 2;
      frontWall.position.set(-L / 2, H / 2, 0);
      group.add(frontWall);

      const backWall = new THREE.Mesh(new THREE.PlaneGeometry(L, H), wallMat);
      backWall.position.set(0, H / 2, -W / 2);
      group.add(backWall);

      const roof = new THREE.Mesh(new THREE.PlaneGeometry(L, W), wallMat);
      roof.rotation.x = Math.PI / 2;
      roof.position.set(0, H, 0);
      group.add(roof);

      // Subtle rear door steel frame indicator
      const doorMarker = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.PlaneGeometry(W, H)),
        new THREE.LineBasicMaterial({ color: '#0f52ba' }),
      );
      doorMarker.rotation.y = Math.PI / 2;
      doorMarker.position.set(L / 2, H / 2, 0);
      group.add(doorMarker);

      // Crisp front truck cab silhouette & grounded undercarriage
      if (isTruck) {
        const cabW = W * 0.9;
        const cabH = Math.min(H * 0.86, 1.95);
        const cabL = 1.25;
        const cabX = -L / 2 - cabL / 2 - 0.1;

        const cabGeo = new THREE.BoxGeometry(cabL, cabH, cabW);
        const cabMat = new THREE.MeshStandardMaterial({
          color: '#94a3b8',
          transparent: true,
          opacity: 0.78,
          roughness: 0.45,
          metalness: 0.15,
        });
        const cab = new THREE.Mesh(cabGeo, cabMat);
        cab.position.set(cabX, cabH / 2 - 0.06, 0);
        cab.castShadow = true;
        group.add(cab);

        const cabEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(cabGeo),
          new THREE.LineBasicMaterial({ color: '#475569' }),
        );
        cabEdges.position.copy(cab.position);
        group.add(cabEdges);

        // Front windshield glass
        const glass = new THREE.Mesh(
          new THREE.PlaneGeometry(cabW * 0.82, cabH * 0.38),
          new THREE.MeshStandardMaterial({
            color: '#334155',
            roughness: 0.15,
            metalness: 0.5,
            side: THREE.DoubleSide,
          }),
        );
        glass.rotation.y = -Math.PI / 2;
        glass.position.set(cabX - cabL / 2 - 0.008, cabH * 0.65 - 0.06, 0);
        group.add(glass);

        // Undercarriage chassis rails cleanly below cargo bed
        const chassisMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 });
        const totalChassisL = L + cabL + 0.1;
        for (const side of [-1, 1]) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(totalChassisL, 0.1, 0.12), chassisMat);
          beam.position.set(-cabL / 2 - 0.05, -0.11, side * (W * 0.32));
          group.add(beam);
        }

        // Wheels fully below cargo bed (top at y = -0.06, bottom touching studio floor y = -0.58)
        const wheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.2, 22);
        wheelGeo.rotateX(Math.PI / 2);
        const wheelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 });
        const wheelXs = [cabX, c.axleConfig.rearAxleX * SCALE - L / 2];
        for (const wx of wheelXs) {
          for (const side of [-1, 1]) {
            const wMesh = new THREE.Mesh(wheelGeo, wheelMat);
            wMesh.position.set(wx, -0.32, side * (W / 2 - 0.14));
            wMesh.castShadow = true;
            group.add(wMesh);
          }
        }
      }

      // Subtle Indian Railways track rails under wagon
      if (c.category === 'india-rail') {
        const railMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.7, roughness: 0.35 });
        const gauge = 1.676; // Broad gauge 1676 mm
        for (const zOff of [-gauge / 2, gauge / 2]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(L + 2.4, 0.08, 0.08), railMat);
          rail.position.set(0, -0.06, zOff);
          group.add(rail);
        }
      }
    }

    // Virtual partition walls between priority groups
    for (const pw of load.partitionWalls) {
      const wx = pw.x * SCALE - L / 2;
      const divider = new THREE.Mesh(
        new THREE.PlaneGeometry(W - 0.04, H - 0.04),
        new THREE.MeshBasicMaterial({
          color: '#d97706',
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      divider.rotation.y = Math.PI / 2;
      divider.position.set(wx, H / 2, 0);
      group.add(divider);
    }

    // Axle zone stripes on floor
    if (showAxles && c.category !== 'pallet') {
      const stripeMat = new THREE.MeshBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.55 });
      for (const ax of [c.axleConfig.frontAxleX, c.axleConfig.rearAxleX]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, W + 0.24), stripeMat);
        stripe.position.set(ax * SCALE - L / 2, 0.006, 0);
        group.add(stripe);
      }
    }

    // Dimension callout sprites
    const lenSprite = createLabelSprite(`L ${cmToDisplay(c.length, unit, 0)} ${dimUnitLabel(unit)}`, '#1e293b');
    lenSprite.position.set(0, isTruck ? -0.45 : -0.35, W / 2 + 0.52);
    group.add(lenSprite);

    const doorSprite = createLabelSprite('REAR DOOR →', '#0f52ba');
    doorSprite.position.set(L / 2 + 0.42, H + 0.28, 0);
    group.add(doorSprite);
  }, [load.container, load.partitionWalls, showWalls, showAxles, unit]);

  // Rebuild cargo boxes + CoG marker
  useEffect(() => {
    const bGroup = boxesGroupRef.current;
    const oGroup = overlayGroupRef.current;
    if (!bGroup || !oGroup) return;

    while (bGroup.children.length > 0) bGroup.remove(bGroup.children[0]);
    while (oGroup.children.length > 0) oGroup.remove(oGroup.children[0]);
    boxMeshesRef.current.clear();

    const c = load.container;
    const L = c.length * SCALE;
    const W = c.width * SCALE;
    const inset = 0.006; // crisp visual gap between adjacent cartons

    for (const box of load.placed) {
      if (box.loadOrder > visibleStep) continue;
      if (hiddenItemIds.has(box.itemId)) continue;

      const isSelected = box.instanceId === selectedId;
      const isLatest = box.loadOrder === visibleStep && visibleStep < load.placed.length;
      const hasIssue = issueIds.has(box.instanceId);

      const geom = new THREE.BoxGeometry(
        Math.max(0.02, box.dx * SCALE - inset),
        Math.max(0.02, box.dy * SCALE - inset),
        Math.max(0.02, box.dz * SCALE - inset),
      );

      let mat: THREE.Material;
      if (wireframe) {
        mat = new THREE.MeshStandardMaterial({
          color: hasIssue ? '#dc2626' : box.color,
          wireframe: true,
        });
      } else if (showLabels) {
        const tex = createBoxFaceTexture(box, texCacheRef.current);
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          color: hasIssue ? '#fca5a5' : '#ffffff',
          roughness: 0.62,
          metalness: 0.04,
          emissive: isSelected ? new THREE.Color('#0f52ba') : isLatest ? new THREE.Color('#3b82f6') : new THREE.Color('#000000'),
          emissiveIntensity: isSelected ? 0.28 : isLatest ? 0.16 : 0,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color: hasIssue ? '#ef4444' : box.color,
          roughness: 0.58,
          metalness: 0.05,
          emissive: isSelected ? new THREE.Color('#0f52ba') : new THREE.Color('#000000'),
          emissiveIntensity: isSelected ? 0.28 : 0,
        });
      }

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(
        (box.x + box.dx / 2) * SCALE - L / 2,
        (box.y + box.dy / 2) * SCALE,
        (box.z + box.dz / 2) * SCALE - W / 2,
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { placedBox: box };

      const edgeColor = hasIssue ? '#dc2626' : isSelected ? '#0f52ba' : '#1e293b';
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geom),
        new THREE.LineBasicMaterial({
          color: edgeColor,
          transparent: true,
          opacity: isSelected || hasIssue ? 1 : 0.42,
        }),
      );
      mesh.add(edges);

      bGroup.add(mesh);
      boxMeshesRef.current.set(box.instanceId, mesh);
    }

    // Center of Gravity marker
    if (showCog && load.placed.length > 0 && visibleStep > 0) {
      const r = load.axleReport;
      const cogColor =
        r.status === 'overload' ? '#dc2626' : r.status === 'warning' ? '#d97706' : '#059669';
      const cx = r.cogX * SCALE - L / 2;
      const cy = r.cogY * SCALE;
      const cz = r.cogZ * SCALE - W / 2;

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 20, 20),
        new THREE.MeshBasicMaterial({ color: cogColor, depthTest: false, transparent: true, opacity: 0.9 }),
      );
      sphere.position.set(cx, cy, cz);
      oGroup.add(sphere);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(cx, 0.02, cz),
        new THREE.Vector3(cx, c.height * SCALE + 0.35, cz),
      ]);
      const plumb = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ color: cogColor, depthTest: false }),
      );
      oGroup.add(plumb);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.16, 0.24, 32),
        new THREE.MeshBasicMaterial({ color: cogColor, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, 0.02, cz);
      oGroup.add(ring);
    }
  }, [load, visibleStep, selectedId, hiddenItemIds, showLabels, showCog, wireframe, issueIds]);

  return (
    <div className="viewport-wrap" ref={mountRef}>
      {hoverInfo && (
        <div
          className="hover-tooltip"
          style={{
            left: Math.min(window.innerWidth - 210, hoverInfo.x + 14),
            top: Math.max(12, hoverInfo.y - 12),
          }}
        >
          <div className="tt-title">
            <span className="color-dot" style={{ background: hoverInfo.box.color, width: 9, height: 9 }} />
            <span>
              {hoverInfo.box.sku} · #{hoverInfo.box.loadOrder}
            </span>
          </div>
          <div>{hoverInfo.box.name}</div>
          <div className="tt-mono">
            {formatDims(hoverInfo.box.dx, hoverInfo.box.dz, hoverInfo.box.dy, unit)} ·{' '}
            {kgToDisplay(hoverInfo.box.weightKg, unit, 1)} {weightUnitLabel(unit)}
          </div>
          <div className="tt-mono">
            Grp {hoverInfo.box.priority} · Pos {cmToDisplay(hoverInfo.box.x, unit, 0)},{' '}
            {cmToDisplay(hoverInfo.box.y, unit, 0)}, {cmToDisplay(hoverInfo.box.z, unit, 0)} {dimUnitLabel(unit)}
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>Click box to edit manually</div>
        </div>
      )}
    </div>
  );
});
