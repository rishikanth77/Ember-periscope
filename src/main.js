// Logical (virtual) game resolution in pixels — single-screen workshop layout.
const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const MAX_DELTA_TIME = 0.05;

// Key layout anchors (logical coordinates).
const FLOOR_Y = 590;
const FORGE_CENTER_X = 640;
const HEARTH_TOP_Y = 472;
const BELLOWS_PIVOT_X = 398;
const BELLOWS_PIVOT_Y = 466;
const PERISCOPE_X = 918;
const PERISCOPE_BASE_Y = 390;
const RELAY_NODE = { x: 1055, y: 292 };

// Hidden corridor markers revealed by linking Node A (Prism) -> Node B (Relay) -> Corridor.
const CORRIDOR_TARGETS = [
  { id: "upper-flue", label: "Upper Flue Vent", angle: -1.28, x: 1095, y: 155 },
  { id: "side-shaft", label: "East Air Shaft", angle: -0.21, x: 1180, y: 265 },
  { id: "vault-arch", label: "Lower Vault Arch", angle: 0.81, x: 1150, y: 392 },
];

// Workshop obstructions that can block optical routes between nodes & corridors.
const CORRIDOR_OBSTACLES = [
  { id: "slag-pillar", label: "Slag Pillar", x: 1074, y: 218, r: 18 },
  { id: "chain-guard", label: "Chain Guard", x: 1104, y: 342, r: 16 },
];

// Patrolling sentries moving along workshop corridor paths.
function createSentries() {
  return [
    {
      id: "flue-sentry",
      label: "Flue Sentry",
      x: 1040,
      y: 178,
      r: 14,
      detectRadius: 46,
      startX: 1020,
      startY: 178,
      endX: 1215,
      endY: 178,
      t: 0.15,
      dir: 1,
      speed: 0.34,
      facing: 0,
      alerted: false,
    },
    {
      id: "vault-sentry",
      label: "Vault Sentry",
      x: 1188,
      y: 310,
      r: 14,
      detectRadius: 46,
      startX: 1188,
      startY: 250,
      endX: 1188,
      endY: 432,
      t: 0.35,
      dir: 1,
      speed: 0.28,
      facing: Math.PI / 2,
      alerted: false,
    },
  ];
}

/**
 * Returns true if segment (x1,y1)-(x2,y2) intersects circle (cx,cy,r).
 */
function segmentIntersectsCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(cx - x1, cy - y1) <= r;
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return Math.hypot(cx - px, cy - py) <= r;
}

/**
 * Returns the first obstacle blocking the segment, or null if the route is clear.
 */
function findRouteObstruction(x1, y1, x2, y2) {
  for (const obs of CORRIDOR_OBSTACLES) {
    if (segmentIntersectsCircle(x1, y1, x2, y2, obs.x, obs.y, obs.r)) {
      return obs;
    }
  }
  return null;
}

/**
 * Deterministic pseudo-random helper for consistent brick/coal textures.
 */
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates static geometry (bricks, coal chunks, hanging tools) once at init.
 */
function generateWorkshopAssets() {
  const rand = seededRandom(4207);

  // Stone wall bricks
  const bricks = [];
  const brickH = 38;
  for (let row = 0; row < 16; row++) {
    const y = row * brickH;
    const offset = row % 2 === 0 ? 0 : 42;
    for (let x = -42; x < LOGICAL_WIDTH + 84; x += 84) {
      bricks.push({
        x: x + offset,
        y,
        w: 80 + rand() * 3,
        h: brickH - 3,
        shade: 0.78 + rand() * 0.36,
      });
    }
  }

  // Charcoal chunks mounded inside the hearth
  const coals = [];
  for (let i = 0; i < 64; i++) {
    const t = rand() * 2 - 1; // -1 to 1 across hearth width
    const x = FORGE_CENTER_X + t * 142;
    const mound = Math.cos(t * Math.PI * 0.48) * 38;
    const y = HEARTH_TOP_Y - rand() * mound + 10;
    coals.push({
      x,
      y,
      rx: 10 + rand() * 14,
      ry: 7 + rand() * 9,
      angle: rand() * Math.PI,
      phase: rand() * Math.PI * 2,
      heatWeight: 0.4 + (1 - Math.abs(t)) * 0.6,
    });
  }
  // Draw back/lower coals first
  coals.sort((a, b) => a.y - b.y);

  // Floor flagstones
  const stones = [];
  for (let row = 0; row < 4; row++) {
    const y = FLOOR_Y + row * 36;
    const offset = row % 2 === 0 ? 0 : 60;
    for (let x = -60; x < LOGICAL_WIDTH + 120; x += 120) {
      stones.push({
        x: x + offset,
        y,
        w: 116,
        h: 32,
        shade: 0.8 + rand() * 0.3,
      });
    }
  }

  return { bricks, coals, stones };
}

// Active dying charcoal drafts sweeping across the workshop as environmental hazards.
function createCharcoalDrafts() {
  return [
    {
      id: "upper-draft",
      label: "Charcoal Draft",
      x: 1090,
      y: 205,
      baseY: 205,
      r: 34,
      speed: 62,
      minX: 985,
      maxX: 1215,
      dir: 1,
      phase: 0.4,
      triggered: false,
    },
    {
      id: "lower-draft",
      label: "Cinder Draft",
      x: 1140,
      y: 326,
      baseY: 326,
      r: 32,
      speed: 52,
      minX: 1015,
      maxX: 1225,
      dir: -1,
      phase: 2.2,
      triggered: false,
    },
  ];
}

/**
 * Core game state.
 */
function createInitialState() {
  return {
    running: false,
    elapsed: 0,
    fps: 0,
    frameCount: 0,
    fpsTimer: 0,
    dpr: 1,
    renderScale: 1,

    // Forge & bellows simulation
    bellowsPress: 0, // 0 = open, 1 = fully compressed
    bellowsTarget: 0,
    bellowsVelocity: 0,
    isPumping: false,
    airflow: 0, // 0..1 active air gust
    heat: 0.52, // 0..1 forge temperature
    flicker: 1,

    // Dynamic particles
    embers: [],
    smoke: [],
    puffs: [],
    emberSpawnAccum: 0,
    smokeSpawnAccum: 0,

    // Gravity shifting mechanic (rotates 90° clockwise every 5th player action)
    actionCount: 0,
    gravityIndex: 0, // 0=Down, 1=Left, 2=Up, 3=Right
    gravityAngle: 0, // smoothly interpolated radians
    targetGravityAngle: 0,
    gravityFlash: 0, // 0..1 brief visual cue on shift

    // Player interaction & two-node periscope mechanism state
    selectedNode: "primary", // 'primary' (Node A) | 'relay' (Node B)
    prismAngle: -0.22, // smoothly interpolated display angle (radians)
    targetPrismAngle: -0.22, // desired angle from input
    relayAngle: -0.21, // smoothly interpolated Node B mirror angle
    targetRelayAngle: -0.21,
    nodesLinked: false, // true when Node A beam hits Node B
    stalkHeight: 0.55, // smoothly interpolated height (0..1)
    targetStalkHeight: 0.55, // desired height from input
    inspectMode: false, // true when looking through eyepiece
    inspectedId: null,
    corridorStatus: "UNLINKED", // 'UNLINKED' | 'SCANNING' | 'CLEAR' | 'OBSTRUCTED'
    activeObstruction: null, // obstacle object blocking current beam
    sentries: createSentries(),
    sentryAlert: false,
    drafts: createCharcoalDrafts(),
    draftHazard: false,
    hazardExposure: 0, // 0..1 critical exposure meter
    gameStatus: "playing", // 'playing' | 'victory' | 'breach'
    discovered: {},
    corridorReveal: {}, // target.id -> 0..1 reveal progress
    hoveredControl: null, // 'bellows' | 'prism' | 'relay' | 'stalk' | 'eyepiece' | null
    activeDrag: null, // 'bellows' | 'prism' | 'relay' | 'stalk' | null
    keys: {},
    pointer: { x: LOGICAL_WIDTH / 2, y: LOGICAL_HEIGHT / 2 },

    // Static workshop geometry
    assets: generateWorkshopAssets(),
  };
}

/**
 * Resizes the canvas to fit the viewport while preserving logical aspect ratio
 * and accounting for devicePixelRatio.
 */
function resizeCanvas(canvas, ctx, state) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const scale = Math.min(vw / LOGICAL_WIDTH, vh / LOGICAL_HEIGHT);

  const cssWidth = Math.floor(LOGICAL_WIDTH * scale);
  const cssHeight = Math.floor(LOGICAL_HEIGHT * scale);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  canvas.width = Math.floor(cssWidth * dpr);
  canvas.height = Math.floor(cssHeight * dpr);

  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);

  state.renderScale = scale;
  state.dpr = dpr;
}

function spawnEmber(state, burst = false) {
  const spread = burst ? 115 : 140;
  const speed = burst ? 110 + Math.random() * 190 : 40 + Math.random() * 95;
  // Rise opposite the current gravity vector
  const gx = -Math.sin(state.gravityAngle);
  const gy = Math.cos(state.gravityAngle);
  const upX = -gx;
  const upY = -gy;
  state.embers.push({
    x: FORGE_CENTER_X + (Math.random() * 2 - 1) * spread,
    y: HEARTH_TOP_Y - Math.random() * 18,
    vx: upX * speed + (Math.random() * 2 - 1) * (burst ? 95 : 40),
    vy: upY * speed + (Math.random() * 2 - 1) * (burst ? 55 : 22),
    size: 1.5 + Math.random() * (burst ? 3.5 : 2.6),
    life: 0,
    maxLife: 0.9 + Math.random() * 1.4,
    wobble: Math.random() * Math.PI * 2,
  });
}

