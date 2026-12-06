import * as THREE from 'three';
import { GliderCanopyColors } from '../types/flight';

export interface ParagliderRig {
  root: THREE.Group;
  canopyGroup: THREE.Group;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  leftToggle: THREE.Mesh;
  rightToggle: THREE.Mesh;
  leftRibbon: THREE.Mesh;
  rightRibbon: THREE.Mesh;
  pilotHead: THREE.Group;
  updateCanopyColors: (colors: GliderCanopyColors) => void;
  updateVisuals: (
    leftBrake: number,
    rightBrake: number,
    speedBar: number,
    airspeedMs: number,
    elapsed: number
  ) => void;
  dispose: () => void;
}

const DEFAULT_CANOPY_COLORS: GliderCanopyColors = {
  primary: '#f8fafc',
  secondary: '#dc2626',
  accent: '#0284c7',
};

function paintCanopyCanvas(
  canvas: HTMLCanvasElement,
  colors: GliderCanopyColors
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Base canopy nylon color
  ctx.fillStyle = colors.primary;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Leading-edge dark slate band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, 96);

  // Brand racing chevron across span
  ctx.fillStyle = colors.secondary;
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(canvas.width * 0.5, 220);
  ctx.lineTo(canvas.width, 120);
  ctx.lineTo(canvas.width, 280);
  ctx.lineTo(canvas.width * 0.5, 360);
  ctx.lineTo(0, 280);
  ctx.closePath();
  ctx.fill();

  // Accent wingtip panels
  ctx.fillStyle = colors.accent;
  ctx.fillRect(0, 96, 130, 320);
  ctx.fillRect(canvas.width - 130, 96, 130, 320);

  // Trailing edge slate trim
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 440, canvas.width, 72);

  // Subtle cell seam lines (22 cells)
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.lineWidth = 2;
  const cellCount = 22;
  for (let i = 1; i < cellCount; i++) {
    const x = (i / cellCount) * canvas.width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }

  // Subtle ripstop crosshatch micro-grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let y = 0; y < canvas.height; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
}

function createCanopyTexture(
  maxAnisotropy: number,
  colors: GliderCanopyColors
): { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  paintCanopyCanvas(canvas, colors);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return { canvas, texture };
}

