import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

const BALL_COLORS = [
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#eab308',
];

const _vec3 = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _defaultCamPos = new THREE.Vector3(0, 2.35, 6.2);
const _defaultTarget = new THREE.Vector3(0, 1.35, 0.25);

function createBallTexture(digit, maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const baseColor = BALL_COLORS[((digit % 10) + 10) % 10];
    const grad = ctx.createRadialGradient(
      size * 0.35,
      size * 0.3,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.65
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.16, baseColor);
    grad.addColorStop(1, '#090d14');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const drawMedallion = (cx, cy) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 48, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      ctx.fillStyle = '#090b0e';
      ctx.font = '800 58px "JetBrains Mono", "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(digit), cx, cy - 2);
      if (digit === 6 || digit === 9) {
        ctx.fillRect(cx - 14, cy + 25, 28, 4);
      }
      ctx.restore();
    };
    drawMedallion(size * 0.25, size * 0.5);
    drawMedallion(size * 0.75, size * 0.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.1,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMachineController(mountId) {
  const mount = document.getElementById(mountId || 'ball-machine-3d-canvas');
  if (!mount) return null;

  const state = {
    phase: 'idle',
    roundNumber: 0,
    activeSlot: -1,
    spinningDigit: null,
    lockedDigits: [null, null, null, null],
    isMatched: false,
  };

  const isSoftwareGl = (() => {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  })();

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
  } catch {
    mount.textContent = '';
    const fallbackDiv = document.createElement('div');
    fallbackDiv.className = 'h-full w-full flex items-center justify-center text-xs text-zinc-400 px-6 text-center';
    fallbackDiv.textContent = '3D WebGL preview paused on this device; digital reel draw continues normally.';
    mount.appendChild(fallbackDiv);
    return {
      setState() {},
      resetView() {},
      dispose() {},
    };
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const w0 = Math.max(320, mount.clientWidth || 720);
  const h0 = Math.max(240, mount.clientHeight || 340);
  renderer.setSize(w0, h0);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  mount.textContent = '';
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#070A0F');
  scene.fog = new THREE.Fog('#070A0F', 9, 22);

  const camera = new THREE.PerspectiveCamera(40, w0 / h0, 0.1, 45);
  camera.position.copy(_defaultCamPos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(_defaultTarget);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.08;
  controls.minPolarAngle = 0.55;
  controls.maxPolarAngle = 1.48;
  controls.update();

  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  roomEnv.dispose();
  pmremGenerator.dispose();
  track(envTarget);

  scene.add(new THREE.HemisphereLight('#c8dff8', '#141922', 0.95));

  const keyLight = new THREE.DirectionalLight('#fff2db', 2.4);
  keyLight.position.set(3.8, 6.2, 4.6);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -3.2;
  keyLight.shadow.camera.right = 3.2;
  keyLight.shadow.camera.top = 3.2;
  keyLight.shadow.camera.bottom = -3.2;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 16;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#34d399', 1.1);
  rimLight.position.set(-4.2, 3.8, -3.5);
  scene.add(rimLight);

  const winnerAccentLight = new THREE.PointLight('#fbbf24', 0, 9);
  winnerAccentLight.position.set(0, 2.2, 2.2);
  scene.add(winnerAccentLight);

  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const softbox = new THREE.RectAreaLight('#ffffff', 2.8, 3.5, 1.4);
    softbox.position.set(0, 4.6, 2.8);
    softbox.lookAt(0, 1.6, 0);
    scene.add(softbox);
  }

  const darkChassisMat = track(
    new THREE.MeshStandardMaterial({ color: '#11161f', metalness: 0.72, roughness: 0.42 })
  );
  const brushedSteelMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#cbd5e1',
      metalness: 0.94,
      roughness: 0.18,
      anisotropy: 0.75,
    })
  );
  const goldBrassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#f59e0b',
      metalness: 0.92,
      roughness: 0.16,
      anisotropy: 0.7,
    })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#e2f1ff',
      metalness: 0.02,
      roughness: 0.06,
      transmission: isSoftwareGl ? 0 : 0.92,
      transparent: true,
      opacity: isSoftwareGl ? 0.24 : 0.96,
      ior: 1.5,
      thickness: 0.35,
      clearcoat: 1.0,
      depthWrite: false,
    })
  );

  const floorMesh = new THREE.Mesh(
    track(new THREE.CircleGeometry(7, 48)),
    track(new THREE.MeshStandardMaterial({ color: '#0a0e14', metalness: 0.25, roughness: 0.85 }))
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  const contactShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(5.6, 4.8)),
    track(
      new THREE.MeshBasicMaterial({
        map: track(createContactShadowTexture()),
        transparent: true,
        depthWrite: false,
        opacity: 0.52,
      })
    )
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  scene.add(contactShadow);

  const machineGroup = new THREE.Group();
  scene.add(machineGroup);

  const plinthLower = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.75, 1.95, 0.28, 48)),
    darkChassisMat
  );
  plinthLower.position.y = 0.14;
  plinthLower.castShadow = true;
  plinthLower.receiveShadow = true;
  machineGroup.add(plinthLower);

  const plinthUpper = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.42, 1.62, 0.16, 48)),
    darkChassisMat
  );
  plinthUpper.position.y = 0.36;
  plinthUpper.castShadow = true;
  plinthUpper.receiveShadow = true;
  machineGroup.add(plinthUpper);

  const trimEmeraldMat = track(
    new THREE.MeshStandardMaterial({
      color: '#10b981',
      emissive: '#059669',
      emissiveIntensity: 0.9,
      roughness: 0.25,
    })
  );
  const trimAmberMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#d97706',
      emissiveIntensity: 0.85,
      roughness: 0.25,
    })
  );

  const trimRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.66, 0.025, 12, 64)),
    trimEmeraldMat
  );
  trimRing.rotation.x = Math.PI / 2;
  trimRing.position.y = 0.285;
  machineGroup.add(trimRing);

  const upperTrimRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.44, 0.018, 12, 64)),
    trimAmberMat
  );
  upperTrimRing.rotation.x = Math.PI / 2;
  upperTrimRing.position.y = 0.445;
  machineGroup.add(upperTrimRing);

  const pillarGeo = track(new THREE.CylinderGeometry(0.065, 0.075, 2.35, 20));
  const collarGeo = track(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 20));
  [Math.PI * 0.72, Math.PI, Math.PI * 1.28].forEach((ang) => {
    const px = Math.sin(ang) * 1.38;
    const pz = Math.cos(ang) * 1.38;
    const pillar = new THREE.Mesh(pillarGeo, brushedSteelMat);
    pillar.position.set(px, 1.56, pz);
    pillar.castShadow = true;
    machineGroup.add(pillar);

    const c1 = new THREE.Mesh(collarGeo, goldBrassMat);
    c1.position.set(px, 0.44, pz);
    machineGroup.add(c1);

    const c2 = new THREE.Mesh(collarGeo, goldBrassMat);
    c2.position.set(px, 2.7, pz);
    machineGroup.add(c2);
  });

  const drumCenterY = 1.72;
  const drumRadius = 1.18;

  const drumEquatorBand = new THREE.Mesh(
    track(new THREE.TorusGeometry(drumRadius + 0.02, 0.032, 16, 64)),
    brushedSteelMat
  );
  drumEquatorBand.position.y = drumCenterY;
  drumEquatorBand.rotation.x = Math.PI * 0.42;
  machineGroup.add(drumEquatorBand);

  const glassDrum = new THREE.Mesh(
    track(new THREE.SphereGeometry(drumRadius, 36, 28)),
    glassMat
  );
  glassDrum.position.y = drumCenterY;
  glassDrum.renderOrder = 5;
  machineGroup.add(glassDrum);

  const paddleGroup = new THREE.Group();
  paddleGroup.position.y = drumCenterY;
  machineGroup.add(paddleGroup);

  const centralAxle = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.055, 0.055, 2.15, 20)),
    goldBrassMat
  );
  centralAxle.rotation.z = Math.PI / 2;
  paddleGroup.add(centralAxle);

  const bladeGeo = track(new THREE.BoxGeometry(0.12, 0.88, 0.03));
  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Mesh(bladeGeo, goldBrassMat);
    const angle = (b / 4) * Math.PI * 2;
    blade.position.set(
      b % 2 === 0 ? -0.36 : 0.36,
      Math.sin(angle) * 0.48,
      Math.cos(angle) * 0.48
    );
    blade.rotation.x = angle;
    paddleGroup.add(blade);
  }

  const crownCap = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.32, 0.46, 0.24, 32)),
    brushedSteelMat
  );
  crownCap.position.y = drumCenterY + drumRadius + 0.06;
  crownCap.castShadow = true;
  machineGroup.add(crownCap);

  const crownFinial = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.34, 0.028, 12, 40)),
    goldBrassMat
  );
  crownFinial.rotation.x = Math.PI / 2;
  crownFinial.position.y = drumCenterY + drumRadius + 0.16;
  machineGroup.add(crownFinial);

  const chuteCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, drumCenterY + drumRadius + 0.12, 0),
    new THREE.Vector3(0.45, drumCenterY + drumRadius + 0.28, 0.55),
    new THREE.Vector3(0.35, 1.55, 1.48),
    new THREE.Vector3(0, 0.68, 1.65),
  ]);
  const chuteMesh = new THREE.Mesh(
    track(new THREE.TubeGeometry(chuteCurve, 32, 0.095, 16, false)),
    glassMat
  );
  chuteMesh.renderOrder = 4;
  machineGroup.add(chuteMesh);

  const slotBaseDeck = new THREE.Mesh(
    track(new THREE.BoxGeometry(3.15, 0.16, 0.68)),
    darkChassisMat
  );
  slotBaseDeck.position.set(0, 0.08, 1.65);
  slotBaseDeck.castShadow = true;
  slotBaseDeck.receiveShadow = true;
  machineGroup.add(slotBaseDeck);

  const slotXPositions = [-1.05, -0.35, 0.35, 1.05];
  const slotCupGeo = track(new THREE.CylinderGeometry(0.22, 0.26, 0.14, 24));
  const slotBezelGeo = track(new THREE.TorusGeometry(0.22, 0.02, 12, 32));
  const slotBezelMats = [];

  slotXPositions.forEach((sx) => {
    const cup = new THREE.Mesh(slotCupGeo, brushedSteelMat);
    cup.position.set(sx, 0.22, 1.65);
    cup.castShadow = true;
    machineGroup.add(cup);

    const bMat = track(
      new THREE.MeshStandardMaterial({
        color: '#3f3f46',
        emissive: '#000000',
        emissiveIntensity: 0.7,
        roughness: 0.3,
        metalness: 0.6,
      })
    );
    slotBezelMats.push(bMat);
    const bezel = new THREE.Mesh(slotBezelGeo, bMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(sx, 0.295, 1.65);
    machineGroup.add(bezel);
  });

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const digitTextures = [];
  for (let d = 0; d <= 9; d++) {
    digitTextures.push(track(createBallTexture(d, maxAniso)));
  }

  const ballGeo = track(new THREE.SphereGeometry(0.185, 24, 20));
  const chamberBalls = [];
  for (let d = 0; d <= 9; d++) {
    const mat = track(
      new THREE.MeshPhysicalMaterial({
        map: digitTextures[d],
        roughness: 0.18,
        metalness: 0.08,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
      })
    );
    const mesh = new THREE.Mesh(ballGeo, mat);
    mesh.castShadow = true;
    mesh.renderOrder = 2;
    machineGroup.add(mesh);
    chamberBalls.push({
      mesh,
      phaseA: (d / 10) * Math.PI * 2,
      phaseB: d * 1.37,
      radiusOrbit: 0.34 + (d % 3) * 0.22,
      heightAmp: 0.35 + ((d * 2) % 5) * 0.1,
      speedMul: 0.85 + (d % 4) * 0.18,
    });
  }

  const slotBalls = [];
  const slotBallMats = [];
  const slotBallScales = [0, 0, 0, 0];
  const slotBallDigits = [null, null, null, null];
  for (let s = 0; s < 4; s++) {
    const sMat = track(
      new THREE.MeshPhysicalMaterial({
        map: digitTextures[0],
        roughness: 0.14,
        metalness: 0.1,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      })
    );
    const sMesh = new THREE.Mesh(ballGeo, sMat);
    sMesh.position.set(slotXPositions[s], 0.48, 1.65);
    sMesh.scale.setScalar(0.001);
    sMesh.visible = false;
    sMesh.castShadow = true;
    sMesh.renderOrder = 3;
    machineGroup.add(sMesh);
    slotBalls.push(sMesh);
    slotBallMats.push(sMat);
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let resettingCamera = false;
  controls.addEventListener('start', () => {
    resettingCamera = false;
  });

  const handleResize = () => {
    if (!mount || mount.clientWidth === 0 || mount.clientHeight === 0) return;
    const w = Math.max(280, mount.clientWidth);
    const h = Math.max(220, mount.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(mount);

  const clock = new THREE.Clock();
  let frameId = 0;
  let disposed = false;
  let simTime = 0;
  let paddleSpeedCurrent = 0.8;
  let accentIntensityCurrent = 0;

  function afterDraw(cb) {
    const gl = renderer.getContext();
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (disposed) {
        gl.deleteSync(sync);
        return;
      }
      const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;

    const delta = Math.min(clock.getDelta(), 0.05);
    const targetSpeed =
      state.phase === 'spinning'
        ? 6.4
        : state.phase === 'paused'
        ? 2.4
        : state.phase === 'matched'
        ? 0.55
        : 0.9;
    paddleSpeedCurrent = THREE.MathUtils.damp(paddleSpeedCurrent, targetSpeed, 4.5, delta);
    simTime += delta * (0.45 + paddleSpeedCurrent * 0.55);

    paddleGroup.rotation.x += delta * paddleSpeedCurrent;
    paddleGroup.rotation.y = Math.sin(simTime * 0.35) * 0.12;
    drumEquatorBand.rotation.z = simTime * 0.18;

    const targetAccent = state.isMatched ? 2.6 : 0;
    accentIntensityCurrent = THREE.MathUtils.damp(accentIntensityCurrent, targetAccent, 4.0, delta);
    winnerAccentLight.intensity = accentIntensityCurrent;
    trimEmeraldMat.emissiveIntensity = state.phase === 'spinning' ? 1.5 : 0.85;
    trimAmberMat.emissiveIntensity = state.isMatched ? 2.2 : 0.85;

    for (let i = 0; i < chamberBalls.length; i++) {
      const b = chamberBalls[i];
      const isEjected = state.lockedDigits.includes(i);
      b.mesh.visible = !isEjected;
      if (isEjected) continue;
      const t = simTime * b.speedMul;
      const bx = Math.cos(t + b.phaseA) * b.radiusOrbit;
      const bz = Math.sin(t * 1.13 + b.phaseB) * b.radiusOrbit;
      const by = drumCenterY + Math.sin(t * 1.7 + b.phaseA) * b.heightAmp;
      _vec3.set(bx, by, bz);
      const offsetY = _vec3.y - drumCenterY;
      const distSq = _vec3.x * _vec3.x + offsetY * offsetY + _vec3.z * _vec3.z;
      const maxR = drumRadius - 0.24;
      if (distSq > maxR * maxR) {
        const sc = maxR / Math.sqrt(distSq);
        _vec3.x *= sc;
        _vec3.y = drumCenterY + offsetY * sc;
        _vec3.z *= sc;
      }
      b.mesh.position.copy(_vec3);
      b.mesh.rotation.x += delta * (1.2 + paddleSpeedCurrent * 0.65);
      b.mesh.rotation.y += delta * (1.0 + paddleSpeedCurrent * 0.55);
    }

    for (let s = 0; s < 4; s++) {
      const digit = state.lockedDigits[s];
      const sMesh = slotBalls[s];
      const bezelMat = slotBezelMats[s];
      if (digit !== null && digit >= 0 && digit <= 9) {
        if (slotBallDigits[s] !== digit) {
          slotBallDigits[s] = digit;
          slotBallMats[s].map = digitTextures[digit];
          slotBallMats[s].needsUpdate = true;
          slotBallScales[s] = 0.08;
          sMesh.position.set(slotXPositions[s], 0.92, 1.65);
        }
        sMesh.visible = true;
        slotBallScales[s] = THREE.MathUtils.damp(slotBallScales[s], 1.15, 7.5, delta);
        sMesh.scale.setScalar(slotBallScales[s]);
        const hoverLift = state.isMatched ? 0.52 + Math.sin(simTime * 2.5 + s) * 0.03 : 0.49;
        _targetPos.set(slotXPositions[s], hoverLift, 1.65);
        sMesh.position.lerp(_targetPos, 1 - Math.exp(-8 * delta));
        sMesh.rotation.y = THREE.MathUtils.damp(sMesh.rotation.y, -Math.PI / 2, 5, delta);
        bezelMat.color.set(state.isMatched ? '#fbbf24' : '#10b981');
        bezelMat.emissive.set(state.isMatched ? '#f59e0b' : '#059669');
        bezelMat.emissiveIntensity = state.isMatched ? 1.8 : 0.95;
      } else {
        slotBallDigits[s] = null;
        slotBallScales[s] = THREE.MathUtils.damp(slotBallScales[s], 0, 10, delta);
        if (slotBallScales[s] < 0.02) sMesh.visible = false;
        else sMesh.scale.setScalar(slotBallScales[s]);
        const isCurr = state.phase === 'spinning' && state.activeSlot === s;
        bezelMat.color.set(isCurr ? '#34d399' : '#3f3f46');
        bezelMat.emissive.set(isCurr ? '#10b981' : '#000000');
        bezelMat.emissiveIntensity = isCurr ? 1.2 : 0;
      }
    }

    if (resettingCamera) {
      camera.position.lerp(_defaultCamPos, 1 - Math.exp(-5 * delta));
      controls.target.lerp(_defaultTarget, 1 - Math.exp(-5 * delta));
      if (
        camera.position.distanceTo(_defaultCamPos) < 0.02 &&
        controls.target.distanceTo(_defaultTarget) < 0.02
      ) {
        camera.position.copy(_defaultCamPos);
        controls.target.copy(_defaultTarget);
        resettingCamera = false;
      }
    }

    controls.update();
    if (mount.clientWidth > 0 && mount.clientHeight > 0) {
      renderer.render(scene, camera);
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = window.requestAnimationFrame(tick);
    }
  }

  frameId = window.requestAnimationFrame(tick);

  return {
    setState(patch) {
      if (!patch || typeof patch !== 'object') return;
      if (patch.phase) state.phase = patch.phase;
      if (typeof patch.roundNumber === 'number') state.roundNumber = patch.roundNumber;
      if (typeof patch.activeSlot === 'number') state.activeSlot = patch.activeSlot;
      if (patch.spinningDigit !== undefined) state.spinningDigit = patch.spinningDigit;
      if (Array.isArray(patch.lockedDigits)) state.lockedDigits = patch.lockedDigits.slice(0, 4);
      if (typeof patch.isMatched === 'boolean') state.isMatched = patch.isMatched;

      const roundBadge = document.getElementById('ball-machine-3d-round');
      if (roundBadge) {
        roundBadge.textContent = state.roundNumber > 0 ? '· R' + state.roundNumber + '/3' : '';
      }
    },
    resetView() {
      resettingCamera = true;
    },
    dispose() {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    },
  };
}

let activeController = null;

function initMachine() {
  if (activeController) return activeController;
  const el = document.getElementById('ball-machine-3d-canvas');
  if (!el) return null;
  activeController = createMachineController('ball-machine-3d-canvas');
  const resetBtn = document.getElementById('ball-machine-3d-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      if (activeController) activeController.resetView();
    });
  }
  return activeController;
}

window.EthioBallMachine3D = {
  init: initMachine,
  setState(patch) {
    if (!activeController) initMachine();
    if (activeController) activeController.setState(patch);
  },
  resetView() {
    if (activeController) activeController.resetView();
  },
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMachine);
} else {
  initMachine();
}

window.addEventListener('pagehide', () => {
  if (activeController) {
    activeController.dispose();
    activeController = null;
  }
});