function spawnSmoke(state) {
  const speed = 38 + Math.random() * 44;
  const gx = -Math.sin(state.gravityAngle);
  const gy = Math.cos(state.gravityAngle);
  state.smoke.push({
    x: FORGE_CENTER_X + (Math.random() * 2 - 1) * 110,
    y: HEARTH_TOP_Y - 26,
    vx: -gx * speed + (Math.random() * 2 - 1) * 16,
    vy: -gy * speed + (Math.random() * 2 - 1) * 10,
    size: 20 + Math.random() * 26,
    life: 0,
    maxLife: 2.2 + Math.random() * 1.6,
  });
}

/**
 * Tracks every valid player action, triggers a 90° clockwise gravity rotation
 * on the 5th action, and resets the counter cleanly to 0 after each rotation.
 */
function registerAction(state) {
  if (state.gameStatus !== "playing") return;
  state.actionCount += 1;
  if (state.actionCount >= 5) {
    state.actionCount = 0;
    state.gravityIndex = (state.gravityIndex + 1) % 4;
    state.targetGravityAngle += Math.PI / 2;
    state.gravityFlash = 1;
  }
}

function spawnAirPuff(state, strength) {
  state.puffs.push({
    x: BELLOWS_PIVOT_X + 68,
    y: BELLOWS_PIVOT_Y + 4,
    vx: 150 + strength * 170,
    vy: -12 + (Math.random() * 2 - 1) * 28,
    size: 8 + strength * 10,
    life: 0,
    maxLife: 0.35 + Math.random() * 0.18,
  });
}

/**
 * Advances simulation by dt seconds.
 */
function update(state, dt) {
  state.elapsed += dt;
  if (state.gameStatus !== "playing") {
    return;
  }

  // Smooth gravity angle interpolation and shift flash decay
  const gravSmooth = 1 - Math.exp(-7.5 * dt);
  state.gravityAngle += (state.targetGravityAngle - state.gravityAngle) * gravSmooth;
  state.gravityFlash = Math.max(0, state.gravityFlash - dt * 1.8);

  // Keyboard-driven controls adapted to the current gravity direction
  const rawX =
    (state.keys.KeyD || state.keys.ArrowRight ? 1 : 0) -
    (state.keys.KeyA || state.keys.ArrowLeft ? 1 : 0);
  const rawY =
    (state.keys.KeyW || state.keys.ArrowUp ? 1 : 0) -
    (state.keys.KeyS || state.keys.ArrowDown ? 1 : 0);

  // Rotate player input by the active discrete gravity orientation (0, 90, 180, 270 deg CW)
  const gAngle = state.gravityIndex * (Math.PI / 2);
  const cosG = Math.round(Math.cos(gAngle));
  const sinG = Math.round(Math.sin(gAngle));
  const moveH = rawX * cosG + rawY * sinG;
  const moveV = -rawX * sinG + rawY * cosG;

  const rotateSpeed = 1.65;
  if (moveH !== 0) {
    if (state.selectedNode === "relay") {
      state.targetRelayAngle += moveH * rotateSpeed * dt;
    } else {
      state.targetPrismAngle += moveH * rotateSpeed * dt;
    }
  }
  state.targetPrismAngle = Math.max(-1.15, Math.min(1.05, state.targetPrismAngle));
  state.targetRelayAngle = Math.max(-1.75, Math.min(1.25, state.targetRelayAngle));

  const stalkSpeed = 0.85;
  if (moveV !== 0) {
    state.targetStalkHeight += moveV * stalkSpeed * dt;
  }
  state.targetStalkHeight = Math.max(0, Math.min(1, state.targetStalkHeight));

  // Smooth exponential damping for both optical nodes & stalk elevation
  const smooth = 1 - Math.exp(-10 * dt);
  state.prismAngle += (state.targetPrismAngle - state.prismAngle) * smooth;
  state.relayAngle += (state.targetRelayAngle - state.relayAngle) * smooth;
  state.stalkHeight += (state.targetStalkHeight - state.stalkHeight) * smooth;

  // Update patrolling sentries along their corridor paths
  for (const sentry of state.sentries) {
    sentry.t += sentry.dir * sentry.speed * dt;
    if (sentry.t >= 1) {
      sentry.t = 1;
      sentry.dir = -1;
    } else if (sentry.t <= 0) {
      sentry.t = 0;
      sentry.dir = 1;
    }
    const nextX = sentry.startX + (sentry.endX - sentry.startX) * sentry.t;
    const nextY = sentry.startY + (sentry.endY - sentry.startY) * sentry.t;
    sentry.facing = Math.atan2(
      (sentry.endY - sentry.startY) * sentry.dir,
      (sentry.endX - sentry.startX) * sentry.dir
    );
    sentry.x = nextX;
    sentry.y = nextY;
    sentry.alerted = false;
  }

  // Check if Node A (Primary Prism) beam strikes Node B (Relay Mirror)
  const geo = getPeriscopeGeometry(state);
  const angleToRelay = Math.atan2(RELAY_NODE.y - geo.prismY, RELAY_NODE.x - geo.prismX);
  const linkObs = findRouteObstruction(geo.prismX, geo.prismY, RELAY_NODE.x, RELAY_NODE.y);
  state.nodesLinked = Math.abs(state.prismAngle - angleToRelay) < 0.24 && !linkObs;

  // Update moving dying charcoal drafts
  for (const draft of state.drafts) {
    draft.x += draft.dir * draft.speed * dt;
    if (draft.x >= draft.maxX) {
      draft.x = draft.maxX;
      draft.dir = -1;
    } else if (draft.x <= draft.minX) {
      draft.x = draft.minX;
      draft.dir = 1;
    }
    draft.y = draft.baseY + Math.sin(state.elapsed * 2.1 + draft.phase) * 18;
    draft.triggered = false;
  }

  // When both nodes are linked, check whether Node B's beam hits a clear, obstructed, sentry-guarded, or draft-hazard route
  state.inspectedId = null;
  state.activeObstruction = linkObs;
  state.sentryAlert = false;
  state.draftHazard = false;
  state.corridorStatus = state.nodesLinked ? "SCANNING" : linkObs ? "OBSTRUCTED" : "UNLINKED";

  for (const target of CORRIDOR_TARGETS) {
    const angleDiff = Math.abs(state.relayAngle - target.angle);
    const aligned = state.nodesLinked && angleDiff < 0.28;
    const prev = state.corridorReveal[target.id] || 0;

    if (aligned) {
      state.inspectedId = target.id;
      const obs = findRouteObstruction(RELAY_NODE.x, RELAY_NODE.y, target.x, target.y);

      // Check sentry collision / detection zone against the active beam
      let hitSentry = null;
      for (const sentry of state.sentries) {
        if (
          segmentIntersectsCircle(
            RELAY_NODE.x,
            RELAY_NODE.y,
            target.x,
            target.y,
            sentry.x,
            sentry.y,
            sentry.detectRadius * 0.72
          )
        ) {
          sentry.alerted = true;
          hitSentry = sentry;
        }
      }

      if (hitSentry) {
        state.sentryAlert = true;
        state.corridorStatus = "ALERT";
        if (!state.discovered[target.id]) {
          state.corridorReveal[target.id] = Math.max(0, prev - 0.65 * dt);
        }
      } else {
        // Check active dying charcoal draft hazards against the beam
        let hitDraft = null;
        for (const draft of state.drafts) {
          if (
            segmentIntersectsCircle(
              RELAY_NODE.x,
              RELAY_NODE.y,
              target.x,
              target.y,
              draft.x,
              draft.y,
              draft.r
            )
          ) {
            draft.triggered = true;
            hitDraft = draft;
          }
        }

        if (hitDraft) {
          state.draftHazard = true;
          state.corridorStatus = "DRAFT";
          if (!state.discovered[target.id]) {
            state.corridorReveal[target.id] = Math.max(0, prev - 0.58 * dt);
          }
        } else if (obs) {
          state.activeObstruction = obs;
          state.corridorStatus = "OBSTRUCTED";
          if (!state.discovered[target.id]) {
            state.corridorReveal[target.id] = Math.max(0, prev - 0.5 * dt);
          }
        } else {
          state.corridorStatus = "CLEAR";
          const fillRate = state.inspectMode ? 1.5 : 0.82;
          const next = Math.min(1, prev + fillRate * dt);
          state.corridorReveal[target.id] = next;
          if (next >= 1) {
            state.discovered[target.id] = true;
          }
        }
      }
    } else if (!state.discovered[target.id]) {
      state.corridorReveal[target.id] = Math.max(0, prev - 0.32 * dt);
    }
  }

  // Critical hazard system: sentry alerts & charcoal drafts raise exposure
  if (state.corridorStatus === "ALERT") {
    state.hazardExposure = Math.min(1, state.hazardExposure + 0.42 * dt);
  } else if (state.corridorStatus === "DRAFT") {
    state.hazardExposure = Math.min(1, state.hazardExposure + 0.34 * dt);
  } else {
    state.hazardExposure = Math.max(0, state.hazardExposure - 0.24 * dt);
  }

  if (state.hazardExposure >= 1) {
    state.gameStatus = "breach";
  } else if (Object.keys(state.discovered).length >= CORRIDOR_TARGETS.length) {
    state.gameStatus = "victory";
  }

  // FPS counter
  state.frameCount += 1;
  state.fpsTimer += dt;
  if (state.fpsTimer >= 0.5) {
    state.fps = Math.round(state.frameCount / state.fpsTimer);
    state.frameCount = 0;
    state.fpsTimer = 0;
  }

  // Smooth spring motion for bellows compression
  state.bellowsTarget = state.isPumping ? 1 : 0;
  const prevPress = state.bellowsPress;
  const stiffness = state.isPumping ? 14 : 6.5;
  state.bellowsPress += (state.bellowsTarget - state.bellowsPress) * Math.min(1, dt * stiffness);
  const compressSpeed = Math.max(0, (state.bellowsPress - prevPress) / Math.max(dt, 0.0001));

  // Airflow pulses when compressing bellows
  if (compressSpeed > 0.25) {
    const push = Math.min(1, compressSpeed * 0.45);
    state.airflow = Math.min(1, state.airflow + push * dt * 5.2);
    state.heat = Math.min(1, state.heat + push * dt * 0.36);

    if (Math.random() < Math.min(0.9, push * 0.7)) {
      spawnAirPuff(state, push);
    }
    if (Math.random() < 0.75) {
      spawnEmber(state, true);
    }
  } else {
    state.airflow = Math.max(0, state.airflow - dt * 2.2);
  }

  // Gentle natural cooling toward warm idle glow
  const coolRate = state.heat > 0.32 ? 0.045 : 0.012;
  state.heat = Math.max(0.22, state.heat - coolRate * dt);

  // Subtle firelight flicker
  state.flicker =
    0.94 +
    Math.sin(state.elapsed * 7.3) * 0.03 +
    Math.sin(state.elapsed * 19.1) * 0.02 +
    state.airflow * 0.14;

  // Ambient embers
  const emberRate = 5 + state.heat * 26 + state.airflow * 32;
  state.emberSpawnAccum += dt * emberRate;
  while (state.emberSpawnAccum >= 1) {
    state.emberSpawnAccum -= 1;
    spawnEmber(state, state.airflow > 0.35);
  }

  // Ambient smoke
  const smokeRate = 2.5 + (1 - state.heat * 0.35) * 4;
  state.smokeSpawnAccum += dt * smokeRate;
  while (state.smokeSpawnAccum >= 1) {
    state.smokeSpawnAccum -= 1;
    spawnSmoke(state);
  }

  // Update embers
  for (let i = state.embers.length - 1; i >= 0; i--) {
    const e = state.embers[i];
    e.life += dt;
    if (e.life >= e.maxLife) {
      state.embers.splice(i, 1);
      continue;
    }
    e.x += (e.vx + Math.sin(state.elapsed * 5 + e.wobble) * 28) * dt;
    e.y += e.vy * dt;
    e.vy *= 0.992;
  }

  // Update smoke
  for (let i = state.smoke.length - 1; i >= 0; i--) {
    const s = state.smoke[i];
    s.life += dt;
    if (s.life >= s.maxLife) {
      state.smoke.splice(i, 1);
      continue;
    }
    s.x += (s.vx + Math.sin(state.elapsed * 1.4 + i) * 10) * dt;
    s.y += s.vy * dt;
    s.size += dt * 16;
  }

  // Update air puffs with subtle gravity-adapted buoyancy
  const gravX = -Math.sin(state.gravityAngle);
  const gravY = Math.cos(state.gravityAngle);
  for (let i = state.puffs.length - 1; i >= 0; i--) {
    const p = state.puffs[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      state.puffs.splice(i, 1);
      continue;
    }
    p.vx += -gravX * 60 * dt;
    p.vy += -gravY * 60 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.size += dt * 36;
  }
}