function buildCanopyGeometry(): {
  geometry: THREE.BufferGeometry;
  basePositions: Float32Array;
  spanNormAttr: Float32Array;
  chordNormAttr: Float32Array;
} {
  const spanSegs = 44;
  const chordSegs = 14;
  const halfSpan = 5.4; // ~10.8m wingspan
  const maxChord = 2.6;
  const archDrop = 1.45;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const spanNorms: number[] = [];
  const chordNorms: number[] = [];

  // Build double-skinned airfoil canopy (top + bottom surface)
  const vertexCountPerSide = (spanSegs + 1) * (chordSegs + 1);

  for (let side = 0; side < 2; side++) {
    const isTop = side === 0;
    for (let i = 0; i <= spanSegs; i++) {
      const u = i / spanSegs; // 0 (right -X) to 1 (left +X)
      const s = u * 2 - 1; // -1..+1
      const x = s * halfSpan;

      // Elliptical planform chord taper
      const ellipse = Math.sqrt(Math.max(0.06, 1 - Math.pow(s, 2) * 0.88));
      const chord = maxChord * ellipse;
      // Slight sweepback toward wingtips
      const sweepZ = -Math.pow(Math.abs(s), 1.8) * 0.72;
      // Paraglider spanwise arch (anhedral curve)
      const archY = -Math.pow(Math.abs(s), 2.15) * archDrop;
      // Cell pillowing scallops between ribs
      const cellBillow = Math.abs(Math.sin(u * 22 * Math.PI)) * 0.045 * ellipse;

      for (let j = 0; j <= chordSegs; j++) {
        const v = j / chordSegs; // 0 = leading edge (+Z), 1 = trailing edge (-Z)
        const z = (0.5 - v) * chord + sweepZ;

        // Airfoil camber profile
        const camber = Math.sin(v * Math.PI) * 0.22 * ellipse;
        const thickness =
          Math.sin(Math.pow(v, 0.6) * Math.PI) * 0.28 * ellipse;
        const yOffset = isTop
          ? camber + thickness * 0.65 + cellBillow
          : camber - thickness * 0.35;

        positions.push(x, archY + yOffset, z);
        uvs.push(u, v);
        spanNorms.push(s);
        chordNorms.push(v);
      }
    }
  }

  // Triangulate top and bottom surfaces
  for (let side = 0; side < 2; side++) {
    const offset = side * vertexCountPerSide;
    for (let i = 0; i < spanSegs; i++) {
      for (let j = 0; j < chordSegs; j++) {
        const a = offset + i * (chordSegs + 1) + j;
        const b = offset + (i + 1) * (chordSegs + 1) + j;
        const c = offset + (i + 1) * (chordSegs + 1) + (j + 1);
        const d = offset + i * (chordSegs + 1) + (j + 1);

        if (side === 0) {
          indices.push(a, d, b, b, d, c);
        } else {
          indices.push(a, b, d, b, c, d);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  const posArray = new Float32Array(positions);
  geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return {
    geometry,
    basePositions: posArray.slice(),
    spanNormAttr: new Float32Array(spanNorms),
    chordNormAttr: new Float32Array(chordNorms),
  };
}

export function createParagliderModel(
  maxAnisotropy: number,
  initialColors: GliderCanopyColors = DEFAULT_CANOPY_COLORS
): ParagliderRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  // 1. Arched Ram-Air Canopy Group (suspended 5.2m above pilot harness)
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 5.25, 0);
  root.add(canopyGroup);

  const { canvas: canopyCanvas, texture: canopyTexture } = createCanopyTexture(
    maxAnisotropy,
    initialColors
  );
  disposables.push(canopyTexture);

  const { geometry: canopyGeo, basePositions, spanNormAttr, chordNormAttr } =
    buildCanopyGeometry();
  disposables.push(canopyGeo);

  const canopyMat = new THREE.MeshStandardMaterial({
    map: canopyTexture,
    roughness: 0.68,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  disposables.push(canopyMat);

  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = true;
  canopyGroup.add(canopyMesh);

  // 2. Stabilo Winglets (accent tips at both ends of the canopy)
  const stabiloGeo = new THREE.ConeGeometry(0.24, 0.72, 4);
  stabiloGeo.rotateX(-Math.PI / 2);
  disposables.push(stabiloGeo);
  const stabiloMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialColors.secondary),
    roughness: 0.5,
    metalness: 0.1,
  });
  disposables.push(stabiloMat);

  const leftStabilo = new THREE.Mesh(stabiloGeo, stabiloMat);
  leftStabilo.position.set(5.38, -1.5, -0.75);
  leftStabilo.rotation.z = 0.25;
  canopyGroup.add(leftStabilo);

  const rightStabilo = new THREE.Mesh(stabiloGeo, stabiloMat);
  rightStabilo.position.set(-5.38, -1.5, -0.75);
  rightStabilo.rotation.z = -0.25;
  canopyGroup.add(rightStabilo);

  // 3. Suspension Lines (A, B, C & Brake Cascade)
  const linePoints: number[] = [];
  const spanAnchors = [-4.6, -3.5, -2.4, -1.3, -0.45, 0.45, 1.3, 2.4, 3.5, 4.6];
  const chordAnchors = [0.65, -0.05, -0.65];

  for (const sx of spanAnchors) {
    const s = sx / 5.4;
    const archY = 5.25 - Math.pow(Math.abs(s), 2.15) * 1.45 - 0.04;
    const sweepZ = -Math.pow(Math.abs(s), 1.8) * 0.72;
    const riserX = sx >= 0 ? 0.26 : -0.26;
    const riserY = 1.05;

    for (const cz of chordAnchors) {
      linePoints.push(sx, archY, cz + sweepZ, riserX, riserY, cz * 0.15);
    }
  }

  const linesGeo = new THREE.BufferGeometry();
  linesGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(linePoints, 3)
  );
  disposables.push(linesGeo);
  const linesMat = new THREE.LineBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.72,
  });
  disposables.push(linesMat);
  const suspensionLines = new THREE.LineSegments(linesGeo, linesMat);
  root.add(suspensionLines);

  // 4. Left & Right Risers + Brushed Aluminum Carabiners
  const riserGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.82, 8);
  disposables.push(riserGeo);
  const riserMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.85,
    metalness: 0.05,
  });
  disposables.push(riserMat);

  const carabinerGeo = new THREE.TorusGeometry(0.045, 0.012, 8, 16);
  disposables.push(carabinerGeo);
  const carabinerMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.2,
    metalness: 0.9,
  });
  disposables.push(carabinerMat);

  for (const side of [-1, 1]) {
    const riser = new THREE.Mesh(riserGeo, riserMat);
    riser.position.set(side * 0.24, 0.64, 0.02);
    riser.rotation.z = -side * 0.08;
    root.add(riser);

    const carabiner = new THREE.Mesh(carabinerGeo, carabinerMat);
    carabiner.position.set(side * 0.22, 0.24, 0.02);
    carabiner.rotation.y = Math.PI / 2;
    root.add(carabiner);
  }

  // 5. Aerodynamic Pod / Cocoon Harness (Lathe profile)
  const podProfile = [
    new THREE.Vector2(0.01, -0.55),
    new THREE.Vector2(0.24, -0.35),
    new THREE.Vector2(0.32, 0.05),
    new THREE.Vector2(0.26, 0.55),
    new THREE.Vector2(0.16, 1.05),
    new THREE.Vector2(0.01, 1.25),
  ];
  const podGeo = new THREE.LatheGeometry(podProfile, 20);
  podGeo.rotateX(Math.PI / 2);
  disposables.push(podGeo);

  const podMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.78,
    metalness: 0.08,
  });
  disposables.push(podMat);

  const podMesh = new THREE.Mesh(podGeo, podMat);
  podMesh.position.set(0, -0.18, 0.12);
  podMesh.rotation.x = 0.14;
  podMesh.castShadow = true;
  root.add(podMesh);

  // 6. Pilot Upper Torso & Flight Jacket
  const torsoGeo = new THREE.CapsuleGeometry(0.19, 0.42, 8, 16);
  disposables.push(torsoGeo);
  const jacketMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    roughness: 0.65,
    metalness: 0.05,
  });
  disposables.push(jacketMat);
  const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
  torsoMesh.position.set(0, 0.08, -0.12);
  torsoMesh.rotation.x = -0.32;
  torsoMesh.castShadow = true;
  root.add(torsoMesh);

  // 7. Pilot Arms + Brake Toggles
  const armGeo = new THREE.CapsuleGeometry(0.055, 0.36, 6, 12);
  disposables.push(armGeo);
  const armMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.05,
  });
  disposables.push(armMat);

  const toggleGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8);
  toggleGeo.rotateZ(Math.PI / 2);
  disposables.push(toggleGeo);
  const toggleMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.4,
    metalness: 0.1,
  });
  disposables.push(toggleMat);

  const leftArmGroup = new THREE.Group();
  leftArmGroup.position.set(0.22, 0.24, -0.08);
  const leftArmMesh = new THREE.Mesh(armGeo, armMat);
  leftArmMesh.position.set(0.04, 0.18, 0.08);
  leftArmMesh.rotation.set(0.25, 0, -0.2);
  leftArmGroup.add(leftArmMesh);
  const leftToggle = new THREE.Mesh(toggleGeo, toggleMat);
  leftToggle.position.set(0.06, 0.36, 0.14);
  leftArmGroup.add(leftToggle);
  root.add(leftArmGroup);

  const rightArmGroup = new THREE.Group();
  rightArmGroup.position.set(-0.22, 0.24, -0.08);
  const rightArmMesh = new THREE.Mesh(armGeo, armMat);
  rightArmMesh.position.set(-0.04, 0.18, 0.08);
  rightArmMesh.rotation.set(0.25, 0, 0.2);
  rightArmGroup.add(rightArmMesh);
  const rightToggle = new THREE.Mesh(toggleGeo, toggleMat);
  rightToggle.position.set(-0.06, 0.36, 0.14);
  rightArmGroup.add(rightToggle);
  root.add(rightArmGroup);

  // 8. Pilot Aerodynamic Helmet & Glossy Tinted Visor
  const pilotHead = new THREE.Group();
  pilotHead.position.set(0, 0.44, -0.04);
  root.add(pilotHead);

  const helmetGeo = new THREE.SphereGeometry(0.15, 20, 16);
  helmetGeo.scale(0.95, 1.02, 1.16);
  disposables.push(helmetGeo);
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.18,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  disposables.push(helmetMat);
  const helmetMesh = new THREE.Mesh(helmetGeo, helmetMat);
  pilotHead.add(helmetMesh);

  const visorGeo = new THREE.SphereGeometry(
    0.152,
    18,
    12,
    -Math.PI * 0.38,
    Math.PI * 0.76,
    Math.PI * 0.25,
    Math.PI * 0.36
  );
  visorGeo.rotateY(Math.PI / 2);
  disposables.push(visorGeo);
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c4a6e,
    roughness: 0.08,
    metalness: 0.75,
    clearcoat: 1.0,
  });
  disposables.push(visorMat);
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.set(0, 0.01, 0.025);
  pilotHead.add(visorMesh);

  // 9. Cockpit Flight Deck & Variometer Instrument (visible in 1st person)
  const deckGeo = new THREE.BoxGeometry(0.22, 0.07, 0.14);
  disposables.push(deckGeo);
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.35,
  });
  disposables.push(deckMat);
  const flightDeck = new THREE.Mesh(deckGeo, deckMat);
  flightDeck.position.set(0, 0.14, 0.28);
  flightDeck.rotation.x = -0.55;
  root.add(flightDeck);

  const screenGeo = new THREE.PlaneGeometry(0.16, 0.09);
  disposables.push(screenGeo);
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    roughness: 0.2,
  });
  disposables.push(screenMat);
  const varioScreen = new THREE.Mesh(screenGeo, screenMat);
  varioScreen.position.set(0, 0.176, 0.28);
  varioScreen.rotation.x = -Math.PI / 2 - 0.55;
  root.add(varioScreen);

  // 10. Wingtip Airflow Ribbons
  const ribbonGeo = new THREE.PlaneGeometry(0.07, 1.35, 1, 6);
  ribbonGeo.translate(0, -0.675, 0);
  ribbonGeo.rotateX(Math.PI / 2);
  disposables.push(ribbonGeo);
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  disposables.push(ribbonMat);

  const leftRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  leftRibbon.position.set(5.38, -1.5, -0.95);
  canopyGroup.add(leftRibbon);

  const rightRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  rightRibbon.position.set(-5.38, -1.5, -0.95);
  canopyGroup.add(rightRibbon);

  const updateVisuals = (
    leftBrake: number,
    rightBrake: number,
    speedBar: number,
    airspeedMs: number,
    elapsed: number
  ) => {
    // Deform canopy trailing edge smoothly for left/right brakes
    const posAttr = canopyGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const len = posAttr.count;
    for (let i = 0; i < len; i++) {
      const s = spanNormAttr[i]; // -1 (right) .. +1 (left)
      const v = chordNormAttr[i]; // 0 (leading) .. 1 (trailing)
      const trailingFactor = Math.pow(Math.max(0, v - 0.45) / 0.55, 1.6);

      const leftWeight = THREE.MathUtils.clamp((s + 0.15) / 0.85, 0, 1);
      const rightWeight = THREE.MathUtils.clamp((-s + 0.15) / 0.85, 0, 1);
      const brakePull =
        (leftWeight * leftBrake + rightWeight * rightBrake) * trailingFactor;

      const idx = i * 3;
      arr[idx] = basePositions[idx];
      arr[idx + 1] = basePositions[idx + 1] - brakePull * 0.46;
      arr[idx + 2] = basePositions[idx + 2] - brakePull * 0.18;
    }
    posAttr.needsUpdate = true;

    // Speed bar pitches leading edge slightly downward
    canopyGroup.rotation.x = speedBar * 0.085 - ((leftBrake + rightBrake) * 0.5) * 0.06;

    // Animate pilot arms pulling brake toggles down
    leftArmGroup.position.y = 0.24 - leftBrake * 0.26;
    rightArmGroup.position.y = 0.24 - rightBrake * 0.26;

    // Flutter wingtip ribbons proportional to airspeed
    const flutterSpeed = 8 + airspeedMs * 1.4;
    leftRibbon.rotation.y = Math.sin(elapsed * flutterSpeed) * 0.18;
    leftRibbon.rotation.x = Math.cos(elapsed * flutterSpeed * 1.3) * 0.12;
    rightRibbon.rotation.y = Math.sin(elapsed * flutterSpeed + 1.4) * 0.18;
    rightRibbon.rotation.x = Math.cos(elapsed * flutterSpeed * 1.3 + 0.8) * 0.12;
  };

  const updateCanopyColors = (colors: GliderCanopyColors) => {
    paintCanopyCanvas(canopyCanvas, colors);
    canopyTexture.needsUpdate = true;
    stabiloMat.color.set(colors.secondary);
    ribbonMat.color.set(colors.accent);
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    root,
    canopyGroup,
    leftArmGroup,
    rightArmGroup,
    leftToggle,
    rightToggle,
    leftRibbon,
    rightRibbon,
    pilotHead,
    updateCanopyColors,
    updateVisuals,
    dispose,
  };
}
