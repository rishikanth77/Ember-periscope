// Logical (virtual) game resolution in pixels.
const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const MAX_DELTA_TIME = 0.05; // Clamp to prevent huge simulation jumps on tab switch.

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
    // Simple placeholder entity to verify the update & render pipeline.
    ember: {
      x: LOGICAL_WIDTH / 2,
      y: LOGICAL_HEIGHT / 2,
      radius: 18,
      baseY: LOGICAL_HEIGHT / 2,
    },
  };
}

/**
 * Resizes the canvas to fit the viewport while preserving the logical aspect ratio
 * and accounting for devicePixelRatio for crisp rendering.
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

  // Map logical coordinates directly onto the scaled backing store.
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);

  state.renderScale = scale;
  state.dpr = dpr;
}

/**
 * Advances game simulation by dt seconds.
 */
function update(state, dt) {
  state.elapsed += dt;

  // Track smoothed FPS once every 0.5 seconds.
  state.frameCount += 1;
  state.fpsTimer += dt;
  if (state.fpsTimer >= 0.5) {
    state.fps = Math.round(state.frameCount / state.fpsTimer);
    state.frameCount = 0;
    state.fpsTimer = 0;
  }

  // Placeholder animation for the ember indicator.
  state.ember.y = state.ember.baseY + Math.sin(state.elapsed * 2.5) * 14;
}

/**
 * Renders the current game state in logical coordinates.
 */
function render(ctx, state) {
  // 1. Clear frame with background color.
  ctx.fillStyle = "#111722";
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  // 2. Subtle reference grid.
  ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= LOGICAL_WIDTH; x += 64) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, LOGICAL_HEIGHT);
  }
  for (let y = 0; y <= LOGICAL_HEIGHT; y += 64) {
    ctx.moveTo(0, y);
    ctx.lineTo(LOGICAL_WIDTH, y);
  }
  ctx.stroke();

  // 3. Draw placeholder ember glow.
  const { x, y, radius } = state.ember;
  const glow = ctx.createRadialGradient(x, y, 2, x, y, radius * 3.5);
  glow.addColorStop(0, "rgba(255, 160, 64, 0.95)");
  glow.addColorStop(0.4, "rgba(255, 92, 32, 0.35)");
  glow.addColorStop(1, "rgba(255, 92, 32, 0)");

  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffd180";
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.45, 0, Math.PI * 2);
  ctx.fill();

  // 4. Title & minimal debug HUD.
  ctx.fillStyle = "rgba(230, 233, 239, 0.85)";
  ctx.font = "600 22px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Ember Periscope", LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 + 88);

  ctx.fillStyle = "rgba(230, 233, 239, 0.45)";
  ctx.font = "14px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.fillText(
    `FPS: ${state.fps}  |  ${LOGICAL_WIDTH}x${LOGICAL_HEIGHT}  |  DPR: ${state.dpr}`,
    20,
    30
  );
}

/**
 * Bootstraps the canvas, resize listener, and requestAnimationFrame loop.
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