/* ===========================
   RENDERING HELPERS
   =========================== */

function drawBackgroundWall(ctx, state) {
  // Base dark masonry gradient
  const wallGrad = ctx.createLinearGradient(0, 0, 0, FLOOR_Y);
  wallGrad.addColorStop(0, "#0b0c10");
  wallGrad.addColorStop(0.55, "#15161b");
  wallGrad.addColorStop(1, "#1e1a18");
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, FLOOR_Y);

  // Bricks
  for (const b of state.assets.bricks) {
    const v = Math.floor(24 * b.shade);
    ctx.fillStyle = `rgb(${v + 4}, ${v}, ${v + 2})`;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  }

  // Recessed dark arches for depth
  ctx.fillStyle = "rgba(8, 8, 10, 0.55)";
  const archPositions = [210, 1060];
  for (const ax of archPositions) {
    ctx.beginPath();
    ctx.moveTo(ax - 115, FLOOR_Y);
    ctx.lineTo(ax - 115, 290);
    ctx.arc(ax, 290, 115, Math.PI, 0);
    ctx.lineTo(ax + 115, FLOOR_Y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 160, 80, 0.06)";
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  // Floor
  ctx.fillStyle = "#101013";
  ctx.fillRect(0, FLOOR_Y, LOGICAL_WIDTH, LOGICAL_HEIGHT - FLOOR_Y);
  for (const st of state.assets.stones) {
    const c = Math.floor(22 * st.shade);
    ctx.fillStyle = `rgb(${c + 3}, ${c + 2}, ${c + 4})`;
    ctx.fillRect(st.x, st.y, st.w, st.h);
  }

  // Soot shadow along ceiling
  const topShadow = ctx.createLinearGradient(0, 0, 0, 180);
  topShadow.addColorStop(0, "rgba(0,0,0,0.85)");
  topShadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, 180);
}

function drawWarmAmbientGlow(ctx, state) {
  const glowRadius = 560 + state.heat * 260;
  const alpha = (0.28 + state.heat * 0.42) * state.flicker;
  const g = ctx.createRadialGradient(
    FORGE_CENTER_X,
    HEARTH_TOP_Y - 12,
    24,
    FORGE_CENTER_X,
    HEARTH_TOP_Y - 12,
    glowRadius
  );
  g.addColorStop(0, `rgba(255, 160, 50, ${alpha})`);
  g.addColorStop(0.32, `rgba(235, 88, 22, ${alpha * 0.58})`);
  g.addColorStop(0.68, `rgba(120, 32, 12, ${alpha * 0.25})`);
  g.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
}

