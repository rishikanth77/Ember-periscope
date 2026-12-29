// Logical (virtual) game resolution in pixels — single-screen workshop layout.
const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const MAX_DELTA_TIME = 0.05;

// Key layout anchors (logical coordinates).
const FLOOR_Y = 590;
const FORGE_CENTER_X = 680;
const HEARTH_TOP_Y = 472;
const BELLOWS_PIVOT_X = 438;
const BELLOWS_PIVOT_Y = 466;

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
  const speedY = burst ? 110 + Math.random() * 190 : 40 + Math.random() * 95;
  state.embers.push({
    x: FORGE_CENTER_X + (Math.random() * 2 - 1) * spread,
    y: HEARTH_TOP_Y - Math.random() * 18,
    vx: (burst ? 45 : 0) + (Math.random() * 2 - 1) * (burst ? 110 : 45),
    vy: -speedY,
    size: 1.5 + Math.random() * (burst ? 3.5 : 2.6),
    life: 0,
    maxLife: 0.9 + Math.random() * 1.4,
    wobble: Math.random() * Math.PI * 2,
  });
}

function spawnSmoke(state) {
  state.smoke.push({
    x: FORGE_CENTER_X + (Math.random() * 2 - 1) * 110,
    y: HEARTH_TOP_Y - 26,
    vx: (Math.random() * 2 - 1) * 16,
    vy: -(38 + Math.random() * 44),
    size: 20 + Math.random() * 26,
    life: 0,
    maxLife: 2.2 + Math.random() * 1.6,
  });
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

  // Update air puffs
  for (let i = state.puffs.length - 1; i >= 0; i--) {
    const p = state.puffs[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      state.puffs.splice(i, 1);
      continue;
    }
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

  // Subtle single-screen HUD
  ctx.fillStyle = "rgba(242, 229, 213, 0.85)";
  ctx.font = "600 18px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("Ember Periscope", 28, 34);

  ctx.fillStyle = "rgba(242, 229, 213, 0.52)";
  ctx.font = "13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `HEAT ${Math.round(state.heat * 100)}%   |   FPS ${state.fps}`,
    28,
    56
  );

  // Bottom control hint
  ctx.textAlign = "center";
  ctx.fillStyle = state.isPumping
    ? "rgba(255, 196, 112, 0.92)"
    : "rgba(242, 229, 213, 0.48)";
  ctx.font = "500 14px system-ui, sans-serif";
  ctx.fillText(
    "Hold or tap SPACE / Click to pump the bellows",
    LOGICAL_WIDTH / 2,
    LOGICAL_HEIGHT - 24
  );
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
  drawAnvilAndQuenchBarrel(ctx, state);
  drawEmbers(ctx, state);
  drawAtmosphereAndHud(ctx, state);
}

/**
 * Binds keyboard and pointer controls to pump the bellows.
 */
function bindInput(canvas, state) {
  const startPump = (e) => {
    if (e.code === "Space" || e.code === "ArrowDown") {
      e.preventDefault();
      state.isPumping = true;
    }
  };
  const stopPump = (e) => {
    if (e.code === "Space" || e.code === "ArrowDown") {
      state.isPumping = false;
    }
  };

  window.addEventListener("keydown", startPump);
  window.addEventListener("keyup", stopPump);
  window.addEventListener("blur", () => {
    state.isPumping = false;
  });

  canvas.addEventListener("pointerdown", () => {
    state.isPumping = true;
  });
  window.addEventListener("pointerup", () => {
    state.isPumping = false;
  });
  window.addEventListener("pointercancel", () => {
    state.isPumping = false;
  });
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