function drawCeilingAndMachinery(ctx, state) {
  // Heavy overhead timber/iron beam
  ctx.fillStyle = "#171413";
  ctx.fillRect(0, 42, LOGICAL_WIDTH, 28);
  ctx.fillStyle = "#2b2522";
  ctx.fillRect(0, 68, LOGICAL_WIDTH, 4);

  // Overhead iron crane rail & rivets
  ctx.fillStyle = "#23252a";
  ctx.fillRect(0, 86, LOGICAL_WIDTH, 14);
  ctx.fillStyle = "#3a3d44";
  for (let x = 24; x < LOGICAL_WIDTH; x += 64) {
    ctx.beginPath();
    ctx.arc(x, 93, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hanging iron chain on the left
  ctx.strokeStyle = "#3b3e45";
  ctx.lineWidth = 4;
  ctx.setLineDash([8, 4]);
  ctx.beginPath();
  ctx.moveTo(150, 100);
  ctx.lineTo(150, 290);
  ctx.stroke();
  ctx.setLineDash([]);

  // Hook at bottom of chain
  ctx.beginPath();
  ctx.arc(150, 302, 10, -Math.PI * 0.2, Math.PI * 1.1);
  ctx.stroke();

  // Wall tool rack (left arch)
  ctx.fillStyle = "#222429";
  ctx.fillRect(110, 310, 196, 12);
  // Hanging hammer silhouettes
  const tools = [138, 178, 222, 266];
  for (let i = 0; i < tools.length; i++) {
    const tx = tools[i];
    ctx.fillStyle = "#2e241d";
    ctx.fillRect(tx - 4, 322, 8, 72 + (i % 2) * 18);
    ctx.fillStyle = i % 2 === 0 ? "#434750" : "#554b42";
    if (i % 2 === 0) {
      ctx.fillRect(tx - 16, 386, 32, 14);
    } else {
      ctx.fillRect(tx - 8, 396, 16, 26);
    }
  }

  // Hanging gear/wheel assembly near right
  ctx.save();
  ctx.translate(1055, 190);
  ctx.rotate(state.elapsed * (0.18 + state.airflow * 0.6));
  ctx.strokeStyle = "#353840";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 6;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
    ctx.stroke();
  }
  ctx.fillStyle = "#5a4636";
  ctx.beginPath();
  ctx.arc(0, 0, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Iron pipe connecting gear area down to forge wall
  ctx.strokeStyle = "#2a2d33";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(1055, 234);
  ctx.lineTo(1055, 360);
  ctx.lineTo(940, 360);
  ctx.stroke();
}

function drawSmoke(ctx, state) {
  for (const s of state.smoke) {
    const t = s.life / s.maxLife;
    const alpha = (1 - t) * 0.24;
    ctx.fillStyle = `rgba(38, 32, 30, ${alpha})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawForgeHoodAndHearth(ctx, state) {
  // Flue chimney pipe up to ceiling
  const flueGrad = ctx.createLinearGradient(FORGE_CENTER_X - 95, 0, FORGE_CENTER_X + 95, 0);
  flueGrad.addColorStop(0, "#181a1f");
  flueGrad.addColorStop(0.5, "#32353d");
  flueGrad.addColorStop(1, "#14161a");
  ctx.fillStyle = flueGrad;
  ctx.fillRect(FORGE_CENTER_X - 92, 0, 184, 150);

  // Riveted iron hood
  const hoodGrad = ctx.createLinearGradient(FORGE_CENTER_X - 220, 140, FORGE_CENTER_X + 220, 340);
  hoodGrad.addColorStop(0, "#1b1d22");
  hoodGrad.addColorStop(0.45, "#2f323a");
  hoodGrad.addColorStop(1, "#16181c");
  ctx.fillStyle = hoodGrad;
  ctx.beginPath();
  ctx.moveTo(FORGE_CENTER_X - 92, 140);
  ctx.lineTo(FORGE_CENTER_X + 92, 140);
  ctx.lineTo(FORGE_CENTER_X + 215, 305);
  ctx.lineTo(FORGE_CENTER_X - 215, 305);
  ctx.closePath();
  ctx.fill();

  // Warm under-rim glow reflecting off hood lip
  ctx.fillStyle = `rgba(255, 130, 42, ${0.18 + state.heat * 0.42})`;
  ctx.fillRect(FORGE_CENTER_X - 215, 301, 430, 6);

  // Hood rivets
  ctx.fillStyle = "#484b54";
  for (let x = FORGE_CENTER_X - 196; x <= FORGE_CENTER_X + 196; x += 49) {
    ctx.beginPath();
    ctx.arc(x, 294, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Diegetic Heat Gauge mounted on hood front
  const gx = FORGE_CENTER_X;
  const gy = 228;
  ctx.fillStyle = "#161412";
  ctx.beginPath();
  ctx.arc(gx, gy, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#8a6a3f";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Heat arc background
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(gx, gy, 24, Math.PI * 0.75, Math.PI * 2.25);
  ctx.stroke();

  // Heat arc active fill
  const heatAngle = Math.PI * 0.75 + state.heat * Math.PI * 1.5;
  ctx.strokeStyle = state.heat > 0.78 ? "#ffe082" : state.heat > 0.48 ? "#ff8c24" : "#b8431b";
  ctx.beginPath();
  ctx.arc(gx, gy, 24, Math.PI * 0.75, heatAngle);
  ctx.stroke();

  // Needle
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(heatAngle);
  ctx.strokeStyle = "#f2e5d5";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-5, 0);
  ctx.lineTo(22, 0);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#b8915a";
  ctx.beginPath();
  ctx.arc(gx, gy, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Brick hearth base
  const baseLeft = FORGE_CENTER_X - 205;
  const baseW = 410;
  ctx.fillStyle = "#262220";
  ctx.fillRect(baseLeft, HEARTH_TOP_Y, baseW, FLOOR_Y - HEARTH_TOP_Y);

  // Inner ash arch under hearth
  ctx.fillStyle = "#0e0c0c";
  ctx.beginPath();
  ctx.moveTo(FORGE_CENTER_X - 88, FLOOR_Y);
  ctx.lineTo(FORGE_CENTER_X - 88, 535);
  ctx.arc(FORGE_CENTER_X, 535, 88, Math.PI, 0);
  ctx.lineTo(FORGE_CENTER_X + 88, FLOOR_Y);
  ctx.closePath();
  ctx.fill();

  // Hearth iron rim
  ctx.fillStyle = "#34373e";
  ctx.fillRect(baseLeft - 12, HEARTH_TOP_Y - 6, baseW + 24, 14);
}

function drawCharcoalBed(ctx, state) {
  // Intense under-bed fire glow
  const coreAlpha = (0.45 + state.heat * 0.55) * state.flicker;
  const bedGrad = ctx.createRadialGradient(
    FORGE_CENTER_X,
    HEARTH_TOP_Y - 6,
    18,
    FORGE_CENTER_X,
    HEARTH_TOP_Y - 6,
    180
  );
  bedGrad.addColorStop(0, `rgba(255, 240, 175, ${coreAlpha})`);
  bedGrad.addColorStop(0.35, `rgba(255, 118, 24, ${coreAlpha * 0.9})`);
  bedGrad.addColorStop(0.75, `rgba(180, 42, 10, ${coreAlpha * 0.45})`);
  bedGrad.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = bedGrad;
  ctx.fillRect(FORGE_CENTER_X - 200, HEARTH_TOP_Y - 110, 400, 130);

  // Layered charcoal chunks with glowing fissures
  for (const c of state.assets.coals) {
    const pulse = 0.85 + Math.sin(state.elapsed * 5 + c.phase) * 0.15;
    const localHeat = Math.min(1, state.heat * c.heatWeight * pulse * 1.15);

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    // Coal body
    const r = Math.floor(26 + localHeat * 175);
    const g = Math.floor(18 + Math.max(0, localHeat - 0.3) * 120);
    const b = Math.floor(16 + Math.max(0, localHeat - 0.72) * 90);
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;

    ctx.beginPath();
    ctx.ellipse(0, 0, c.rx, c.ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hot ember edge highlight
    if (localHeat > 0.45) {
      ctx.strokeStyle = `rgba(255, 210, 105, ${(localHeat - 0.45) * 0.85})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  }

  // Dynamic flame tongues when heat is high or air is blowing
  const flameCount = 7;
  const flamePower = state.heat * 0.65 + state.airflow * 0.9;
  for (let i = 0; i < flameCount; i++) {
    const offset = (i - (flameCount - 1) / 2) * 32;
    const h = (26 + Math.sin(state.elapsed * 11 + i * 1.7) * 14) * flamePower;
    const fx = FORGE_CENTER_X + offset + state.airflow * 18;
    const fy = HEARTH_TOP_Y - 12;

    const fg = ctx.createLinearGradient(fx, fy, fx, fy - h);
    fg.addColorStop(0, "rgba(255, 240, 180, 0.82)");
    fg.addColorStop(0.5, "rgba(255, 120, 22, 0.55)");
    fg.addColorStop(1, "rgba(255, 60, 10, 0)");

    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(fx - 18, fy);
    ctx.quadraticCurveTo(fx + Math.sin(state.elapsed * 9 + i) * 12, fy - h * 0.65, fx, fy - h);
    ctx.quadraticCurveTo(fx - Math.sin(state.elapsed * 8 + i) * 10, fy - h * 0.6, fx + 18, fy);
    ctx.closePath();
    ctx.fill();
  }
}

function drawBellows(ctx, state) {
  // Support stand on floor
  ctx.fillStyle = "#2b2019";
  ctx.fillRect(218, 466, 20, FLOOR_Y - 466);
  ctx.fillRect(362, 466, 20, FLOOR_Y - 466);
  ctx.fillStyle = "#3a2c22";
  ctx.fillRect(198, 460, 228, 12);

  // Riveted iron tuyere nozzle pipe into the forge hearth
  const pipeGrad = ctx.createLinearGradient(0, 452, 0, 480);
  pipeGrad.addColorStop(0, "#484c55");
  pipeGrad.addColorStop(0.5, "#282b31");
  pipeGrad.addColorStop(1, "#181a1e");
  ctx.fillStyle = pipeGrad;
  ctx.fillRect(BELLOWS_PIVOT_X - 4, 454, 78, 24);

  // Brass collar band
  ctx.fillStyle = "#9c7844";
  ctx.fillRect(BELLOWS_PIVOT_X + 14, 451, 10, 30);

  // Air puffs shooting from nozzle into coals
  for (const p of state.puffs) {
    const t = p.life / p.maxLife;
    ctx.fillStyle = `rgba(255, 220, 170, ${(1 - t) * 0.38})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Animated leather accordion folds & wood paddle
  const maxSpread = 86;
  const minSpread = 22;
  const spread = maxSpread - state.bellowsPress * (maxSpread - minSpread);

  const noseX = BELLOWS_PIVOT_X;
  const noseY = BELLOWS_PIVOT_Y;
  const backX = 205;
  const bottomY = noseY + 8;
  const topY = bottomY - spread;

  // Leather bag body
  ctx.fillStyle = "#3c261c";
  ctx.beginPath();
  ctx.moveTo(noseX, noseY - 12);
  ctx.lineTo(backX, topY);
  ctx.lineTo(backX, bottomY);
  ctx.lineTo(noseX, noseY + 12);
  ctx.closePath();
  ctx.fill();

  // Accordion crease lines
  const folds = 4;
  ctx.strokeStyle = "#22140e";
  ctx.lineWidth = 3;
  for (let i = 1; i < folds; i++) {
    const f = i / folds;
    const fy = topY + (bottomY - topY) * f;
    ctx.beginPath();
    ctx.moveTo(backX, fy);
    ctx.lineTo(noseX, noseY - 12 + 24 * f);
    ctx.stroke();
  }

  // Top wood paddle
  ctx.strokeStyle = "#6e4b32";
  ctx.lineWidth = 14;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(backX - 18, topY);
  ctx.lineTo(noseX, noseY - 12);
  ctx.stroke();

  // Bottom wood paddle
  ctx.strokeStyle = "#543824";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(backX - 10, bottomY);
  ctx.lineTo(noseX, noseY + 12);
  ctx.stroke();
  ctx.lineCap = "butt";

  // Pull chain attached to handle of top paddle
  const handleX = backX - 16;
  const handleY = topY;
  ctx.strokeStyle = "#555963";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(handleX, 100);
  ctx.lineTo(handleX, handleY);
  ctx.stroke();

  // Brass handle ring
  ctx.strokeStyle = "#b8904f";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(handleX, handleY + 16, 10, 0, Math.PI * 2);
  ctx.stroke();
}

function drawAnvilAndQuenchBarrel(ctx, state) {
  // Anvil stump
  const ax = 1005;
  ctx.fillStyle = "#3a291e";
  ctx.fillRect(ax - 48, 505, 96, FLOOR_Y - 505);
  ctx.fillStyle = "#261a13";
  ctx.fillRect(ax - 52, 505, 104, 10);

  // Iron anvil silhouette
  ctx.fillStyle = "#2e3138";
  ctx.beginPath();
  ctx.moveTo(ax - 56, 505);
  ctx.lineTo(ax - 42, 472);
  ctx.lineTo(ax - 88, 456); // horn
  ctx.lineTo(ax - 40, 444);
  ctx.lineTo(ax + 68, 444); // face
  ctx.lineTo(ax + 68, 466);
  ctx.lineTo(ax + 40, 476);
  ctx.lineTo(ax + 52, 505);
  ctx.closePath();
  ctx.fill();

  // Specular firelight edge along left side of anvil
  ctx.strokeStyle = `rgba(255, 152, 68, ${0.28 + state.heat * 0.48})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(ax - 86, 456);
  ctx.lineTo(ax - 40, 444);
  ctx.lineTo(ax + 66, 444);
  ctx.stroke();

  // Oak quench barrel on far right
  const bx = 1152;
  ctx.fillStyle = "#2c2019";
  ctx.fillRect(bx - 42, 512, 84, FLOOR_Y - 512);
  // Iron hoops
  ctx.fillStyle = "#393c44";
  ctx.fillRect(bx - 44, 526, 88, 8);
  ctx.fillRect(bx - 44, 566, 88, 8);
  // Shimmering water surface
  ctx.fillStyle = `rgba(255, 130, 50, ${0.14 + state.heat * 0.22})`;
  ctx.beginPath();
  ctx.ellipse(bx, 512, 42, 8, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawEmbers(ctx, state) {
  for (const e of state.embers) {
    const t = e.life / e.maxLife;
    const alpha = Math.max(0, 1 - t);
    ctx.fillStyle =
      t < 0.35
        ? `rgba(255, 240, 160, ${alpha})`
        : `rgba(255, 118, 28, ${alpha})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.size * (1 - t * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
}

function getPeriscopeGeometry(state) {
  const stalkTopY = PERISCOPE_BASE_Y - (90 + state.stalkHeight * 145);
  return {
    baseX: PERISCOPE_X,
    baseY: PERISCOPE_BASE_Y,
    topY: stalkTopY,
    prismX: PERISCOPE_X,
    prismY: stalkTopY,
    eyepieceX: PERISCOPE_X - 42,
    eyepieceY: PERISCOPE_BASE_Y - 12,
  };
}

function drawPeriscopeAndCorridors(ctx, state) {
  const geo = getPeriscopeGeometry(state);
  const intakeX = FORGE_CENTER_X + 195;
  const intakeY = HEARTH_TOP_Y - 2;
  const relayX = geo.baseX;
  const relayY = geo.baseY + 8;

  // 1. Cinder-hearth optical intake conduit connecting forge hearth -> periscope base
  ctx.save();
  ctx.strokeStyle = "#26282e";
  ctx.lineWidth = 18;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(intakeX, intakeY);
  ctx.lineTo(intakeX + 34, intakeY);
  ctx.lineTo(relayX, relayY + 18);
  ctx.stroke();

  // Inner brass/ember optical core showing heat-fed illumination
  const conduitGlow = 0.25 + state.heat * 0.65;
  ctx.strokeStyle = state.inspectMode
    ? `rgba(125, 232, 255, ${conduitGlow})`
    : `rgba(255, 148, 52, ${conduitGlow})`;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(intakeX, intakeY);
  ctx.lineTo(intakeX + 34, intakeY);
  ctx.lineTo(relayX, relayY + 18);
  ctx.stroke();
  ctx.restore();

  // 2. Corridor inspection targets (optical nodes in the dark bay)
  let nextTarget = null;
  for (const target of CORRIDOR_TARGETS) {
    if (!state.discovered[target.id] && !nextTarget) {
      nextTarget = target;
    }
    const isFocused = state.inspectedId === target.id;
    const isDiscovered = Boolean(state.discovered[target.id]);
    const reveal = state.corridorReveal[target.id] || 0;
    const glowAlpha = isFocused ? 0.96 : isDiscovered ? 0.65 : 0.22;

    ctx.save();
    // Revealed safe corridor passage beam extending past the node
    if (reveal > 0.02) {
      const corridorGrad = ctx.createRadialGradient(
        target.x,
        target.y,
        6,
        target.x,
        target.y,
        68 * (0.6 + reveal * 0.4)
      );
      corridorGrad.addColorStop(
        0,
        isDiscovered
          ? `rgba(110, 245, 190, ${0.42 * reveal})`
          : `rgba(120, 235, 255, ${0.34 * reveal})`
      );
      corridorGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = corridorGrad;
      ctx.beginPath();
      ctx.arc(target.x, target.y, 68, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer ring
    ctx.strokeStyle = isDiscovered
      ? `rgba(110, 245, 190, ${glowAlpha})`
      : isFocused
        ? `rgba(120, 235, 255, ${glowAlpha})`
        : `rgba(180, 190, 210, ${glowAlpha})`;
    ctx.lineWidth = isFocused || isDiscovered ? 2.6 : 1.5;
    ctx.beginPath();
    ctx.arc(target.x, target.y, isFocused ? 21 : 14, 0, Math.PI * 2);
    ctx.stroke();

    // Radial lock-on progress arc while aligning
    if (reveal > 0 && !isDiscovered) {
      ctx.strokeStyle = "#8ff0ff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        target.x,
        target.y,
        26,
        -Math.PI / 2,
        -Math.PI / 2 + reveal * Math.PI * 2
      );
      ctx.stroke();
    }

    // Inner optical node core
    ctx.fillStyle = isDiscovered
      ? "rgba(130, 255, 200, 0.95)"
      : isFocused
        ? "rgba(185, 248, 255, 0.95)"
        : "rgba(160, 175, 195, 0.3)";
    ctx.beginPath();
    ctx.arc(target.x, target.y, isFocused || isDiscovered ? 5.5 : 3.5, 0, Math.PI * 2);
    ctx.fill();

    if (isFocused || isDiscovered) {
      ctx.fillStyle = isDiscovered
        ? "rgba(140, 255, 205, 0.95)"
        : "rgba(185, 245, 255, 0.95)";
      ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText(
        isDiscovered ? `${target.label} [SAFE]` : target.label,
        target.x,
        target.y - 30
      );
    }
    ctx.restore();
  }

  // 3. Optical inspection sightline beam emitted from the prism
  const beamLen = 355;
  const beamSpread = state.inspectMode ? 0.23 : 0.16;
  const a1 = state.prismAngle - beamSpread;
  const a2 = state.prismAngle + beamSpread;

  const beamGrad = ctx.createRadialGradient(
    geo.prismX,
    geo.prismY,
    8,
    geo.prismX,
    geo.prismY,
    beamLen
  );
  if (state.inspectMode) {
    beamGrad.addColorStop(0, "rgba(140, 240, 255, 0.56)");
    beamGrad.addColorStop(0.55, "rgba(100, 215, 240, 0.22)");
    beamGrad.addColorStop(1, "rgba(100, 215, 240, 0)");
  } else {
    beamGrad.addColorStop(0, "rgba(255, 215, 140, 0.28)");
    beamGrad.addColorStop(0.6, "rgba(255, 175, 95, 0.10)");
    beamGrad.addColorStop(1, "rgba(255, 175, 95, 0)");
  }

  ctx.save();
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(geo.prismX, geo.prismY);
  ctx.arc(geo.prismX, geo.prismY, beamLen, a1, a2);
  ctx.closePath();
  ctx.fill();

  // Dashed alignment lock line when focused on a corridor node
  if (state.nodesLinked) {
    ctx.strokeStyle = state.inspectMode
      ? "rgba(130, 245, 255, 0.85)"
      : "rgba(255, 210, 120, 0.7)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(geo.prismX, geo.prismY);
    ctx.lineTo(RELAY_NODE.x, RELAY_NODE.y);
    ctx.stroke();

    // Secondary beam emitted from Node B (Relay Mirror) — color-coded by corridor safety
    const rLen = 220;
    const rSpread = state.inspectMode ? 0.2 : 0.14;
    const isDanger = state.corridorStatus === "ALERT" || state.corridorStatus === "OBSTRUCTED";
    const isSafe = state.corridorStatus === "CLEAR";
    const rGrad = ctx.createRadialGradient(
      RELAY_NODE.x,
      RELAY_NODE.y,
      6,
      RELAY_NODE.x,
      RELAY_NODE.y,
      rLen
    );
    if (isDanger) {
      const pulse = 0.78 + Math.sin(state.elapsed * 14) * 0.22;
      rGrad.addColorStop(0, `rgba(255, 96, 68, ${0.58 * pulse})`);
      rGrad.addColorStop(0.55, `rgba(255, 62, 42, ${0.24 * pulse})`);
      rGrad.addColorStop(1, "rgba(255, 62, 42, 0)");
    } else if (isSafe) {
      rGrad.addColorStop(0, "rgba(110, 255, 195, 0.58)");
      rGrad.addColorStop(0.55, "rgba(75, 225, 170, 0.24)");
      rGrad.addColorStop(1, "rgba(75, 225, 170, 0)");
    } else if (state.inspectMode) {
      rGrad.addColorStop(0, "rgba(130, 250, 220, 0.56)");
      rGrad.addColorStop(0.55, "rgba(95, 225, 200, 0.22)");
      rGrad.addColorStop(1, "rgba(95, 225, 200, 0)");
    } else {
      rGrad.addColorStop(0, "rgba(255, 220, 130, 0.34)");
      rGrad.addColorStop(0.6, "rgba(255, 175, 95, 0.12)");
      rGrad.addColorStop(1, "rgba(255, 175, 95, 0)");
    }
    ctx.fillStyle = rGrad;
    ctx.beginPath();
    ctx.moveTo(RELAY_NODE.x, RELAY_NODE.y);
    ctx.arc(RELAY_NODE.x, RELAY_NODE.y, rLen, state.relayAngle - rSpread, state.relayAngle + rSpread);
    ctx.closePath();
    ctx.fill();

    // Directional chevron indicator along Node B's active sightline
    ctx.save();
    ctx.translate(RELAY_NODE.x, RELAY_NODE.y);
    ctx.rotate(state.relayAngle);
    ctx.fillStyle = isDanger
      ? "rgba(255, 118, 92, 0.95)"
      : isSafe
        ? "rgba(125, 255, 205, 0.95)"
        : "rgba(255, 215, 130, 0.78)";
    ctx.beginPath();
    ctx.moveTo(46, 0);
    ctx.lineTo(36, -6);
    ctx.lineTo(36, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  if (state.inspectedId) {
    const focused = CORRIDOR_TARGETS.find((t) => t.id === state.inspectedId);
    if (focused) {
      const obs = state.activeObstruction;
      ctx.strokeStyle = obs
        ? "rgba(255, 108, 84, 0.88)"
        : "rgba(130, 255, 210, 0.78)";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(RELAY_NODE.x, RELAY_NODE.y);
      ctx.lineTo(obs ? obs.x : focused.x, obs ? obs.y : focused.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Draw corridor obstructions with hazard glow when blocking the active route
  for (const obs of CORRIDOR_OBSTACLES) {
    const isBlocking = state.activeObstruction && state.activeObstruction.id === obs.id;
    ctx.save();
    ctx.fillStyle = isBlocking ? "#4d231d" : "#25262b";
    ctx.beginPath();
    ctx.arc(obs.x, obs.y, obs.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isBlocking
      ? "rgba(255, 105, 82, 0.95)"
      : "rgba(140, 120, 105, 0.55)";
    ctx.lineWidth = isBlocking ? 3 : 1.5;
    ctx.stroke();

    // Subtle X marker inside obstruction
    ctx.strokeStyle = isBlocking
      ? "rgba(255, 165, 130, 0.92)"
      : "rgba(160, 145, 135, 0.45)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(obs.x - 6, obs.y - 6);
    ctx.lineTo(obs.x + 6, obs.y + 6);
    ctx.moveTo(obs.x + 6, obs.y - 6);
    ctx.lineTo(obs.x - 6, obs.y + 6);
    ctx.stroke();

    if (isBlocking) {
      ctx.fillStyle = "rgba(255, 130, 108, 0.95)";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText("OBSTRUCTED", obs.x, obs.y - obs.r - 8);
    }
    ctx.restore();
  }

  // Draw patrolling sentries, their patrol tracks, and detection cones
  for (const sentry of state.sentries) {
    ctx.save();
    // Patrol rail/path
    ctx.strokeStyle = "rgba(180, 165, 150, 0.16)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(sentry.startX, sentry.startY);
    ctx.lineTo(sentry.endX, sentry.endY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Detection zone cone
    const coneSpread = 0.48;
    const coneGrad = ctx.createRadialGradient(
      sentry.x,
      sentry.y,
      4,
      sentry.x,
      sentry.y,
      sentry.detectRadius
    );
    if (sentry.alerted) {
      coneGrad.addColorStop(0, "rgba(255, 78, 62, 0.55)");
      coneGrad.addColorStop(1, "rgba(255, 78, 62, 0)");
    } else {
      coneGrad.addColorStop(0, "rgba(255, 165, 68, 0.30)");
      coneGrad.addColorStop(1, "rgba(255, 165, 68, 0)");
    }
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(sentry.x, sentry.y);
    ctx.arc(
      sentry.x,
      sentry.y,
      sentry.detectRadius,
      sentry.facing - coneSpread,
      sentry.facing + coneSpread
    );
    ctx.closePath();
    ctx.fill();

    // Sentry metallic chassis
    ctx.fillStyle = sentry.alerted ? "#6e231c" : "#2e323b";
    ctx.beginPath();
    ctx.arc(sentry.x, sentry.y, sentry.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = sentry.alerted ? "#ff6854" : "#9c7c48";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Glowing eye/visor facing travel direction
    const ex = sentry.x + Math.cos(sentry.facing) * 6;
    const ey = sentry.y + Math.sin(sentry.facing) * 6;
    ctx.fillStyle = sentry.alerted ? "#ffae9c" : "#ffcb6b";
    ctx.beginPath();
    ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
    ctx.fill();

    if (sentry.alerted) {
      ctx.fillStyle = "rgba(255, 128, 108, 0.95)";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText("DETECTED!", sentry.x, sentry.y - sentry.r - 8);
    }
    ctx.restore();
  }

  // Draw active dying charcoal draft hazards (swirling ash & ember currents)
  for (const draft of state.drafts) {
    ctx.save();
    const flicker = 0.82 + Math.sin(state.elapsed * 12 + draft.phase) * 0.18;
    const g = ctx.createRadialGradient(draft.x, draft.y, 4, draft.x, draft.y, draft.r);
    if (draft.triggered) {
      g.addColorStop(0, `rgba(255, 118, 48, ${0.72 * flicker})`);
      g.addColorStop(0.55, `rgba(180, 48, 22, ${0.42 * flicker})`);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
    } else {
      g.addColorStop(0, `rgba(235, 92, 32, ${0.44 * flicker})`);
      g.addColorStop(0.55, `rgba(92, 34, 24, ${0.28 * flicker})`);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(draft.x, draft.y, draft.r, 0, Math.PI * 2);
    ctx.fill();

    // Drifting dying charcoal flecks inside current
    for (let i = 0; i < 4; i++) {
      const a = state.elapsed * (2.6 + i * 0.4) + draft.phase + i * 1.57;
      const fx = draft.x + Math.cos(a) * (draft.r * 0.48);
      const fy = draft.y + Math.sin(a) * (draft.r * 0.34);
      ctx.fillStyle = draft.triggered
        ? "rgba(255, 225, 140, 0.9)"
        : "rgba(255, 148, 68, 0.7)";
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (draft.triggered) {
      ctx.fillStyle = "rgba(255, 152, 92, 0.96)";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText("DRAFT HAZARD", draft.x, draft.y - draft.r - 6);
    }
    ctx.restore();
  }
  ctx.restore();

  // Secondary optical node (Node B: Workshop Relay Mirror)
  const relayHover = state.hoveredControl === "relay" || state.activeDrag === "relay";
  const relaySelected = state.selectedNode === "relay";
  ctx.save();
  ctx.translate(RELAY_NODE.x, RELAY_NODE.y);

  // Subtle selection ring
  if (relaySelected || relayHover || state.nodesLinked) {
    ctx.strokeStyle = state.nodesLinked
      ? "rgba(120, 245, 200, 0.55)"
      : "rgba(255, 204, 112, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 28, -1.75, 1.25);
    ctx.stroke();
  }

  ctx.rotate(state.relayAngle);
  ctx.fillStyle = relayHover || relaySelected ? "#4c525e" : "#2d3139";
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = state.nodesLinked
    ? "#7ef5c9"
    : relayHover || relaySelected
      ? "#f0cc80"
      : "#8c6e40";
  ctx.lineWidth = 2.8;
  ctx.stroke();

  // Relay mirror crystal
  ctx.fillStyle = state.nodesLinked ? "#92ffe0" : "#b89c6a";
  ctx.beginPath();
  ctx.moveTo(3, -10);
  ctx.lineTo(17, 0);
  ctx.lineTo(3, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Label Node B
  ctx.fillStyle = state.nodesLinked
    ? "rgba(130, 255, 210, 0.85)"
    : "rgba(230, 208, 168, 0.62)";
  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText("NODE B", RELAY_NODE.x, RELAY_NODE.y + 38);

  // 4. Mounting pedestal connecting periscope base solidly to the floor
  ctx.fillStyle = "#202228";
  ctx.fillRect(geo.baseX - 20, geo.baseY + 26, 40, FLOOR_Y - (geo.baseY + 26));
  ctx.fillStyle = "#32353e";
  ctx.fillRect(geo.baseX - 30, FLOOR_Y - 14, 60, 14);
  ctx.fillStyle = "#3a3d46";
  ctx.fillRect(geo.baseX - 26, geo.baseY - 8, 52, 36);

  // 5. Stalk elevation ruler (directional indicator on left of stalk)
  const rulerX = geo.baseX - 24;
  const minTopY = PERISCOPE_BASE_Y - 235;
  const maxTopY = PERISCOPE_BASE_Y - 90;
  ctx.save();
  ctx.strokeStyle = "rgba(210, 180, 125, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(rulerX, minTopY);
  ctx.lineTo(rulerX, maxTopY);
  ctx.stroke();
  for (let i = 0; i <= 4; i++) {
    const ty = maxTopY - (i / 4) * (maxTopY - minTopY);
    ctx.beginPath();
    ctx.moveTo(rulerX - 5, ty);
    ctx.lineTo(rulerX + 2, ty);
    ctx.stroke();
  }
  // Elevation pointer triangle
  ctx.fillStyle = state.inspectMode ? "#8ff0ff" : "#e3bf7b";
  ctx.beginPath();
  ctx.moveTo(rulerX + 5, geo.topY);
  ctx.lineTo(rulerX - 3, geo.topY - 4);
  ctx.lineTo(rulerX - 3, geo.topY + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 6. Brass telescoping stalk
  const stalkHover = state.hoveredControl === "stalk" || state.activeDrag === "stalk";
  const stalkGrad = ctx.createLinearGradient(geo.baseX - 10, 0, geo.baseX + 10, 0);
  stalkGrad.addColorStop(0, stalkHover ? "#9d7f4b" : "#5e4a2c");
  stalkGrad.addColorStop(0.45, stalkHover ? "#e3bf7b" : "#9c7c48");
  stalkGrad.addColorStop(1, "#3b2e1b");
  ctx.fillStyle = stalkGrad;
  ctx.fillRect(geo.baseX - 10, geo.topY, 20, geo.baseY - geo.topY);

  // Inner optical vertical channel glowing up the stalk
  ctx.fillStyle = state.inspectMode
    ? "rgba(130, 238, 255, 0.55)"
    : `rgba(255, 168, 72, ${0.22 + state.heat * 0.35})`;
  ctx.fillRect(geo.baseX - 2, geo.topY + 14, 4, geo.baseY - geo.topY - 14);

  // Stalk collar rings
  ctx.fillStyle = "#2c2f36";
  ctx.fillRect(geo.baseX - 14, geo.baseY - 14, 28, 8);
  ctx.fillRect(geo.baseX - 13, geo.topY + 26, 26, 7);

  // 7. Eyepiece arm seamlessly seated into base housing
  const eyeHover = state.hoveredControl === "eyepiece" || state.inspectMode;
  ctx.fillStyle = "#2b2e35";
  ctx.fillRect(geo.eyepieceX + 2, geo.eyepieceY - 10, 42, 20);
  ctx.fillStyle = eyeHover ? "#c9a462" : "#7d6238";
  ctx.fillRect(geo.eyepieceX, geo.eyepieceY - 7, 42, 14);
  ctx.fillStyle = eyeHover ? "#7ae6ff" : "#3a5f6b";
  ctx.beginPath();
  ctx.arc(geo.eyepieceX, geo.eyepieceY, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#b8904f";
  ctx.lineWidth = 3;
  ctx.stroke();

  // 8. Directional protractor arc around the rotating prism head
  ctx.save();
  ctx.translate(geo.prismX, geo.prismY);
  ctx.strokeStyle = "rgba(220, 190, 130, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 34, -1.15, 1.05);
  ctx.stroke();

  // Degree tick marks
  for (let a = -1.0; a <= 1.0; a += 0.5) {
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 30, Math.sin(a) * 30);
    ctx.lineTo(Math.cos(a) * 37, Math.sin(a) * 37);
    ctx.stroke();
  }

  // Directional guide chevron pointing toward the next unscanned corridor node
  if (nextTarget) {
    const dirAngle = Math.atan2(nextTarget.y - geo.prismY, nextTarget.x - geo.prismX);
    ctx.save();
    ctx.rotate(dirAngle);
    ctx.fillStyle = "rgba(255, 204, 112, 0.8)";
    ctx.beginPath();
    ctx.moveTo(46, 0);
    ctx.lineTo(39, -5);
    ctx.lineTo(39, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Rotating optical prism head
  const prismHover = state.hoveredControl === "prism" || state.activeDrag === "prism";
  ctx.rotate(state.prismAngle);

  // Housing
  ctx.fillStyle = prismHover ? "#4e535e" : "#2f333b";
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = prismHover ? "#e6c37c" : "#8c6e40";
  ctx.lineWidth = 3;
  ctx.stroke();

  // Glass prism lens
  ctx.fillStyle = state.inspectMode ? "#8ff0ff" : "#d9b87c";
  ctx.beginPath();
  ctx.moveTo(4, -13);
  ctx.lineTo(22, 0);
  ctx.lineTo(4, 13);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // 9. Optical junction nodes (Intake & Base Relay)
  const nodes = [
    { x: intakeX, y: intakeY, active: state.heat > 0.35 },
    { x: relayX, y: relayY, active: true },
  ];
  for (const n of nodes) {
    ctx.fillStyle = "#1b1d22";
    ctx.beginPath();
    ctx.arc(n.x, n.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b8904f";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = state.inspectMode
      ? "#8ff0ff"
      : n.active
        ? "#ffae52"
        : "#6a4c32";
    ctx.beginPath();
    ctx.arc(n.x, n.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawAtmosphereAndHud(ctx, state) {
  // Subtle cinematic vignette
  const vig = ctx.createRadialGradient(
    FORGE_CENTER_X,
    LOGICAL_HEIGHT * 0.56,
    240,
    LOGICAL_WIDTH * 0.5,
    LOGICAL_HEIGHT * 0.5,
    780
  );
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.62)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  // Eyepiece optical overlay when inspecting through the periscope
  if (state.inspectMode) {
    ctx.save();
    ctx.strokeStyle = "rgba(130, 235, 255, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2, 230, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle crosshair ticks
    ctx.beginPath();
    ctx.moveTo(LOGICAL_WIDTH / 2 - 26, LOGICAL_HEIGHT / 2);
    ctx.lineTo(LOGICAL_WIDTH / 2 + 26, LOGICAL_HEIGHT / 2);
    ctx.moveTo(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 - 26);
    ctx.lineTo(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 26);
    ctx.stroke();

    ctx.fillStyle = state.corridorStatus === "ALERT"
      ? "rgba(255, 120, 96, 0.96)"
      : state.corridorStatus === "OBSTRUCTED"
        ? "rgba(255, 172, 92, 0.96)"
        : state.corridorStatus === "CLEAR"
          ? "rgba(125, 255, 205, 0.96)"
          : "rgba(165, 240, 255, 0.9)";
    ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    const statusText = state.corridorStatus === "ALERT"
      ? "DANGER: SENTRY DETECTED IN CORRIDOR"
      : state.corridorStatus === "OBSTRUCTED"
        ? "BLOCKED: ROUTE OBSTRUCTED"
        : state.inspectedId
          ? `SAFE ROUTE: ${CORRIDOR_TARGETS.find((t) => t.id === state.inspectedId).label.toUpperCase()}`
          : "PERISCOPE ACTIVE — LINK NODE A & B TO SCAN CORRIDORS";
    ctx.fillText(statusText, LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 258);
    ctx.restore();
  }

  // Subtle single-screen HUD
  const foundCount = Object.keys(state.discovered).length;
  ctx.fillStyle = "rgba(242, 229, 213, 0.85)";
  ctx.font = "600 18px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("Ember Periscope  —  Level 1: Bellows Repository", 28, 34);

  const degA = Math.round((state.prismAngle * 180) / Math.PI);
  const degB = Math.round((state.relayAngle * 180) / Math.PI);
  const linkLabel = state.nodesLinked ? "LINKED" : "UNLINKED";
  ctx.fillStyle = "rgba(242, 229, 213, 0.56)";
  ctx.font = "13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `HEAT ${Math.round(state.heat * 100)}%  |  NODE A ${degA}°  |  NODE B ${degB}° [${linkLabel}]  |  ROUTE ${state.corridorStatus}  |  SCANNED ${foundCount}/${CORRIDOR_TARGETS.length}  |  FPS ${state.fps}`,
    28,
    56
  );

  // Critical hazard exposure bar
  const barX = 28;
  const barY = 66;
  const barW = 210;
  const barH = 8;
  ctx.fillStyle = "rgba(18, 20, 26, 0.78)";
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = state.hazardExposure > 0.65
    ? "#ff5a46"
    : state.hazardExposure > 0.25
      ? "#ffae48"
      : "#62e6a8";
  ctx.fillRect(barX, barY, barW * state.hazardExposure, barH);
  ctx.strokeStyle = "rgba(242, 229, 213, 0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  // Level 1 introductory objective hint
  ctx.fillStyle = state.nodesLinked
    ? "rgba(130, 255, 205, 0.78)"
    : "rgba(255, 210, 125, 0.78)";
  ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    state.nodesLinked
      ? "OBJECTIVE: Rotate Node B to reveal safe corridors (avoid sentries & drafts)"
      : "OBJECTIVE: Aim Node A (Prism) at Node B (Relay) to link the optical beam",
    28,
    92
  );

  // Subtle end-state banner (victory or hazard breach)
  if (state.gameStatus !== "playing") {
    ctx.save();
    ctx.fillStyle = "rgba(10, 11, 15, 0.68)";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.textAlign = "center";
    ctx.fillStyle = state.gameStatus === "victory" ? "#82ffc8" : "#ff7c68";
    ctx.font = "700 42px system-ui, sans-serif";
    ctx.fillText(
      state.gameStatus === "victory" ? "WORKSHOP SECURED" : "HAZARD BREACH",
      LOGICAL_WIDTH / 2,
      LOGICAL_HEIGHT / 2 - 12
    );
    ctx.fillStyle = "rgba(242, 229, 213, 0.85)";
    ctx.font = "500 18px system-ui, sans-serif";
    ctx.fillText(
      state.gameStatus === "victory"
        ? "All safe corridors revealed — Press R to play again"
        : "Exposed to sentry or charcoal draft — Press R to retry",
      LOGICAL_WIDTH / 2,
      LOGICAL_HEIGHT / 2 + 28
    );
    ctx.restore();
  }

  // Hover label near cursor
  if (state.hoveredControl) {
    const labels = {
      bellows: "Bellows (Hold to pump)",
      prism: "Node A: Prism (Drag / Wheel to rotate)",
      relay: "Node B: Relay Mirror (Drag / Wheel to rotate)",
      stalk: "Stalk (Drag vertically)",
      eyepiece: state.inspectMode ? "Exit Periscope [E]" : "Inspect Periscope [E]",
    };
    ctx.fillStyle = "rgba(18, 20, 26, 0.82)";
    const text = labels[state.hoveredControl];
    ctx.font = "12px system-ui, sans-serif";
    const tw = ctx.measureText(text).width + 16;
    const lx = Math.min(LOGICAL_WIDTH - tw - 12, state.pointer.x + 14);
    const ly = Math.max(24, state.pointer.y - 12);
    ctx.fillRect(lx, ly - 16, tw, 24);
    ctx.fillStyle = "#f2e5d5";
    ctx.textAlign = "left";
    ctx.fillText(text, lx + 8, ly);
  }

  // Bottom control hint
  ctx.textAlign = "center";
  ctx.fillStyle = state.isPumping
    ? "rgba(255, 196, 112, 0.92)"
    : "rgba(242, 229, 213, 0.48)";
  ctx.font = "500 13px system-ui, sans-serif";
  ctx.fillText(
    "SPACE: Bellows  •  TAB: Switch Node A/B  •  A/D or Drag: Rotate  •  W/S: Stalk  •  E: Inspect  •  R: Reset",
    LOGICAL_WIDTH / 2,
    LOGICAL_HEIGHT - 22
  );

  // Top-right Gravity Shift Compass (rotates 90° clockwise every 5th action)
  const cx = LOGICAL_WIDTH - 68;
  const cy = 54;
  const untilShift = 5 - state.actionCount;
  const dirs = ["DOWN", "LEFT", "UP", "RIGHT"];

  ctx.save();
  ctx.fillStyle = state.gravityFlash > 0.1
    ? `rgba(255, 175, 78, ${0.28 + state.gravityFlash * 0.4})`
    : "rgba(18, 20, 26, 0.72)";
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = state.gravityFlash > 0.1 ? "#ffd078" : "rgba(210, 180, 125, 0.52)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Rotating gravity vector arrow (0 = down, 90° CW = left, 180° = up, 270° = right)
  ctx.translate(cx, cy);
  ctx.rotate(state.gravityAngle);
  ctx.fillStyle = "#ffcb6b";
  ctx.beginPath();
  ctx.moveTo(0, 17);
  ctx.lineTo(-7, 4);
  ctx.lineTo(-2.5, 4);
  ctx.lineTo(-2.5, -14);
  ctx.lineTo(2.5, -14);
  ctx.lineTo(2.5, 4);
  ctx.lineTo(7, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(242, 229, 213, 0.85)";
  ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`GRAV ${dirs[state.gravityIndex]}`, cx - 38, cy - 3);
  ctx.fillStyle = untilShift === 1 ? "#ffd078" : "rgba(242, 229, 213, 0.55)";
  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`ACTIONS ${state.actionCount}/5`, cx - 38, cy + 14);
  ctx.restore();
}

/**
 * Main render pass in logical coordinates.
 */
function render(ctx, state) {
  drawBackgroundWall(ctx, state);
  drawWarmAmbientGlow(ctx, state);
  drawCeilingAndMachinery(ctx, state);
  drawSmoke(ctx, state);
  drawForgeHoodAndHearth(ctx, state);
  drawCharcoalBed(ctx, state);
  drawBellows(ctx, state);
  drawPeriscopeAndCorridors(ctx, state);
  drawAnvilAndQuenchBarrel(ctx, state);
  drawEmbers(ctx, state);
  drawAtmosphereAndHud(ctx, state);
}

function getLogicalPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * LOGICAL_WIDTH,
    y: ((event.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT,
  };
}

function hitTestControl(pt, state) {
  const geo = getPeriscopeGeometry(state);

  // Eyepiece circle
  if (Math.hypot(pt.x - geo.eyepieceX, pt.y - geo.eyepieceY) <= 24) {
    return "eyepiece";
  }
  // Prism head circle (Node A)
  if (Math.hypot(pt.x - geo.prismX, pt.y - geo.prismY) <= 32) {
    return "prism";
  }
  // Relay mirror node (Node B)
  if (Math.hypot(pt.x - RELAY_NODE.x, pt.y - RELAY_NODE.y) <= 28) {
    return "relay";
  }
  // Stalk vertical column
  if (
    Math.abs(pt.x - geo.baseX) <= 22 &&
    pt.y >= geo.topY &&
    pt.y <= geo.baseY + 12
  ) {
    return "stalk";
  }
  // Bellows area
  if (pt.x >= 175 && pt.x <= BELLOWS_PIVOT_X + 20 && pt.y >= 340 && pt.y <= 520) {
    return "bellows";
  }
  return null;
}

/**
 * Binds keyboard and pointer controls to rotate prism, move stalk,
 * inspect corridors, and pump the bellows.
 */
function bindInput(canvas, state) {
  window.addEventListener("keydown", (e) => {
    state.keys[e.code] = true;

    if (
      e.code === "Space" ||
      e.code === "Tab" ||
      e.code === "ArrowUp" ||
      e.code === "ArrowDown" ||
      e.code === "ArrowLeft" ||
      e.code === "ArrowRight"
    ) {
      e.preventDefault();
    }

    if (e.code === "Space" && !e.repeat) {
      state.isPumping = true;
      registerAction(state);
    } else if (e.code === "Tab" && !e.repeat) {
      state.selectedNode = state.selectedNode === "primary" ? "relay" : "primary";
      registerAction(state);
    } else if (e.code === "KeyE" && !e.repeat) {
      state.inspectMode = !state.inspectMode;
      registerAction(state);
    } else if (e.code === "KeyR" && !e.repeat) {
      state.targetPrismAngle = -0.22;
      state.targetRelayAngle = -0.21;
      state.targetStalkHeight = 0.55;
      state.inspectMode = false;
      state.hazardExposure = 0;
      state.gameStatus = "playing";
      state.discovered = {};
      state.corridorReveal = {};
      state.actionCount = 0;
      state.gravityIndex = 0;
      state.targetGravityAngle = 0;
      state.gravityAngle = 0;
    } else if (
      !e.repeat &&
      (e.code === "KeyA" ||
        e.code === "KeyD" ||
        e.code === "KeyW" ||
        e.code === "KeyS" ||
        e.code === "ArrowLeft" ||
        e.code === "ArrowRight" ||
        e.code === "ArrowUp" ||
        e.code === "ArrowDown")
    ) {
      registerAction(state);
    }
  });

  window.addEventListener("keyup", (e) => {
    state.keys[e.code] = false;
    if (e.code === "Space") {
      state.isPumping = false;
    }
  });

  window.addEventListener("blur", () => {
    state.isPumping = false;
    state.activeDrag = null;
    state.keys = {};
  });

  canvas.addEventListener("pointermove", (e) => {
    const pt = getLogicalPoint(canvas, e);
    state.pointer = pt;

    if (state.activeDrag === "prism") {
      const geo = getPeriscopeGeometry(state);
      const angle = Math.atan2(pt.y - geo.prismY, pt.x - geo.prismX);
      state.targetPrismAngle = Math.max(-1.15, Math.min(1.05, angle));
      return;
    }
    if (state.activeDrag === "relay") {
      const angle = Math.atan2(pt.y - RELAY_NODE.y, pt.x - RELAY_NODE.x);
      state.targetRelayAngle = Math.max(-1.75, Math.min(1.25, angle));
      return;
    }
    if (state.activeDrag === "stalk") {
      const minTop = PERISCOPE_BASE_Y - 235;
      const maxTop = PERISCOPE_BASE_Y - 90;
      const ratio = (maxTop - pt.y) / (maxTop - minTop);
      state.targetStalkHeight = Math.max(0, Math.min(1, ratio));
      return;
    }

    state.hoveredControl = hitTestControl(pt, state);
    canvas.style.cursor = state.hoveredControl ? "pointer" : "default";
  });

  canvas.addEventListener("pointerdown", (e) => {
    const pt = getLogicalPoint(canvas, e);
    state.pointer = pt;
    const hit = hitTestControl(pt, state);

    if (hit === "eyepiece") {
      state.inspectMode = !state.inspectMode;
      registerAction(state);
    } else if (hit === "prism") {
      state.selectedNode = "primary";
      state.activeDrag = "prism";
      registerAction(state);
    } else if (hit === "relay") {
      state.selectedNode = "relay";
      state.activeDrag = "relay";
      registerAction(state);
    } else if (hit === "stalk") {
      state.activeDrag = "stalk";
      registerAction(state);
    } else {
      state.activeDrag = "bellows";
      state.isPumping = true;
      registerAction(state);
    }
  });

  window.addEventListener("pointerup", () => {
    state.isPumping = false;
    state.activeDrag = null;
  });

  window.addEventListener("pointercancel", () => {
    state.isPumping = false;
    state.activeDrag = null;
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      if (
        state.hoveredControl === "prism" ||
        state.hoveredControl === "relay" ||
        state.inspectMode
      ) {
        e.preventDefault();
        const delta = Math.sign(e.deltaY) * 0.1;
        if (state.hoveredControl === "relay" || (state.selectedNode === "relay" && state.hoveredControl !== "prism")) {
          state.targetRelayAngle = Math.max(-1.75, Math.min(1.25, state.targetRelayAngle + delta));
        } else {
          state.targetPrismAngle = Math.max(-1.15, Math.min(1.05, state.targetPrismAngle + delta));
        }
      }
    },
    { passive: false }
  );
}

/**
 * Bootstraps the canvas, resize listener, input, and requestAnimationFrame loop.
 */
function init() {
  const canvas = document.getElementById("game-canvas");
  if (!canvas) {
    throw new Error("Canvas element #game-canvas not found.");
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to acquire 2D rendering context.");
  }

  const state = createInitialState();

  const handleResize = () => resizeCanvas(canvas, ctx, state);
  window.addEventListener("resize", handleResize);
  handleResize();
  bindInput(canvas, state);

  let lastTime = performance.now();
  state.running = true;

  function loop(now) {
    if (!state.running) return;

    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DELTA_TIME);

    update(state, dt);
    render(ctx, state);

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
}

document.addEventListener("DOMContentLoaded", init);
