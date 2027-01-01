/* ==========================================================================
   Sombra Lunar — Acción Plataformera 2D (Super Mario × Metal Slug)
   Estética pixel art estilo Stardew Valley en 3 planetas únicos.
   Motor puro en JavaScript con Canvas, requestAnimationFrame, deltaTime
   y sonidos retro sintetizados mediante Web Audio API.
   ========================================================================== */

(() => {
  "use strict";

  /* ------------------------------------------------------------------------
     1. CONFIGURACIÓN GENERAL Y FÍSICA
     ------------------------------------------------------------------------ */
  const VIRTUAL_W = 480;
  const VIRTUAL_H = 270;
  const TILE = 16;
  const MAX_DT = 0.05;
  const MAX_LIVES = 3;
  const MAX_BOMBS = 9;

  // Equipo global del personaje (editable desde tienda HTML externa o consola)
  window.PLAYER_GEAR = Object.assign({
    doubleJump: false,   // Permite un salto adicional en el aire
    slowFall: false,     // Caída lenta / planeo suave al descender
    extraLife: false,    // +1 corazón máximo (y +1 vida al equipar)
    fastShot: false,     // Disparo más rápido (+cadencia y velocidad de bala)
    outfitColor: null,   // Color CSS del atuendo/pelaje (ej. "#4fd1c5" o "#ff6b9d")
  }, window.PLAYER_GEAR || {});

  const PHYSICS = {
    maxSpeed: 108,
    accelGround: 960,
    decelGround: 1080,
    accelIce: 360,         // Hielo resbaladizo en el Planeta 3
    decelIce: 130,
    accelAir: 680,
    decelAir: 220,
    gravityUp: 640,
    gravityFall: 960,
    maxFall: 305,
    jumpVel: -268,
    jumpCutMultiplier: 0.48,
    bounceVel: -360,
    stompVel: -215,
    coyoteTime: 0.115,
    jumpBuffer: 0.115,
    invulnTime: 1.3,
  };

  // Definición de armas mágicas
  const WEAPONS = {
    P: { code: "P", name: "Pistola de Estrellas", cooldown: 0.24, speed: 245, color: "#ffd978", core: "#fffdf0" },
    H: { code: "H", name: "Rayo Morado", cooldown: 0.095, speed: 295, color: "#c084fc", core: "#faf5ff", defaultAmmo: 45 },
    S: { code: "S", name: "Cañón de Confeti", cooldown: 0.30, speed: 235, color: "#ff7de0", core: "#fff0fb", defaultAmmo: 20 },
  };

  /* ------------------------------------------------------------------------
     2. MOTOR DE AUDIO RETRO (WEB AUDIO API)
     ------------------------------------------------------------------------ */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.noiseBuffer = null;
    }

    unlock() {
      if (this.ctx) {
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.createNoiseBuffer();
      }
    }

    createNoiseBuffer() {
      const length = this.ctx.sampleRate * 0.6;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    playTone({ type = "square", freqStart = 440, freqEnd = 440, duration = 0.12, gain = 0.08, delay = 0 }) {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, t0);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(36, freqEnd), t0 + duration);
      }
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.linearRampToValueAtTime(gain, t0 + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(amp);
      amp.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    }

    playNoise({ duration = 0.22, gain = 0.12, filterFreq = 900, freqEnd = 180, delay = 0 }) {
      if (this.muted || !this.ctx || this.ctx.state !== "running" || !this.noiseBuffer) return;
      const t0 = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(filterFreq, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, freqEnd), t0 + duration);
      const amp = this.ctx.createGain();
      amp.gain.setValueAtTime(gain, t0);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(amp);
      amp.connect(this.ctx.destination);
      src.start(t0);
      src.stop(t0 + duration + 0.02);
    }

    jump() {
      this.playTone({ type: "triangle", freqStart: 220, freqEnd: 510, duration: 0.13, gain: 0.1 });
      this.playTone({ type: "square", freqStart: 300, freqEnd: 620, duration: 0.08, gain: 0.03 });
    }

    bounce() {
      this.playTone({ type: "triangle", freqStart: 170, freqEnd: 690, duration: 0.22, gain: 0.12 });
    }

    shoot(code) {
      if (code === "H") {
        this.playTone({ type: "sawtooth", freqStart: 560, freqEnd: 170, duration: 0.075, gain: 0.06 });
        this.playNoise({ duration: 0.045, gain: 0.045, filterFreq: 1600, freqEnd: 400 });
      } else if (code === "S") {
        this.playTone({ type: "square", freqStart: 360, freqEnd: 110, duration: 0.14, gain: 0.07 });
        this.playNoise({ duration: 0.11, gain: 0.08, filterFreq: 1400, freqEnd: 260 });
      } else {
        this.playTone({ type: "square", freqStart: 760, freqEnd: 240, duration: 0.09, gain: 0.05 });
        this.playTone({ type: "triangle", freqStart: 980, freqEnd: 380, duration: 0.07, gain: 0.045 });
      }
    }

    enemyShoot() {
      this.playTone({ type: "sawtooth", freqStart: 280, freqEnd: 120, duration: 0.14, gain: 0.04 });
    }

    grenadeThrow() {
      this.playTone({ type: "triangle", freqStart: 260, freqEnd: 140, duration: 0.12, gain: 0.09 });
    }

    explosion(big = false) {
      this.playNoise({
        duration: big ? 0.42 : 0.2,
        gain: big ? 0.18 : 0.1,
        filterFreq: big ? 1100 : 1200,
        freqEnd: 95,
      });
      this.playTone({
        type: "triangle",
        freqStart: big ? 140 : 190,
        freqEnd: 42,
        duration: big ? 0.34 : 0.16,
        gain: big ? 0.14 : 0.09,
      });
    }

    coin() {
      this.playTone({ type: "square", freqStart: 698.46, freqEnd: 698.46, duration: 0.065, gain: 0.05 });
      this.playTone({ type: "triangle", freqStart: 1046.5, freqEnd: 1318.5, duration: 0.15, gain: 0.085, delay: 0.055 });
    }

    weaponPickup() {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((n, i) => {
        this.playTone({ type: "square", freqStart: n, freqEnd: n * 1.04, duration: 0.1, gain: 0.055, delay: i * 0.045 });
      });
    }

    jetpack() {
      this.playNoise({ duration: 0.09, gain: 0.065, filterFreq: 680, freqEnd: 240 });
      this.playTone({ type: "triangle", freqStart: 120, freqEnd: 175, duration: 0.08, gain: 0.035 });
    }

    powerup() {
      const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.playTone({ type: "square", freqStart: n, freqEnd: n * 1.02, duration: 0.09, gain: 0.055, delay: i * 0.05 });
      });
    }

    shrink() {
      const notes = [523.25, 392.0, 293.66, 196.0];
      notes.forEach((n, i) => {
        this.playTone({ type: "triangle", freqStart: n, freqEnd: n * 0.9, duration: 0.08, gain: 0.08, delay: i * 0.045 });
      });
    }

    medkit() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.playTone({ type: "triangle", freqStart: n, freqEnd: n, duration: 0.15, gain: 0.085, delay: i * 0.06 });
      });
    }

    rescue() {
      const notes = [523.25, 659.25, 783.99, 659.25, 1046.5];
      const delays = [0, 0.07, 0.14, 0.21, 0.28];
      notes.forEach((n, i) => {
        this.playTone({ type: "triangle", freqStart: n, freqEnd: n, duration: 0.14, gain: 0.09, delay: delays[i] });
        this.playTone({ type: "square", freqStart: n / 2, freqEnd: n / 2, duration: 0.12, gain: 0.025, delay: delays[i] });
      });
    }

    checkpoint() {
      this.playTone({ type: "triangle", freqStart: 440, freqEnd: 554.37, duration: 0.13, gain: 0.075 });
      this.playTone({ type: "triangle", freqStart: 659.25, freqEnd: 880, duration: 0.2, gain: 0.075, delay: 0.08 });
    }

    stomp() {
      this.playTone({ type: "square", freqStart: 280, freqEnd: 95, duration: 0.1, gain: 0.085 });
      this.playTone({ type: "triangle", freqStart: 420, freqEnd: 620, duration: 0.09, gain: 0.065, delay: 0.035 });
    }

    hurt() {
      this.playTone({ type: "sawtooth", freqStart: 230, freqEnd: 86, duration: 0.24, gain: 0.09 });
      this.playTone({ type: "square", freqStart: 180, freqEnd: 74, duration: 0.18, gain: 0.05, delay: 0.06 });
    }

    liftoff() {
      this.playNoise({ duration: 0.58, gain: 0.16, filterFreq: 420, freqEnd: 1400 });
      this.playTone({ type: "sawtooth", freqStart: 95, freqEnd: 340, duration: 0.55, gain: 0.06 });
    }

    victory() {
      const melody = [
        [523.25, 0.0, 0.13],
        [659.25, 0.11, 0.13],
        [783.99, 0.22, 0.13],
        [1046.5, 0.34, 0.26],
        [987.77, 0.54, 0.12],
        [1046.5, 0.66, 0.4],
      ];
      melody.forEach(([f, d, dur]) => {
        this.playTone({ type: "triangle", freqStart: f, freqEnd: f, duration: dur, gain: 0.09, delay: d });
        this.playTone({ type: "square", freqStart: f / 2, freqEnd: f / 2, duration: dur, gain: 0.028, delay: d });
      });
    }

    gameover() {
      const melody = [
        [392.0, 0.0, 0.2],
        [349.23, 0.19, 0.2],
        [311.13, 0.38, 0.22],
        [261.63, 0.58, 0.45],
      ];
      melody.forEach(([f, d, dur]) => {
        this.playTone({ type: "triangle", freqStart: f, freqEnd: f * 0.96, duration: dur, gain: 0.09, delay: d });
      });
    }
  }

  /* ------------------------------------------------------------------------
     3. PALETAS Y TEMAS VISUALES DE LOS 3 PLANETAS
     ------------------------------------------------------------------------ */
  const THEMES = {
    luna: {
      key: "luna",
      sky: ["#0e091e", "#1c1238", "#2e1d54", "#3d2766"],
      farHills: "#221740",
      midHills: "#18102e",
      fog: "rgba(66, 48, 108, 0.28)",
      stoneBase: "#241b36",
      stoneBrickA: "#31264a",
      stoneBrickB: "#2c2243",
      stoneHi: "#3f325e",
      stoneShade: "#191227",
      topDark: "#264042",
      topMid: "#3e6964",
      topHi: "#6ca393",
      topSpark: "#91c9b8",
      platWoodA: "#4d3028",
      platWoodB: "#6e4638",
      platWoodHi: "#8a5a47",
      platRivet: "#d9a955",
      ledgeA: "#392c54",
      ledgeHi: "#534375",
      ambientColor: "#ffd978",
      ambientAlt: "#a8ccff",
      slippery: false,
      slimePal: { o: "#120a1f", d: "#3a2259", m: "#663a99", l: "#a070de", e: "#ffd978", k: "#fff5cc" },
      botPal: { o: "#110b1f", d: "#2c2342", m: "#4e3e73", l: "#8a7ab5", v: "#f26d91", k: "#ffd6e3", g: "#ffd978" },
      dronePal: { o: "#120b22", d: "#2d2148", m: "#523d7d", l: "#8f7ac4", e: "#b8d7ff", w: "#f2f8ff" },
      spikeTip: "#f7a8bc",
      spikeBody: "#662f5c",
    },
    marte: {
      key: "marte",
      sky: ["#240b18", "#571b24", "#9e3b28", "#d97a3c"],
      farHills: "#5c2023",
      midHills: "#3d161b",
      fog: "rgba(186, 88, 48, 0.25)",
      stoneBase: "#3d1e1c",
      stoneBrickA: "#542a22",
      stoneBrickB: "#4b241f",
      stoneHi: "#6e392d",
      stoneShade: "#261212",
      topDark: "#7d3623",
      topMid: "#b35432",
      topHi: "#e08448",
      topSpark: "#f5b878",
      platWoodA: "#473532",
      platWoodB: "#694a42",
      platWoodHi: "#94654f",
      platRivet: "#f0b454",
      ledgeA: "#63362b",
      ledgeHi: "#8f513c",
      ambientColor: "#ffd28a",
      ambientAlt: "#ff8c52",
      slippery: false,
      slimePal: { o: "#1f0b0e", d: "#611c24", m: "#a63036", l: "#e86452", e: "#ffe99e", k: "#ffffff" },
      botPal: { o: "#1f0f0c", d: "#472c26", m: "#734639", l: "#b07256", v: "#5ef2d2", k: "#d9fff6", g: "#ffae42" },
      dronePal: { o: "#1f0d12", d: "#4a2224", m: "#7d3b32", l: "#c76f4e", e: "#ffe184", w: "#fff8db" },
      spikeTip: "#ffd17a",
      spikeBody: "#752c26",
    },
    hielo: {
      key: "hielo",
      sky: ["#050e21", "#0c203f", "#14355e", "#1d4f7a"],
      farHills: "#122a4a",
      midHills: "#0d1f3a",
      fog: "rgba(72, 204, 232, 0.16)",
      stoneBase: "#16263d",
      stoneBrickA: "#1f3454",
      stoneBrickB: "#1a2e4a",
      stoneHi: "#2e4b75",
      stoneShade: "#0d1829",
      topDark: "#2d6d8c",
      topMid: "#57b8d9",
      topHi: "#a3edff",
      topSpark: "#e8fbff",
      platWoodA: "#24354f",
      platWoodB: "#364f75",
      platWoodHi: "#5cd9f5",
      platRivet: "#7df7ff",
      ledgeA: "#284163",
      ledgeHi: "#61d4f0",
      ambientColor: "#e6faff",
      ambientAlt: "#7af7e2",
      slippery: true,
      slimePal: { o: "#081424", d: "#1a4a6e", m: "#2884b5", l: "#68d8fa", e: "#ff7de0", k: "#ffe3f8" },
      botPal: { o: "#081121", d: "#1e304d", m: "#365682", l: "#72a6de", v: "#ff66c4", k: "#ffe3f5", g: "#6bf7e6" },
      dronePal: { o: "#091224", d: "#203354", m: "#3b6599", l: "#78c8f5", e: "#7affd8", w: "#f0fffa" },
      spikeTip: "#f0fdff",
      spikeBody: "#398cb8",
    },
    jupiter: {
      key: "jupiter",
      sky: ["#1f0f08", "#4d2312", "#8c421e", "#d4833b"],
      farHills: "#542714",
      midHills: "#38180c",
      fog: "rgba(212, 131, 59, 0.24)",
      stoneBase: "#3b1d12",
      stoneBrickA: "#542a1a",
      stoneBrickB: "#472316",
      stoneHi: "#7d4129",
      stoneShade: "#24110a",
      topDark: "#7a3b18",
      topMid: "#bd6728",
      topHi: "#f0a856",
      topSpark: "#ffe4b5",
      platWoodA: "#4d2e1e",
      platWoodB: "#78492e",
      platWoodHi: "#b87a4a",
      platRivet: "#ffd978",
      ledgeA: "#6b381e",
      ledgeHi: "#a35e36",
      ambientColor: "#ffd28a",
      ambientAlt: "#ff8c42",
      slippery: false,
      slimePal: { o: "#1f0b05", d: "#6e2e0f", m: "#b8551f", l: "#f59e42", e: "#fff3a1", k: "#ffffff" },
      botPal: { o: "#1f0d05", d: "#4a2410", m: "#80401e", l: "#c76f36", v: "#7ff0ff", k: "#e6fdff", g: "#ffd978" },
      dronePal: { o: "#1f0e06", d: "#4d2712", m: "#8a4822", l: "#d98243", e: "#ffe99e", w: "#fffdf0" },
      spikeTip: "#ffe4b5",
      spikeBody: "#8c3d1e",
    },
    pluton: {
      key: "pluton",
      sky: ["#05040d", "#0e0a24", "#1b1440", "#2c1f5c"],
      farHills: "#161033",
      midHills: "#0e0a24",
      fog: "rgba(167, 139, 250, 0.18)",
      stoneBase: "#141029",
      stoneBrickA: "#1e183d",
      stoneBrickB: "#191433",
      stoneHi: "#322861",
      stoneShade: "#0b0817",
      topDark: "#2d1f59",
      topMid: "#5b419e",
      topHi: "#a78bfa",
      topSpark: "#f3e8ff",
      platWoodA: "#1e163b",
      platWoodB: "#342763",
      platWoodHi: "#7c5fd6",
      platRivet: "#7ff0ff",
      ledgeA: "#281e4f",
      ledgeHi: "#8b6ee0",
      ambientColor: "#c084fc",
      ambientAlt: "#7ff0ff",
      slippery: true,
      slimePal: { o: "#080514", d: "#2e1a5e", m: "#5d36b5", l: "#a78bfa", e: "#7ff0ff", k: "#ffffff" },
      botPal: { o: "#090617", d: "#221847", m: "#412e80", l: "#8a70de", v: "#ff7de0", k: "#ffe3f8", g: "#7ff0ff" },
      dronePal: { o: "#080514", d: "#261a4f", m: "#4b3694", l: "#997ef0", e: "#6ee7b7", w: "#f0fffb" },
      spikeTip: "#f3e8ff",
      spikeBody: "#5b419e",
    },
  };

  /* ------------------------------------------------------------------------
     4. GENERADOR DE SPRITES PIXEL ART (CANVAS OFFSCREEN)
     ------------------------------------------------------------------------ */
  function bakePixelMatrix(matrix, palette) {
    const h = matrix.length;
    const w = matrix[0].length;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    for (let y = 0; y < h; y++) {
      const row = matrix[y];
      for (let x = 0; x < w; x++) {
        const col = palette[row[x]];
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(x, y, 1, 1);
      }
    }
    return c;
  }

  function buildTile(drawFn, w = TILE, h = TILE) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    g.imageSmoothingEnabled = false;
    drawFn(g, w, h);
    return c;
  }

  function createSharedSprites() {
    // Gatito protagonista con bufanda/collarín espacial
    const catPal = {
      o: "#130d20",
      f: "#302548",
      d: "#221a35",
      l: "#5e4d82",
      w: "#e0d8f2",
      p: "#c482a5",
      e: "#ffd978",
      k: "#fff3c4",
      c: "#d44b6d",
      b: "#f7c44a",
    };

    const catIdle1 = bakePixelMatrix([
      "................",
      "...oo.....oo....",
      "..opo.ooo.opo...",
      "..olfofllfolo...",
      "..ofllllllffo...",
      "..offfefefffo...",
      "..offekfekffo...",
      "..offfppwfffo...",
      "...ooocbcooo..o.",
      "...ofwwwwwfo.olo",
      "...ofwfffwfo.ofo",
      "...odfffffdo.ofo",
      "...odfffffdoooo.",
      "...ofwffwfdo....",
      "...owwoowwo.....",
      "...oooo.ooo.....",
    ], catPal);

    const catIdle2 = bakePixelMatrix([
      "................",
      "................",
      "...oo.....oo....",
      "..opo.ooo.opo...",
      "..olfofllfolo...",
      "..ofllllllffo...",
      "..offfefefffo...",
      "..offekfekffo...",
      "..offfppwfffo.o.",
      "...ooocbcooo.olo",
      "...ofwwwwwfo.ofo",
      "...ofwfffwfo.ofo",
      "...odfffffdoooo.",
      "...ofwffwfdo....",
      "...owwoowwo.....",
      "...oooo.ooo.....",
    ], catPal);

    const catBlink = bakePixelMatrix([
      "................",
      "...oo.....oo....",
      "..opo.ooo.opo...",
      "..olfofllfolo...",
      "..ofllllllffo...",
      "..offfdddfffo...",
      "..offfddffddo...",
      "..offfppwfffo...",
      "...ooocbcooo..o.",
      "...ofwwwwwfo.olo",
      "...ofwfffwfo.ofo",
      "...odfffffdo.ofo",
      "...odfffffdoooo.",
      "...ofwffwfdo....",
      "...owwoowwo.....",
      "...oooo.ooo.....",
    ], catPal);

    const catRun1 = bakePixelMatrix([
      "................",
      "....oo....oo....",
      "...opo.oo.opo...",
      "...olfollfolo...",
      "...ofllllllfo...",
      "...offefefeffo..",
      "...offekfekffo..",
      "...offfppwffo...",
      ".oo.oocbcooo....",
      "olofowwwwwfo....",
      ".oofoffffffo....",
      "...odffffffo....",
      "..owwoffowwo....",
      ".owwo....owwo...",
      ".ooo......ooo...",
      "................",
    ], catPal);

    const catRun2 = bakePixelMatrix([
      "................",
      "....oo....oo....",
      "...opo.oo.opo...",
      "...olfollfolo...",
      "...ofllllllfo...",
      "...offefefeffo..",
      "...offekfekffo..",
      "...offfppwffo...",
      "ooo.oocbcooo....",
      ".olofwwwwwfo....",
      "..oofofffffo....",
      "...odfffffdo....",
      "...oofwffwfo....",
      "...owwo.owwo....",
      "...ooo..ooo.....",
      "................",
    ], catPal);

    const catJump = bakePixelMatrix([
      "...oo.....oo....",
      "..opo.ooo.opo...",
      "..olfofllfolo...",
      "..ofllllllffo...",
      "..offfefefffo...",
      "..offekfekffo...",
      "..offfppwfffo...",
      "...ooocbcooo....",
      "..owfwwwwwfwo...",
      "..oofwfffwfoo...",
      "...odfffffdo.o..",
      "...odfffffdo.lo.",
      "...odfffffdooo..",
      "...ofw...wfo....",
      "...ooo...ooo....",
      "................",
    ], catPal);

    const catFall = bakePixelMatrix([
      "................",
      "...oo.....oo..o.",
      "..opo.ooo.opolo.",
      "..olfofllfolofo.",
      "..ofllllllffoo..",
      "..offfefefffo...",
      "..offekfekffo...",
      "..offfppwfffo...",
      "..owwocbcoowwo..",
      "..ooofwwwfoooo..",
      "...odfffffdo....",
      "...odfffffdo....",
      "...ofwffwfdo....",
      "...oww..wwfo....",
      "...ooo..oooo....",
      "................",
    ], catPal);

    // Prisionero explorador (atado en jaula y celebrando al ser libre)
    const powPal = {
      o: "#140e21",
      h: "#d9e6f2",
      s: "#78c8f5",
      c: "#458980",
      l: "#73d6be",
      f: "#f2c6a0",
      e: "#1e162e",
      g: "#ffd978",
      r: "#d48b55",
    };
    const powTied = bakePixelMatrix([
      "................",
      ".....oooooo.....",
      "....ohhhhhho....",
      "...ohssssssho...",
      "...ohsfffeffo...",
      "...ohsffffffo...",
      "....oohhhhoo....",
      "....ollllllo....",
      "...orrcllcrro...",
      "...ollrrrrllo...",
      "...occcccccco...",
      "....orrrrroo....",
      "....occ..cco....",
      "....ogg..ggo....",
      "....ooo..ooo....",
      "................",
    ], powPal);

    const powCheer1 = bakePixelMatrix([
      "................",
      "..oo.oooooo.oo..",
      "..ofohhhhhhofo..",
      "...ohssssssho...",
      "...ohsfffeffo...",
      "...ohsffffffo...",
      "....oohhhhoo....",
      "....ollllllo....",
      "....occcccco....",
      "....occllcco....",
      "....occcccco....",
      "....occ..cco....",
      "....ogg..ggo....",
      "....ooo..ooo....",
      "................",
      "................",
    ], powPal);

    const powCheer2 = bakePixelMatrix([
      "................",
      ".....oooooo.....",
      "....ohhhhhho....",
      "...ohssssssho...",
      "...ohsfffeffo...",
      "...ohsffffffo...",
      "..oooohhhhoooo..",
      ".ofoolllllloofo.",
      "..o.occcccco.o..",
      "....occllcco....",
      "...occ.cc.cco...",
      "..ogg......ggo..",
      "..ooo......ooo..",
      "................",
      "................",
      "................",
    ], powPal);

    // Estrella dorada / moneda
    const star = bakePixelMatrix([
      "......oo......",
      ".....ommo.....",
      ".....olwo.....",
      "....omllmo....",
      "oooomllwllmooo",
      "ollwwwwwllmlmo",
      ".odlwwllmmmdo.",
      "..odlmmlmmdo..",
      "...ommmmmmo...",
      "..omldoodlmo..",
      "..omdo..odmo..",
      "..ooo....ooo..",
    ], { o: "#3d1e07", d: "#c9741f", m: "#f5b942", l: "#ffe382", w: "#fff9db" });

    // Botiquín (+1 vida)
    const medkit = bakePixelMatrix([
      "....oooooo....",
      "...oo....oo...",
      ".oooooooooooo.",
      "owwwwwwwwwwwwo",
      "owwwwrrrrwwwwo",
      "owwwrrrrrrwwwo",
      "owwrrrrrrrrwwo",
      "owwrrrrrrrrwwo",
      "owwwwrrrrwwwwo",
      "owwwwwwwwwwwwo",
      "oddddddddddddo",
      ".oooooooooooo.",
    ], { o: "#181024", w: "#f2f5ff", d: "#b7c2d9", r: "#e8486d" });

    // Cápsula de Jetpack
    const jetpackIcon = bakePixelMatrix([
      "....oooooo....",
      "..ooccccccoo..",
      ".ocwmmwwmmwco.",
      ".ocmmmmmmmmco.",
      ".ocmmwggwmmco.",
      ".ocmmwggwmmco.",
      ".ocmmwwwwmmco.",
      ".ocmmmmmmmmco.",
      "..oooddddooo..",
      "...ofoyyofo...",
      "...oy.oo.yo...",
      "....y....y....",
    ], { o: "#120c1c", c: "#4cc9f0", w: "#e6f9ff", m: "#4a5d82", d: "#2b3752", g: "#ffd978", f: "#ff7838", y: "#fff3b0" });

    // Seta / poción de crecimiento temporal
    const growIcon = bakePixelMatrix([
      "....oooooo....",
      "..oorrrrrroo..",
      ".orrwwrrwwrro.",
      "orrwwwrrwwwrro",
      "orrrrrrrrrrrro",
      "orwwrrrrrrwwro",
      ".oooooooooooo.",
      "...owwwwwwo...",
      "...owdeedwo...",
      "...owwwwwwo...",
      "...oddddddo...",
      "....oooooo....",
    ], { o: "#150c20", r: "#e6395f", w: "#fff3e6", d: "#cfc0b8", e: "#231936" });

    // Caja de suministros destructible
    const crate = buildTile((g) => {
      g.fillStyle = "#170e21";
      g.fillRect(1, 1, 14, 14);
      g.fillStyle = "#6e4730";
      g.fillRect(2, 2, 12, 12);
      g.fillStyle = "#966340";
      g.fillRect(2, 2, 12, 2);
      g.fillRect(2, 2, 2, 12);
      // Marco metálico dorado
      g.fillStyle = "#d9a243";
      g.fillRect(2, 2, 12, 1);
      g.fillRect(2, 13, 12, 1);
      g.fillRect(2, 2, 1, 12);
      g.fillRect(13, 2, 1, 12);
      // Diagonal y signo ?
      g.fillStyle = "#4d2f1e";
      g.fillRect(4, 4, 8, 8);
      g.fillStyle = "#ffd978";
      g.fillRect(6, 5, 4, 1);
      g.fillRect(9, 6, 1, 2);
      g.fillRect(7, 8, 2, 1);
      g.fillRect(7, 10, 2, 1);
    });

    // Hongo / trampolín elástico
    const mushroom = buildTile((g) => {
      g.fillStyle = "#181028";
      g.fillRect(5, 8, 6, 8);
      g.fillStyle = "#b9b0d4";
      g.fillRect(6, 9, 4, 7);
      g.fillStyle = "#e3dcfa";
      g.fillRect(6, 9, 2, 6);
      g.fillStyle = "#150c24";
      g.fillRect(1, 5, 14, 5);
      g.fillRect(3, 3, 10, 3);
      g.fillStyle = "#6c3da6";
      g.fillRect(2, 6, 12, 3);
      g.fillRect(4, 4, 8, 2);
      g.fillStyle = "#9d6ae0";
      g.fillRect(4, 4, 7, 1);
      g.fillRect(3, 6, 9, 1);
      g.fillStyle = "#ffd978";
      g.fillRect(4, 5, 2, 2);
      g.fillRect(10, 5, 2, 2);
      g.fillRect(7, 4, 2, 1);
      g.fillStyle = "#ffe89e";
      g.fillRect(3, 9, 10, 1);
    });

    // Farol / baliza de checkpoint (apagado y encendido)
    const makeLantern = (lit) => buildTile((g) => {
      g.fillStyle = "#100a1c";
      g.fillRect(6, 6, 4, 26);
      g.fillStyle = "#322b45";
      g.fillRect(7, 6, 2, 26);
      g.fillStyle = "#4f4669";
      g.fillRect(7, 6, 1, 24);
      g.fillStyle = "#272038";
      g.fillRect(5, 29, 6, 3);
      g.fillStyle = "#3a3152";
      g.fillRect(4, 3, 8, 2);
      g.fillRect(7, 1, 2, 2);
      g.fillStyle = "#191226";
      g.fillRect(4, 5, 8, 9);
      if (lit) {
        g.fillStyle = "#e88b2e";
        g.fillRect(5, 6, 6, 7);
        g.fillStyle = "#ffd978";
        g.fillRect(6, 7, 4, 5);
        g.fillStyle = "#fff7d1";
        g.fillRect(7, 8, 2, 3);
      } else {
        g.fillStyle = "#312947";
        g.fillRect(5, 6, 6, 7);
        g.fillStyle = "#524a70";
        g.fillRect(6, 7, 2, 3);
      }
      g.fillStyle = "#1d162c";
      g.fillRect(4, 13, 8, 1);
      g.fillRect(4, 5, 8, 1);
    }, 16, 32);

    // Props decorativos
    const gravestone = buildTile((g) => {
      g.fillStyle = "#140e22";
      g.fillRect(4, 4, 8, 12);
      g.fillRect(5, 2, 6, 3);
      g.fillStyle = "#403759";
      g.fillRect(5, 5, 6, 11);
      g.fillRect(6, 3, 4, 2);
      g.fillStyle = "#5e5480";
      g.fillRect(5, 5, 2, 9);
      g.fillStyle = "#2b243d";
      g.fillRect(7, 6, 2, 6);
      g.fillRect(6, 8, 4, 1);
    });

    const fern = buildTile((g) => {
      g.fillStyle = "#1c3336";
      g.fillRect(2, 11, 12, 5);
      g.fillRect(4, 9, 8, 3);
      g.fillStyle = "#355d59";
      g.fillRect(3, 12, 10, 4);
      g.fillRect(5, 10, 6, 2);
      g.fillStyle = "#5d9686";
      g.fillRect(4, 11, 3, 1);
      g.fillRect(9, 10, 3, 1);
      g.fillStyle = "#d6a4e8";
      g.fillRect(5, 13, 1, 1);
      g.fillRect(10, 12, 1, 1);
    });

    const candles = buildTile((g) => {
      g.fillStyle = "#1c1329";
      g.fillRect(2, 13, 12, 3);
      g.fillStyle = "#c9bdab";
      g.fillRect(5, 7, 3, 8);
      g.fillStyle = "#f2eadc";
      g.fillRect(5, 7, 1, 8);
      g.fillStyle = "#b5a795";
      g.fillRect(9, 10, 3, 5);
      g.fillStyle = "#e8dfd0";
      g.fillRect(9, 10, 1, 5);
      g.fillStyle = "#f29d38";
      g.fillRect(6, 4, 1, 3);
      g.fillRect(10, 7, 1, 3);
      g.fillStyle = "#fff5b8";
      g.fillRect(6, 5, 1, 1);
      g.fillRect(10, 8, 1, 1);
    });

    const crystal = buildTile((g) => {
      g.fillStyle = "#0f2c4a";
      g.fillRect(3, 8, 4, 8);
      g.fillRect(7, 4, 5, 12);
      g.fillRect(11, 9, 3, 7);
      g.fillStyle = "#48d6f5";
      g.fillRect(4, 9, 2, 7);
      g.fillRect(8, 5, 3, 11);
      g.fillStyle = "#c9fbff";
      g.fillRect(8, 6, 1, 8);
      g.fillRect(12, 10, 1, 5);
    });

    const ruinPillar = buildTile((g) => {
      g.fillStyle = "#2b1312";
      g.fillRect(3, 2, 10, 14);
      g.fillStyle = "#8a412d";
      g.fillRect(4, 3, 8, 13);
      g.fillStyle = "#ba6541";
      g.fillRect(4, 3, 2, 12);
      g.fillStyle = "#5c271d";
      g.fillRect(2, 2, 12, 2);
      g.fillRect(7, 6, 2, 7);
    });

    return {
      cat: { idle: [catIdle1, catIdle2, catIdle1, catBlink], run: [catRun1, catRun2], jump: catJump, fall: catFall },
      pow: { tied: powTied, cheer: [powCheer1, powCheer2] },
      star,
      medkit,
      jetpackIcon,
      growIcon,
      crate,
      mushroom,
      lanternOff: makeLantern(false),
      lanternOn: makeLantern(true),
      gravestone,
      fern,
      candles,
      crystal,
      ruinPillar,
    };
  }

  function createThemeSprites(theme) {
    const makeTop = (variant) => buildTile((g) => {
      g.fillStyle = theme.stoneBase;
      g.fillRect(0, 0, TILE, TILE);
      const stones = variant === 0
        ? [[0, 4, 8, 5], [9, 4, 7, 5], [0, 10, 5, 6], [6, 10, 10, 6]]
        : [[0, 4, 6, 6], [7, 4, 9, 6], [0, 11, 9, 5], [10, 11, 6, 5]];
      stones.forEach(([x, y, w, h], idx) => {
        g.fillStyle = idx % 2 === 0 ? theme.stoneBrickA : theme.stoneBrickB;
        g.fillRect(x, y, w, h);
        g.fillStyle = theme.stoneHi;
        g.fillRect(x, y, w, 1);
        g.fillStyle = theme.stoneShade;
        g.fillRect(x, y + h - 1, w, 1);
        g.fillRect(x + w - 1, y, 1, h);
      });
      // Superficie característica (musgo / arena / hielo)
      g.fillStyle = theme.topDark;
      g.fillRect(0, 0, TILE, 5);
      g.fillStyle = theme.topMid;
      g.fillRect(0, 0, TILE, 3);
      g.fillStyle = theme.topHi;
      g.fillRect(1, 0, 5, 1);
      g.fillRect(8, 0, 6, 1);
      g.fillStyle = theme.topDark;
      g.fillRect(2, 4, 2, variant === 0 ? 3 : 2);
      g.fillRect(7, 4, 2, variant === 0 ? 2 : 3);
      g.fillRect(12, 4, 2, 2);
      g.fillStyle = theme.topSpark;
      g.fillRect(variant === 0 ? 3 : 10, 0, 2, 1);
      if (theme.slippery) {
        g.fillRect(5, 2, 4, 1);
      }
    });

    const makeFill = (variant) => buildTile((g) => {
      g.fillStyle = theme.stoneShade;
      g.fillRect(0, 0, TILE, TILE);
      const stones = variant === 0
        ? [[0, 0, 9, 7], [10, 0, 6, 7], [0, 8, 5, 8], [6, 8, 10, 8]]
        : [[0, 0, 6, 8], [7, 0, 9, 8], [0, 9, 10, 7], [11, 9, 5, 7]];
      stones.forEach(([x, y, w, h], idx) => {
        g.fillStyle = idx % 2 === 0 ? theme.stoneBrickA : theme.stoneBrickB;
        g.fillRect(x, y, w, h);
        g.fillStyle = theme.stoneHi;
        g.fillRect(x, y, w, 1);
        g.fillStyle = theme.stoneBase;
        g.fillRect(x + w - 1, y, 1, h);
        g.fillRect(x, y + h - 1, w, 1);
      });
    });

    const platform = buildTile((g) => {
      g.fillStyle = "#120c1c";
      g.fillRect(0, 0, TILE, 8);
      g.fillStyle = theme.platWoodA;
      g.fillRect(0, 1, TILE, 6);
      g.fillStyle = theme.platWoodB;
      g.fillRect(0, 1, TILE, 2);
      g.fillStyle = theme.platWoodHi;
      g.fillRect(1, 1, 6, 1);
      g.fillRect(9, 1, 6, 1);
      g.fillStyle = "#1f1522";
      g.fillRect(7, 1, 1, 6);
      g.fillRect(15, 1, 1, 6);
      g.fillStyle = theme.platRivet;
      g.fillRect(1, 3, 2, 1);
      g.fillRect(13, 3, 2, 1);
      if (theme.slippery) {
        g.fillStyle = "#b8f7ff";
        g.fillRect(0, 7, TILE, 1);
      }
    });

    const ledge = buildTile((g) => {
      g.fillStyle = "#100c1c";
      g.fillRect(0, 0, TILE, 10);
      g.fillStyle = theme.ledgeA;
      g.fillRect(0, 1, TILE, 8);
      g.fillStyle = theme.ledgeHi;
      g.fillRect(0, 1, TILE, 2);
      g.fillStyle = theme.topMid;
      g.fillRect(1, 0, 5, 2);
      g.fillRect(10, 0, 4, 1);
      g.fillStyle = theme.platRivet;
      g.fillRect(2, 5, 2, 1);
      g.fillRect(12, 5, 2, 1);
    });

    const thorns = buildTile((g) => {
      const drawSpike = (sx, sh) => {
        g.fillStyle = "#120a1f";
        for (let y = 0; y < sh; y++) {
          const half = Math.floor(((sh - y) / sh) * 2.5);
          g.fillRect(sx - half - 1, TILE - 1 - y, half * 2 + 3, 1);
        }
        g.fillStyle = theme.spikeBody;
        for (let y = 0; y < sh - 1; y++) {
          const half = Math.floor(((sh - y) / sh) * 2.0);
          g.fillRect(sx - half, TILE - 1 - y, half * 2 + 1, 1);
        }
        g.fillStyle = theme.spikeTip;
        g.fillRect(sx, TILE - sh, 1, 2);
      };
      drawSpike(3, 10);
      drawSpike(8, 12);
      drawSpike(13, 9);
      g.fillStyle = "#1d1426";
      g.fillRect(0, TILE - 2, TILE, 2);
    });

    const slime1 = bakePixelMatrix([
      "................",
      "................",
      "................",
      "................",
      ".....oooooo.....",
      "...oomllllmoo...",
      "..omllmmmmmlmo..",
      ".omlmmmmmmmmddo.",
      ".ommmekmmekmddo.",
      "ommmmeemmeemmddo",
      "ommmmmmmmmmmmddo",
      "odmmmmmmmmmmmddo",
      "oddddddddddddddo",
      ".oddddddddddddo.",
      "..oooooooooooo..",
      "................",
    ], theme.slimePal);

    const slime2 = bakePixelMatrix([
      "................",
      "................",
      "................",
      "................",
      "................",
      "....oooooooo....",
      "..oomllllllmoo..",
      ".omllmmmmmmlmmo.",
      ".ommmekmmekmddo.",
      "ommmmeemmeemmddo",
      "ommmmmmmmmmmmddo",
      "odmmmmmmmmmmmddo",
      "oddddddddddddddo",
      "ooddddddddddddoo",
      ".oooooooooooooo.",
      "................",
    ], theme.slimePal);

    // Alien tirador (bot centinela blindado)
    const bot1 = bakePixelMatrix([
      "................",
      ".....oooooo.....",
      "....omllllmo....",
      "...ommmmmmmmo...",
      "...omvvvvvvko...",
      "...ommmmmmmmo...",
      "....ooggddoo....",
      "...ommmmmmmmoo..",
      "..omdmmmmmmgggo.",
      "..oddmddddmdddo.",
      "...oddddddddo...",
      "...omm....mmo...",
      "...odd....ddo...",
      "..oooo....oooo..",
      "................",
      "................",
    ], theme.botPal);

    const bot2 = bakePixelMatrix([
      "................",
      ".....oooooo.....",
      "....omllllmo....",
      "...ommmmmmmmo...",
      "...omvvvvvvko...",
      "...ommmmmmmmo...",
      "....ooggddoo....",
      "...ommmmmmmmoo..",
      "..omdmmmmmmgggo.",
      "..oddmddddmdddo.",
      "...oddddddddo...",
      "....omm..mmo....",
      "...odd....ddo...",
      "...ooo....ooo...",
      "................",
      "................",
    ], theme.botPal);

    // Dron / murciélago cósmico
    const drone1 = bakePixelMatrix([
      "................",
      ".o............o.",
      "olo..........olo",
      "olmo..o..o..omlo",
      "ommloomooomolmm.",
      ".ommmlmllmlmmmo.",
      "..ommmemmemmmo..",
      "...odmwmmwmdo...",
      "...oddddddddo...",
      "....odmdmdmdo...",
      ".....o.oo.o.....",
      "................",
    ], theme.dronePal);

    const drone2 = bakePixelMatrix([
      "................",
      "................",
      "................",
      "......o..o......",
      ".....omoomo.....",
      "...oomlmllmoo...",
      "..ommmemmemmmo..",
      ".ommdmwmmwmdmmo.",
      "olmoddddddddomlo",
      "olmo.odmdmdo.olo",
      ".oo...o..o...oo.",
      "................",
    ], theme.dronePal);

    return {
      top: [makeTop(0), makeTop(1)],
      fill: [makeFill(0), makeFill(1)],
      platform,
      ledge,
      thorns,
      slime: [slime1, slime2],
      bot: [bot1, bot2],
      drone: [drone1, drone2],
    };
  }

  /* ------------------------------------------------------------------------
     5. DEFINICIÓN DE LOS 3 PLANETAS (NIVELES)
     Suelo base en row = 14. Salto máx. ≈ 3.5 bloques. Hongo ≈ 6.3 bloques.
     ------------------------------------------------------------------------ */
  function solid(c0, c1, r0, r1) {
    return { x: c0, y: r0, w: c1 - c0 + 1, h: r1 - r0 + 1, oneWay: false };
  }
  function plat(c0, c1, r, kind = "wood") {
    return { x: c0, y: r, w: c1 - c0 + 1, h: 1, oneWay: true, kind };
  }

  const PLANETS = [
    {
      id: 1,
      shortName: "P1 · Luna",
      name: "Luna Morada",
      theme: "luna",
      cols: 100,
      rows: 18,
      spawn: { col: 2, row: 13.125 },
      ship: { col: 94, row: 11 },
      solids: [
        solid(0, 14, 14, 17),
        plat(9, 12, 12, "stone"),
        solid(17, 34, 14, 17),
        plat(20, 24, 11, "wood"),
        solid(37, 45, 14, 17),
        solid(52, 68, 14, 17),
        plat(55, 58, 11, "stone"),
        plat(60, 64, 9, "wood"),
        solid(71, 86, 14, 17),
        plat(75, 80, 9, "wood"),
        solid(89, 99, 14, 17),
      ],
      movingPlatforms: [
        { colStart: 45.8, colEnd: 49.6, row: 13, wTiles: 2, speed: 34, axis: "x", kind: "wood" },
      ],
      hazards: [{ col: 29, row: 13 }, { col: 30, row: 13 }, { col: 62, row: 13 }],
      mushrooms: [{ col: 73, row: 13 }],
      stars: [
        { col: 10.5, row: 10.2 }, { col: 21, row: 9.2 }, { col: 23, row: 9.2 },
        { col: 48.5, row: 10.5 }, { col: 56.5, row: 9.2 }, { col: 62, row: 7.2 },
        { col: 77, row: 7.2 }, { col: 83, row: 11.8 },
      ],
      crates: [
        { col: 7, row: 13, drop: "G" },
        { col: 54, row: 13, drop: "H" },
      ],
      powerups: [
        { col: 5.2, row: 13, type: "grow" },
        { col: 13.2, row: 12.2, type: "jetpack" },
        { col: 57, row: 9.5, type: "jetpack" },
      ],
      prisoners: [
        { col: 22, row: 10, reward: "H" },
        { col: 62, row: 8, reward: "S" },
        { col: 78, row: 8, reward: "medkit" },
      ],
      checkpoints: [{ col: 40, row: 12 }],
      enemies: [
        { type: "slime", col: 22, row: 13, minCol: 18, maxCol: 27, speed: 28 },
        { type: "bot", col: 32, row: 13, minCol: 31, maxCol: 33, speed: 16, fireRate: 2.3 },
        { type: "slime", col: 58, row: 13, minCol: 55, maxCol: 61, speed: 32 },
        { type: "drone", col: 64, row: 11, minCol: 59, maxCol: 67, speed: 36, baseRow: 11, fireRate: 3.1 },
        { type: "bot", col: 81, row: 13, minCol: 78, maxCol: 84, speed: 20, fireRate: 2.2 },
        { type: "slime", col: 76, row: 13, minCol: 74, maxCol: 79, speed: 30 },
      ],
      props: [
        { kind: "lantern", col: 1, row: 12 }, { kind: "fern", col: 4, row: 13 },
        { kind: "gravestone", col: 12, row: 13 }, { kind: "lantern", col: 19, row: 12 },
        { kind: "candles", col: 33, row: 13 }, { kind: "gravestone", col: 43, row: 13 },
        { kind: "lantern", col: 53, row: 12 }, { kind: "candles", col: 67, row: 13 },
        { kind: "lantern", col: 72, row: 12 }, { kind: "fern", col: 84, row: 13 },
        { kind: "lantern", col: 91, row: 12 }, { kind: "lantern", col: 98, row: 12 },
      ],
},
        {
      id: 4,
      shortName: "P4 · Júpiter",
      name: "Tormenta de Ámbar",
      theme: "jupiter",
      cols: 124,
      rows: 18,
      spawn: { col: 2, row: 13.125 },
      ship: { col: 118, row: 11 },
      solids: [
        solid(0, 13, 14, 17),
        plat(8, 11, 11, "wood"),
        plat(4, 6, 8, "stone"), // Secreto alto
        solid(16, 33, 14, 17),
        plat(20, 24, 10, "wood"),
        plat(26, 30, 8, "stone"),
        solid(36, 52, 14, 17),
        plat(40, 44, 10, "stone"),
        solid(55, 72, 14, 17),
        plat(58, 62, 11, "wood"),
        plat(65, 69, 8, "stone"), // Secreto alto
        solid(75, 92, 14, 17),
        plat(79, 84, 9, "wood"),
        solid(95, 110, 14, 17),
        plat(99, 104, 10, "stone"),
        solid(113, 123, 14, 17),
      ],
      movingPlatforms: [
        { colStart: 33.2, colEnd: 35.8, row: 12.5, wTiles: 2, speed: 44, axis: "x", kind: "wood" },
        { colStart: 72.2, colEnd: 74.8, row: 11.5, wTiles: 2, speed: 46, axis: "x", kind: "stone" },
      ],
      hazards: [{ col: 22, row: 13 }, { col: 44, row: 13 }, { col: 63, row: 13 }, { col: 85, row: 13 }, { col: 103, row: 13 }],
      mushrooms: [{ col: 11, row: 13 }, { col: 56, row: 13 }],
      stars: [
        { col: 5, row: 6.2 }, { col: 9.5, row: 9.2 }, { col: 22, row: 8.2 }, { col: 28, row: 6.2 },
        { col: 42, row: 8.2 }, { col: 67, row: 6.2 }, { col: 81.5, row: 7.2 }, { col: 101.5, row: 8.2 },
      ],
      crates: [{ col: 6, row: 7, drop: "G" }, { col: 38, row: 13, drop: "H" }, { col: 67, row: 7, drop: "S" }, { col: 96, row: 13, drop: "G" }],
      powerups: [{ col: 4.5, row: 13, type: "grow" }, { col: 27, row: 6.5, type: "jetpack" }, { col: 80, row: 7.5, type: "jetpack" }],
      prisoners: [{ col: 28, row: 7, reward: "H" }, { col: 60, row: 10, reward: "medkit" }, { col: 101, row: 9, reward: "S" }],
      checkpoints: [{ col: 50, row: 12 }, { col: 90, row: 12 }],
      enemies: [
        { type: "slime", col: 19, row: 13, minCol: 17, maxCol: 21, speed: 40 },
        { type: "bot", col: 29, row: 13, minCol: 26, maxCol: 32, speed: 24, fireRate: 1.7 },
        { type: "drone", col: 42, row: 9.5, minCol: 37, maxCol: 50, speed: 50, baseRow: 9.5, fireRate: 2.1 },
        { type: "bot", col: 68, row: 13, minCol: 64, maxCol: 71, speed: 24, fireRate: 1.65 },
        { type: "slime", col: 80, row: 13, minCol: 76, maxCol: 84, speed: 42 },
        { type: "drone", col: 100, row: 9.5, minCol: 96, maxCol: 109, speed: 54, baseRow: 9.5, fireRate: 2.0 },
      ],
      props: [
        { kind: "lantern", col: 1, row: 12 }, { kind: "ruinPillar", col: 12, row: 13 },
        { kind: "lantern", col: 37, row: 12 }, { kind: "ruinPillar", col: 57, row: 13 },
        { kind: "lantern", col: 76, row: 12 }, { kind: "lantern", col: 115, row: 12 },
      ],
    },
    {
      id: 5,
      shortName: "P5 · Plutón",
      name: "Cristal Abisal",
      theme: "pluton",
      cols: 128,
      rows: 18,
      spawn: { col: 2, row: 13.125 },
      ship: { col: 122, row: 11 },
      solids: [
        solid(0, 12, 14, 17),
        plat(7, 10, 11, "stone"),
        plat(3, 5, 7, "wood"), // Secreto abisal
        solid(15, 32, 14, 17),
        plat(18, 22, 10, "stone"),
        plat(25, 29, 8, "wood"),
        solid(35, 50, 14, 17),
        plat(39, 43, 9, "stone"),
        solid(53, 68, 14, 17),
        plat(56, 61, 10, "wood"),
        solid(71, 88, 14, 17),
        plat(74, 79, 8, "stone"), // Secreto abisal
        plat(82, 86, 10, "wood"),
        solid(91, 110, 14, 17),
        plat(95, 100, 9, "stone"),
        solid(113, 127, 14, 17),
      ],
      movingPlatforms: [
        { colStart: 50.2, colEnd: 52.8, row: 12, wTiles: 2, speed: 46, axis: "x", kind: "stone" },
        { colStart: 88.2, rowStart: 8.5, rowEnd: 13.5, wTiles: 2, speed: 42, axis: "y", kind: "wood" },
      ],
      hazards: [{ col: 23, row: 13 }, { col: 42, row: 13 }, { col: 62, row: 13 }, { col: 80, row: 13 }, { col: 102, row: 13 }],
      mushrooms: [{ col: 10, row: 13 }, { col: 54, row: 13 }, { col: 92, row: 13 }],
      stars: [
        { col: 4, row: 5.2 }, { col: 20, row: 8.2 }, { col: 27, row: 6.2 }, { col: 41, row: 7.2 },
        { col: 58.5, row: 8.2 }, { col: 76.5, row: 6.2 }, { col: 84, row: 8.2 }, { col: 97.5, row: 7.2 },
      ],
      crates: [{ col: 4, row: 6, drop: "H" }, { col: 36, row: 13, drop: "G" }, { col: 76, row: 7, drop: "S" }, { col: 94, row: 13, drop: "G" }],
      powerups: [{ col: 5, row: 13, type: "grow" }, { col: 26, row: 6.5, type: "jetpack" }, { col: 75, row: 6.5, type: "jetpack" }],
      prisoners: [{ col: 27, row: 7, reward: "S" }, { col: 58, row: 9, reward: "medkit" }, { col: 97, row: 8, reward: "H" }],
      checkpoints: [{ col: 48, row: 12 }, { col: 93, row: 12 }],
      enemies: [
        { type: "slime", col: 19, row: 13, minCol: 16, maxCol: 22, speed: 44 },
        { type: "bot", col: 28, row: 13, minCol: 25, maxCol: 31, speed: 26, fireRate: 1.55 },
        { type: "drone", col: 41, row: 9, minCol: 36, maxCol: 49, speed: 54, baseRow: 9, fireRate: 1.9 },
        { type: "bot", col: 64, row: 13, minCol: 63, maxCol: 67, speed: 26, fireRate: 1.5 },
        { type: "slime", col: 77, row: 13, minCol: 72, maxCol: 79, speed: 46 },
        { type: "drone", col: 84, row: 9.5, minCol: 76, maxCol: 87, speed: 56, baseRow: 9.5, fireRate: 1.9 },
        { type: "bot", col: 105, row: 13, minCol: 103, maxCol: 109, speed: 28, fireRate: 1.45 },
      ],
      props: [
        { kind: "crystal", col: 2, row: 13 }, { kind: "lantern", col: 1, row: 12 },
        { kind: "crystal", col: 37, row: 13 }, { kind: "lantern", col: 55, row: 12 },
        { kind: "crystal", col: 73, row: 13 }, { kind: "crystal", col: 115, row: 13 },
        { kind: "lantern", col: 119, row: 12 },
      ],
    
},
{
      id: 2,
      shortName: "P2 · Marte",
      name: "Desierto Carmesí",
      theme: "marte",
      cols: 112,
      rows: 18,
      spawn: { col: 2, row: 13.125 },
      ship: { col: 106, row: 11 },
      solids: [
        solid(0, 12, 14, 17),
        plat(8, 10, 11, "stone"),
        solid(16, 30, 14, 17),
        plat(19, 23, 11, "wood"),
        plat(25, 28, 9, "stone"),
        solid(33, 47, 14, 17),
        plat(37, 41, 11, "wood"),
        solid(50, 56, 14, 17),
        solid(64, 80, 14, 17),
        plat(67, 71, 10, "stone"),
        plat(73, 77, 8, "wood"),
        solid(83, 98, 14, 17),
        plat(86, 90, 11, "wood"),
        plat(92, 95, 9, "stone"),
        solid(101, 111, 14, 17),
      ],
      movingPlatforms: [
        { colStart: 56.8, colEnd: 61.5, row: 13, wTiles: 2, speed: 42, axis: "x", kind: "wood" },
      ],
      hazards: [
        { col: 22, row: 13 }, { col: 23, row: 13 },
        { col: 42, row: 13 }, { col: 72, row: 13 }, { col: 73, row: 13 },
        { col: 91, row: 13 }, { col: 92, row: 13 },
      ],
      mushrooms: [{ col: 65, row: 13 }],
      stars: [
        { col: 9, row: 9.2 }, { col: 21, row: 9.2 }, { col: 26.5, row: 7.2 },
        { col: 39, row: 9.2 }, { col: 59, row: 10.6 }, { col: 69, row: 8.2 },
        { col: 75, row: 6.2 }, { col: 88, row: 9.2 }, { col: 93.5, row: 7.2 },
      ],
      crates: [
        { col: 6, row: 13, drop: "S" },
        { col: 35, row: 13, drop: "G" },
        { col: 84, row: 13, drop: "H" },
      ],
      powerups: [
        { col: 4.5, row: 13, type: "grow" },
        { col: 18, row: 12.2, type: "jetpack" },
        { col: 68, row: 8.5, type: "jetpack" },
      ],
      prisoners: [
        { col: 26, row: 8, reward: "S" },
        { col: 53, row: 13, reward: "H" },
        { col: 75, row: 7, reward: "medkit" },
      ],
      checkpoints: [{ col: 51, row: 12 }, { col: 84, row: 12 }],
      enemies: [
        { type: "slime", col: 19, row: 13, minCol: 17, maxCol: 21, speed: 34 },
        { type: "bot", col: 26, row: 13, minCol: 25, maxCol: 29, speed: 18, fireRate: 2.0 },
        { type: "drone", col: 38, row: 10, minCol: 34, maxCol: 45, speed: 44, baseRow: 10, fireRate: 2.6 },
        { type: "slime", col: 39, row: 13, minCol: 36, maxCol: 41, speed: 36 },
        { type: "bot", col: 45, row: 13, minCol: 44, maxCol: 46, speed: 14, fireRate: 1.9 },
        { type: "slime", col: 69, row: 13, minCol: 67, maxCol: 71, speed: 38 },
        { type: "bot", col: 76, row: 13, minCol: 74, maxCol: 79, speed: 22, fireRate: 1.85 },
        { type: "drone", col: 89, row: 10.5, minCol: 84, maxCol: 96, speed: 48, baseRow: 10.5, fireRate: 2.5 },
        { type: "bot", col: 95, row: 13, minCol: 93, maxCol: 97, speed: 20, fireRate: 1.85 },
      ],
      props: [
        { kind: "ruinPillar", col: 1, row: 13 }, { kind: "ruinPillar", col: 11, row: 13 },
        { kind: "lantern", col: 17, row: 12 }, { kind: "ruinPillar", col: 34, row: 13 },
        { kind: "lantern", col: 46, row: 12 }, { kind: "ruinPillar", col: 55, row: 13 },
        { kind: "lantern", col: 66, row: 12 }, { kind: "ruinPillar", col: 78, row: 13 },
        { kind: "ruinPillar", col: 96, row: 13 }, { kind: "lantern", col: 103, row: 12 },
        { kind: "lantern", col: 109, row: 12 },
      ],
    },
    {
      id: 3,
      shortName: "P3 · Hielo",
      name: "Estación de Hielo Neón",
      theme: "hielo",
      cols: 120,
      rows: 18,
      spawn: { col: 2, row: 13.125 },
      ship: { col: 114, row: 11 },
      solids: [
        solid(0, 14, 14, 17),
        plat(9, 12, 11, "wood"),
        solid(17, 32, 14, 17),
        plat(20, 24, 11, "stone"),
        plat(26, 29, 9, "wood"),
        solid(35, 50, 14, 17),
        plat(38, 43, 10, "wood"),
        solid(53, 59, 14, 17),
        solid(62, 66, 15, 17),
        plat(63, 67, 9, "wood"),
        solid(69, 86, 14, 17),
        plat(72, 76, 10, "stone"),
        plat(78, 82, 8, "wood"),
        solid(89, 106, 14, 17),
        plat(92, 96, 11, "wood"),
        plat(98, 102, 9, "stone"),
        solid(109, 119, 14, 17),
      ],
      movingPlatforms: [
        { col: 59.8, rowStart: 9.2, rowEnd: 14, wTiles: 2, speed: 38, axis: "y", kind: "stone" },
      ],
      hazards: [
        { col: 24, row: 13 }, { col: 25, row: 13 },
        { col: 44, row: 13 }, { col: 76, row: 13 }, { col: 77, row: 13 },
        { col: 96, row: 13 }, { col: 97, row: 13 },
      ],
      mushrooms: [
        { col: 64, row: 14 },
        { col: 70, row: 13 },
      ],
      stars: [
        { col: 10.5, row: 9.2 }, { col: 22, row: 9.2 }, { col: 27.5, row: 7.2 },
        { col: 40.5, row: 8.2 }, { col: 65, row: 7.2 }, { col: 74, row: 8.2 },
        { col: 80, row: 6.2 }, { col: 94, row: 9.2 }, { col: 100, row: 7.2 },
      ],
      crates: [
        { col: 6, row: 13, drop: "H" },
        { col: 36, row: 13, drop: "G" },
        { col: 71, row: 13, drop: "S" },
        { col: 90, row: 13, drop: "G" },
      ],
      powerups: [
        { col: 4.5, row: 13, type: "grow" },
        { col: 11, row: 9.5, type: "jetpack" },
        { col: 73, row: 8.5, type: "jetpack" },
      ],
      prisoners: [
        { col: 27, row: 8, reward: "H" },
        { col: 65, row: 8, reward: "medkit" },
        { col: 100, row: 8, reward: "S" },
      ],
      checkpoints: [{ col: 55, row: 12 }, { col: 90, row: 12 }],
      enemies: [
        { type: "slime", col: 20, row: 13, minCol: 18, maxCol: 23, speed: 38 },
        { type: "bot", col: 29, row: 13, minCol: 27, maxCol: 31, speed: 20, fireRate: 1.85 },
        { type: "drone", col: 41, row: 9.5, minCol: 36, maxCol: 49, speed: 46, baseRow: 9.5, fireRate: 2.3 },
        { type: "bot", col: 47, row: 13, minCol: 45, maxCol: 49, speed: 18, fireRate: 1.75 },
        { type: "slime", col: 73, row: 13, minCol: 71, maxCol: 75, speed: 40 },
        { type: "bot", col: 82, row: 13, minCol: 78, maxCol: 85, speed: 24, fireRate: 1.75 },
        { type: "drone", col: 80, row: 10.5, minCol: 73, maxCol: 85, speed: 50, baseRow: 10.5, fireRate: 2.2 },
        { type: "slime", col: 93, row: 13, minCol: 91, maxCol: 95, speed: 42 },
        { type: "bot", col: 102, row: 13, minCol: 98, maxCol: 105, speed: 24, fireRate: 1.65 },
        { type: "drone", col: 99, row: 10.2, minCol: 92, maxCol: 105, speed: 52, baseRow: 10.2, fireRate: 2.2 },
      ],
      props: [
        { kind: "crystal", col: 3, row: 13 }, { kind: "lantern", col: 1, row: 12 },
        { kind: "crystal", col: 13, row: 13 }, { kind: "lantern", col: 18, row: 12 },
        { kind: "crystal", col: 31, row: 13 }, { kind: "lantern", col: 37, row: 12 },
        { kind: "crystal", col: 48, row: 13 }, { kind: "crystal", col: 58, row: 13 },
        { kind: "lantern", col: 70, row: 12 }, { kind: "crystal", col: 85, row: 13 },
        { kind: "crystal", col: 104, row: 13 }, { kind: "lantern", col: 111, row: 12 },
        { kind: "lantern", col: 117, row: 12 },
      ],
    },
  ];

  function generateInfinitePlanet(levelNum) {
    const themeKeys = Object.keys(THEMES);
    const theme = themeKeys[Math.floor(Math.random() * themeKeys.length)];
    const prefixes = ["Nebulosa", "Cráter", "Santuario", "Abismo", "Ciudadela", "Bosque", "Islas", "Ruinas"];
    const suffixes = ["del Eco", "Astral", "Escarlata", "de Cristal", "del Vacío", "Sombrio", "Infinito", "Neón"];
    const name = `${prefixes[Math.floor(Math.random() * prefixes.length)]} ${suffixes[Math.floor(Math.random() * suffixes.length)]}`;
    const difficulty = levelNum < 8 ? "Normal" : levelNum < 12 ? "Difícil" : "Extremo";

    const cols = 100 + Math.min(60, levelNum * 4);
    const solids = [solid(0, 13, 14, 17)];
    const stars = [];
    const crates = [];
    const prisoners = [];
    const enemies = [];
    const props = [{ kind: "crystal", col: 3, row: 13 }];

    let x = 14;
    while (x < cols - 18) {
      const gap = 2 + Math.floor(Math.random() * 4);
      x += gap;
      const width = 8 + Math.floor(Math.random() * 14);
      const isPlatform = Math.random() > 0.6;
      const row = isPlatform ? 9 + Math.floor(Math.random() * 3) : 13;

      if (isPlatform) {
        const tex = ["stone", "wood", "crystal", "ice"][Math.floor(Math.random() * 4)];
solids.push(plat(x, row, x + width, tex));
      } else {
        solids.push(solid(x, row, x + width, 17));
      }

// Obstáculos y decoración distintos
if (Math.random() > 0.55) {
  props.push({
    kind: Math.random() > 0.5 ? "crystal" : "lantern",
    col: x + 1,
    row: row - 1,
  });

      // Estrellas
      if (Math.random() > 0.3) {
        stars.push({ col: x + Math.floor(width / 2), row: row - 1.5 });
      }
      // Enemigos (aumentan con la dificultad)
      if (Math.random() > 0.35 && width > 6) {
        const type = ["slime", "bot", "drone"][Math.floor(Math.random() * 3)];
      const isElite = Math.random() > 0.72;
      enemies.push({
        type,
        isElite,
        col: x + Math.floor(width / 2),
        row: type === "drone" ? row - 3 : row,
        minCol: x + 1,
        maxCol: x + width - 1,
        speed: (isElite ? 52 : 34) + Math.min(45, levelNum * 2),
        baseRow: row - 3,
        fireRate: Math.max(0.75, (isElite ? 1.1 : 1.7) - levelNum * 0.05),
        hp: isElite ? 4 : 2,
      });
      }
      // Cajas con poción o gemas
      if (Math.random() > 0.65) {
        crates.push({ col: x + 2, row, drop: Math.random() > 0.5 ? "H" : "G" });
      }
      // Aliado rescatable
      if (Math.random() > 0.8) {
        prisoners.push({ col: x + Math.floor(width / 2), row, reward: "medkit" });
      }
      x += width;
    }
}
    // Suelo final para la nave y la Bola de Cristal
    solids.push(solid(cols - 16, 13, cols, 17));
    props.push({ kind: "lantern", col: cols - 10, row: 12 });
// Jefe guardián antes de la nave
    enemies.push({
      type: "bot",
      isBoss: true,
      col: cols - 20,
      row: 12,
      minCol: cols - 28,
      maxCol: cols - 12,
      speed: 28 + Math.min(30, levelNum * 2),
      fireRate: Math.max(0.65, 1.25 - levelNum * 0.04),
      hp: 8 + levelNum * 2,
      maxHp: 8 + levelNum * 2,
    });
    return {
      id: levelNum,
      shortName: `P${levelNum} · ∞`,
      name,
      theme,
      difficulty,
      cols,
      rows: 18,
      spawn: { col: 2, row: 13.125 },
      ship: { col: cols - 6, row: 11 },
      solids,
      stars,
      crates,
      powerups: [{ col: 4, row: 13, type: "jetpack" }],
      prisoners,
      checkpoints: [{ col: Math.floor(cols / 2), row: 12 }],
      enemies,
      props,
    };
  }
  /* ------------------------------------------------------------------------
     6. CLASE PRINCIPAL DEL JUEGO
     ------------------------------------------------------------------------ */
  class SombraLunarGame {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.ctx = this.canvas.getContext("2d");
      this.ctx.imageSmoothingEnabled = false;

      this.ui = {
        hud: document.getElementById("hud"),
        hearts: document.getElementById("hud-hearts"),
        weaponBox: document.getElementById("hud-weapon"),
        weaponBadge: document.getElementById("hud-weapon-badge"),
        ammoText: document.getElementById("hud-ammo-text"),
        bombText: document.getElementById("hud-bomb-text"),
        planet: document.getElementById("hud-planet"),
        scoreText: document.getElementById("hud-score-text"),
        rescuedBox: document.getElementById("hud-rescued"),
        rescuedText: document.getElementById("hud-rescued-text"),
        btnMute: document.getElementById("btn-mute"),
        muteIcon: document.getElementById("mute-icon"),
        btnRestart: document.getElementById("btn-restart"),
        toast: document.getElementById("toast-banner"),
        screenTitle: document.getElementById("screen-title"),
        screenVictory: document.getElementById("screen-victory"),
        screenGameOver: document.getElementById("screen-gameover"),
        victoryTitle: document.getElementById("victory-title"),
        victoryDesc: document.getElementById("victory-desc"),
        statScore: document.getElementById("stat-score"),
        statRescued: document.getElementById("stat-rescued"),
        statHearts: document.getElementById("stat-hearts"),
        statTime: document.getElementById("stat-time"),
        btnStart: document.getElementById("btn-start"),
        btnNext: document.getElementById("btn-next-level"),
        btnVictoryMenu: document.getElementById("btn-victory-menu"),
        btnRetry: document.getElementById("btn-retry"),
        btnGameOverMenu: document.getElementById("btn-gameover-menu"),
        levelChips: Array.from(document.querySelectorAll("[data-start-level]")),
        touchControls: document.getElementById("touch-controls"),
        touchLeft: document.getElementById("touch-left"),
        touchRight: document.getElementById("touch-right"),
        touchJump: document.getElementById("touch-jump"),
        touchFire: document.getElementById("touch-fire"),
        touchBomb: document.getElementById("touch-bomb"),
      };

      this.sound = new SoundEngine();
      this.shared = createSharedSprites();
      this.themeSprites = {
        luna: createThemeSprites(THEMES.luna),
        marte: createThemeSprites(THEMES.marte),
        hielo: createThemeSprites(THEMES.hielo),
        jupiter: createThemeSprites(THEMES.jupiter),
     pluton: createThemeSprites(THEMES.pluton),
      };

      // Estado global
      this.state = "title"; // title | playing | launching | levelComplete | victory | gameover
      this.selectedLevelIndex = 0;
      this.levelIndex = 0;
      this.level = null;
      this.theme = THEMES.luna;
      this.sprites = this.themeSprites.luna;

      this.elapsedTime = 0;
      this.levelTimer = 0;
      this.launchTimer = 0;
      this.lives = MAX_LIVES;
      this.score = 0;
      this.bombs = 3;
      this.weapon = "P";
      this.ammo = Infinity;
      this.fireCooldown = 0;
      this.muzzleTimer = 0;
      this.muzzleAngle = 0;
      this.recoilOffset = 0;
      this.jetpackSoundTimer = 0;
      this._appliedExtraLife = !!(window.PLAYER_GEAR && window.PLAYER_GEAR.extraLife);
      this._outfitCache = new Map();

      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.toastTimer = 0;

      this.cam = { x: 0, y: 0 };
      this.playerBullets = [];
      this.enemyBullets = [];
      this.grenades = [];
      this.pickups = [];
      this.explosions = [];
      this.particles = [];
      this.floatingTexts = [];
      this.bgStars = this.createBackdropStars(72);
      this.ambientMotes = this.createAmbientMotes(36);

      this.input = {
        left: false,
        right: false,
        down: false,
        jumpHeld: false,
        fireHeld: false,
        jumpPressedBuffer: 0,
      };
      this.activePointers = { left: new Set(), right: new Set(), jump: new Set(), fire: new Set(), bomb: new Set() };

      this.loadLevel(0, true);
      this.bindEvents();
      this.updateTouchVisibility();

      this.lastTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    }

    createBackdropStars(count) {
      const list = [];
      let seed = 2026;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < count; i++) {
        list.push({
          x: rand() * VIRTUAL_W,
          y: rand() * (VIRTUAL_H * 0.62),
          size: rand() > 0.8 ? 2 : 1,
          phase: rand() * Math.PI * 2,
          speed: 1.2 + rand() * 2.5,
          color: rand() > 0.72 ? "#ffd978" : rand() > 0.45 ? "#c9dcf7" : "#e3d6ff",
        });
      }
      return list;
    }

    createAmbientMotes(count) {
      const list = [];
      for (let i = 0; i < count; i++) {
        list.push({
          x: Math.random() * 1800,
          y: Math.random() * 240,
          phase: Math.random() * Math.PI * 2,
          speedX: 6 + Math.random() * 12,
          speedY: 16 + Math.random() * 20,
          ampY: 3 + Math.random() * 7,
          alt: Math.random() > 0.55,
        });
      }
      return list;
    }

    getGear() {
      return window.PLAYER_GEAR || (window.PLAYER_GEAR = {
        doubleJump: false,
        slowFall: false,
        extraLife: false,
        fastShot: false,
        outfitColor: null,
      });
    }

getGems() {
      return Number(localStorage.getItem("sl_gems") || 0);
    }

    addGems(amount) {
      const total = this.getGems() + amount;
      localStorage.setItem("sl_gems", String(total));
      return total;
    }

    buyOrEquipSkin(color, cost) {
      const unlocked = JSON.parse(localStorage.getItem("sl_skins") || '["#ffffff"]');
      const gear = this.getGear();
      if (unlocked.includes(color)) {
        gear.outfitColor = color;
        localStorage.setItem("sl_gear", JSON.stringify(gear));
        this.showToast("Skin equipada", 1.4);
        return true;
      }
      if (this.getGems() >= cost) {
        this.addGems(-cost);
        unlocked.push(color);
        localStorage.setItem("sl_skins", JSON.stringify(unlocked));
        gear.outfitColor = color;
        localStorage.setItem("sl_gear", JSON.stringify(gear));
        this.showToast("¡Skin desbloqueada y equipada!", 1.8);
        return true;
      }
      this.showToast(`Necesitas ${cost} gemas`, 1.4);
      return false;
    }
    getMaxLives() {
      return this.getGear().extraLife ? MAX_LIVES + 1 : MAX_LIVES;
    }

    syncGear() {
      const gear = this.getGear();
      const hasExtra = !!gear.extraLife;
      if (hasExtra && !this._appliedExtraLife) {
        this._appliedExtraLife = true;
        this.lives = Math.min(this.getMaxLives(), this.lives + 1);
        this.updateHUD();
        if (this.state === "playing") {
          this.addFloatingText(this.player.x + 5, this.player.y - 6, "+1 VIDA MAX", "#ff9db4");
        }
      } else if (!hasExtra && this._appliedExtraLife) {
        this._appliedExtraLife = false;
        this.lives = Math.min(this.getMaxLives(), this.lives);
        this.updateHUD();
      }
    }

    // Recolorea y cachea los sprites del gatito cuando window.PLAYER_GEAR.outfitColor tiene valor
    getTintedCatSprite(baseSprite, color) {
      if (!color) return baseSprite;
      let bucket = this._outfitCache.get(color);
      if (!bucket) {
        bucket = new Map();
        this._outfitCache.set(color, bucket);
      }
      if (bucket.has(baseSprite)) return bucket.get(baseSprite);

      const c = document.createElement("canvas");
      c.width = baseSprite.width;
      c.height = baseSprite.height;
      const g = c.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.drawImage(baseSprite, 0, 0);

      // Teñir solo el cuerpo/atuendo preservando el contorno oscuro y ojos
      const img = g.getImageData(0, 0, c.width, c.height);
      const data = img.data;
      const probe = document.createElement("canvas");
      probe.width = 1;
      probe.height = 1;
      const pg = probe.getContext("2d");
      pg.fillStyle = color;
      pg.fillRect(0, 0, 1, 1);
      const tc = pg.getImageData(0, 0, 1, 1).data;

      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const r = data[i];
        const gr = data[i + 1];
        const b = data[i + 2];
        // Detectar tonos morados/ciruela del pelaje (f, d, l) y collarín (c) sin tocar ojos dorados ni pecho blanco
        const isFur = (r >= 30 && r <= 105 && gr >= 22 && gr <= 85 && b >= 48 && b <= 145 && b > gr + 12);
        const isCollar = (r > 180 && gr < 100 && b > 85 && b < 140);
        if (isFur) {
          const lum = (r + gr + b) / (3 * 72);
          data[i] = Math.min(255, Math.round(tc[0] * lum * 0.92));
          data[i + 1] = Math.min(255, Math.round(tc[1] * lum * 0.92));
          data[i + 2] = Math.min(255, Math.round(tc[2] * lum * 0.92));
        } else if (isCollar) {
          data[i] = Math.min(255, Math.round(tc[0] * 1.1));
          data[i + 1] = Math.min(255, Math.round(tc[1] * 1.1));
          data[i + 2] = Math.min(255, Math.round(tc[2] * 1.1));
        }
      }
      g.putImageData(img, 0, 0);
      bucket.set(baseSprite, c);
      return c;
    }

    /* ----------------------------------------------------------------------
       CARGA DE PLANETA / NIVEL
       ---------------------------------------------------------------------- */
    loadLevel(index, keepTitle = false, carryProgress = false) {
      this.levelIndex = index;
      const def = PLANETS[index] || generateInfinitePlanet(index + 1);
      this.crystalUsed = false;
      // Paleta aleatoria garantizada para cada mundo nuevo o refresh
      const palettes = [
        { hue: 0, sat: 1.0, bright: 1.0, label: "Original" },
        { hue: 95, sat: 1.2, bright: 1.05, label: "Esmeralda" },
        { hue: 175, sat: 1.25, bright: 1.1, label: "Hielo" },
        { hue: 215, sat: 1.3, bright: 1.0, label: "Zafiro" },
        { hue: 290, sat: 1.25, bright: 1.08, label: "Neón" },
        { hue: 335, sat: 1.3, bright: 1.02, label: "Carmesí" },
        { hue: 42, sat: 1.2, bright: 1.08, label: "Dorado" },
        { hue: 140, sat: 0.9, bright: 0.92, label: "Bosque" },
      ];
      const pal = palettes[Math.floor(Math.random() * palettes.length)];
      this.canvas.style.filter = `hue-rotate(${pal.hue}deg) saturate(${pal.sat}) brightness(${pal.bright})`;
      this.worldStyle = pal.label;
      const bgStyles = ["city", "spaceships", "meteors", "forest"];
      this.bgStyle = bgStyles[Math.floor(Math.random() * bgStyles.length)];
      this.theme = THEMES[def.theme];
      this.sprites = this.themeSprites[def.theme];
      this._appliedExtraLife = !!this.getGear().extraLife;

      if (!carryProgress) {
        this.score = 0;
        this.lives = this.getMaxLives();
        this.weapon = "P";
        this.ammo = Infinity;
        this.bombs = 3;
        this.starsCollected = 0;
        this.allies = [];
        this.updateHUD();
      } else {
        this.bombs = Math.min(MAX_BOMBS, Math.max(3, this.bombs));
      }

      this.level = {
        id: def.id,
        shortName: def.shortName,
        name: def.name,
        width: def.cols * TILE,
        height: def.rows * TILE,
        ship: { x: def.ship.col * TILE, y: def.ship.row * TILE, w: 32, h: 48, liftY: 0 },
        solids: def.solids.map((s) => ({
          x: s.x * TILE, y: s.y * TILE, w: s.w * TILE, h: s.h * TILE, oneWay: !!s.oneWay, kind: s.kind || "wood",
        })),
        movingPlatforms: def.movingPlatforms.map((mp) => ({
          axis: mp.axis, kind: mp.kind, w: mp.wTiles * TILE, h: 8,
          minX: (mp.colStart ?? mp.col) * TILE, maxX: (mp.colEnd ?? mp.col) * TILE,
          minY: (mp.rowStart ?? mp.row) * TILE, maxY: (mp.rowEnd ?? mp.row) * TILE,
          x: (mp.colStart ?? mp.col) * TILE, y: (mp.row ?? mp.rowEnd) * TILE,
          vx: 0, vy: 0, speed: mp.speed, dir: 1,
        })),
        hazards: def.hazards.map((h) => ({ x: h.col * TILE, y: h.row * TILE, w: TILE, h: TILE })),
        mushrooms: def.mushrooms.map((m) => ({ x: m.col * TILE, y: m.row * TILE, w: TILE, h: TILE, squash: 0 })),
        stars: def.stars.map((st, i) => ({ x: st.col * TILE, y: st.row * TILE, baseY: st.row * TILE, collected: false, phase: i * 0.85 })),
        crates: def.crates.map((cr) => ({ x: cr.col * TILE, y: cr.row * TILE, w: TILE, h: TILE, drop: cr.drop, broken: false })),
        prisoners: def.prisoners.map((pr, i) => ({
          id: i, x: pr.col * TILE, y: pr.row * TILE, w: 16, h: 16,
          reward: pr.reward, freed: false, celebrateTimer: 0, runDir: 1, gone: false, cageHp: 2, flashTimer: 0,
        })),
        checkpoints: def.checkpoints.map((cp) => ({ x: cp.col * TILE, y: cp.row * TILE, activated: false })),
        enemies: def.enemies.map((en) => ({
          type: en.type, x: en.col * TILE, y: en.row * TILE,
          w: en.type === "bot" ? 14 : 14, h: en.type === "bot" ? 14 : en.type === "drone" ? 11 : 12,
          minX: en.minCol * TILE, maxX: en.maxCol * TILE, baseY: (en.baseRow ?? en.row) * TILE,
          speed: en.speed, dir: 1, alive: true, phase: Math.random() * Math.PI * 2,
          hp: en.type === "bot" ? 2 : 1, flashTimer: 0,
          fireRate: en.fireRate ?? 2.4, fireTimer: 0.9 + Math.random() * 1.1,
        })),
        props: def.props.map((p) => ({ ...p, x: p.col * TILE, y: p.row * TILE })),
      };

      this.respawnPoint = { x: def.spawn.col * TILE, y: def.spawn.row * TILE };
      this.player = {
        x: this.respawnPoint.x, y: this.respawnPoint.y, w: 10, h: 14,
        vx: 0, vy: 0, facing: 1, onGround: false, coyoteTimer: 0,
        invulnTimer: 0, animTimer: 0, squashX: 1, squashY: 1, standingPlatform: null, hidden: false,
        airJumpsUsed: 0,
        jetpackFuel: 0,
        jetpackMaxFuel: 100,
        jetpackActive: false,
        big: false,
        bigTimer: 0,
        bigScale: 1,
      };

      this.levelTimer = 0;
      this.launchTimer = 0;
      this.fireCooldown = 0;
      this.muzzleTimer = 0;
      this.muzzleAngle = 0;
      this.recoilOffset = 0;
      this.playerBullets = [];
      this.enemyBullets = [];
      this.grenades = [];
      this.pickups = [];
      // Cápsulas fijas de Jetpack y setas/pociones de crecimiento en el planeta
      if (Array.isArray(def.powerups)) {
        for (const pw of def.powerups) {
          this.pickups.push({
            x: pw.col * TILE + 8,
            y: pw.row * TILE + 8,
            vx: 0,
            vy: 0,
            type: pw.type,
            life: 9999,
            anchored: true,
          });
        }
      }
      this.explosions = [];
      this.particles = [];
      this.floatingTexts = [];
      this.cam.x = 0;
      this.cam.y = Math.max(0, this.level.height - VIRTUAL_H);
      this.updateHUD();

      if (!keepTitle) {
        this.state = "playing";
        this.hideOverlays();
        this.ui.hud.classList.remove("is-hidden");
        const iceNote = this.theme.slippery ? " · ¡Suelo resbaladizo!" : "";
        this.showToast(`Planeta ${def.id}: ${def.name}${iceNote}`, 2.6);
      }
    }

    respawnPlayer() {
      this.player.x = this.respawnPoint.x;
      this.player.y = this.respawnPoint.y;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.onGround = false;
      this.player.coyoteTimer = 0;
      this.player.invulnTimer = PHYSICS.invulnTime;
      this.player.standingPlatform = null;
      this.spawnBurst(this.player.x + 5, this.player.y + 7, "#c9dcf7", 12, 55);
    }

    /* ----------------------------------------------------------------------
       EVENTOS DE TECLADO, TÁCTILES Y UI
       ---------------------------------------------------------------------- */
    bindEvents() {
      this.ui.btnStart.addEventListener("click", () => {
        this.sound.unlock();
        const randomPlanet = Math.floor(Math.random() * (PLANETS.length + 5));
        this.loadLevel(randomPlanet, false, false);
      });
      // --- Tienda de Skins con Gemas ---
      const shopPanel = document.getElementById("sl-shop-panel");
      const gemsLabel = document.getElementById("sl-shop-gems");
      document.getElementById("btn-open-shop")?.addEventListener("click", () => {
        if (gemsLabel) gemsLabel.textContent = `Gemas: ${this.getGems()} 💎`;
        if (shopPanel) shopPanel.style.display = "flex";
      });
      document.getElementById("btn-close-shop")?.addEventListener("click", () => {
        if (shopPanel) shopPanel.style.display = "none";
      });
      document.querySelectorAll(".sl-skin-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const color = btn.dataset.color;
          const cost = Number(btn.dataset.cost || 0);
          this.buyOrEquipSkin(color, cost);
          if (gemsLabel) gemsLabel.textContent = `Gemas: ${this.getGems()} 💎`;
        });
      });

      // --- Multijugador Online con código (PeerJS) ---
      const coopPanel = document.getElementById("sl-coop-panel");
      const coopStatus = document.getElementById("sl-coop-status");
      const coopInput = document.getElementById("sl-coop-code");
      document.getElementById("btn-open-coop")?.addEventListener("click", () => {
        if (coopPanel) coopPanel.style.display = "flex";
      });
      document.getElementById("btn-close-coop")?.addEventListener("click", () => {
        if (coopPanel) coopPanel.style.display = "none";
      });
      const setupConn = (conn) => {
        this.coopConn = conn;
        conn.on("open", () => {
          if (coopStatus) coopStatus.textContent = "✅ ¡Conectado con tu amigo!";
          this.showToast("🌐 ¡Amigo conectado!", 2.0);
        });
        conn.on("data", (data) => {
          if (data && typeof data.x === "number") {
            this.remotePlayer = data;
          }
        });
      };
      document.getElementById("btn-host-coop")?.addEventListener("click", () => {
        if (typeof Peer === "undefined") {
          if (coopStatus) coopStatus.textContent = "Recarga la página para cargar PeerJS";
          return;
        }
        const roomCode = "LUNA-" + Math.floor(100 + Math.random() * 900);
        if (coopStatus) coopStatus.textContent = `Tu código: ${roomCode} (compártelo)`;
        this.peer = new Peer(roomCode);
        this.peer.on("connection", setupConn);
      });
      document.getElementById("btn-join-coop")?.addEventListener("click", () => {
        const code = (coopInput?.value || "").trim().toUpperCase();
        if (!code || typeof Peer === "undefined") return;
        if (coopStatus) coopStatus.textContent = `Conectando a ${code}...`;
        this.peer = new Peer();
        this.peer.on("open", () => {
          const conn = this.peer.connect(code);
          setupConn(conn);
        });
      });

      this.ui.levelChips.forEach((chip) => {
        chip.addEventListener("click", () => {
          this.sound.unlock();
          this.selectedLevelIndex = Number(chip.dataset.startLevel) || 0;
          this.ui.levelChips.forEach((c) => c.classList.toggle("is-selected", c === chip));
          this.loadLevel(this.selectedLevelIndex, true, false);
        });
      });

      this.ui.btnNext.addEventListener("click", () => {
        this.sound.unlock();
        this.loadLevel(this.levelIndex + 1, false, true);
      });

      this.ui.btnVictoryMenu.addEventListener("click", () => this.goToTitle());
      this.ui.btnGameOverMenu.addEventListener("click", () => this.goToTitle());

      this.ui.btnRetry.addEventListener("click", () => {
        this.sound.unlock();
        this.loadLevel(0, false, false);
      });

      this.ui.btnRestart.addEventListener("click", () => {
        this.sound.unlock();
       if (this.state === "gameover" && (code === "Enter" || code === "Space")) {
          this.loadLevel(0, false, false);
          return;
        }
      });

      this.ui.btnMute.addEventListener("click", () => {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        this.ui.btnMute.classList.toggle("is-muted", muted);
        this.ui.muteIcon.textContent = muted ? "×" : "♪";
      });

      window.addEventListener("keydown", (e) => {
        const code = e.code;
        const key = (e.key || "").toLowerCase();
        if ((code === "KeyP" || code === "Escape") && !e.repeat) {
          if (this.state === "playing") {
            this.state = "paused";
            this.showToast("⏸ PAUSA — Pulsa P o Esc para seguir", 999);
          } else if (this.state === "paused") {
            this.state = "playing";
            this.showToast("¡A seguir!", 1.0);
          }
          return;
        }
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
          e.preventDefault();
        }
        this.sound.unlock();

        if (code === "KeyM" || key === "m") {
          const muted = this.sound.toggleMute();
          this.ui.btnMute.classList.toggle("is-muted", muted);
          this.ui.muteIcon.textContent = muted ? "×" : "♪";
          return;
        }
        if ((code === "KeyR" || key === "r") && (this.state === "playing" || this.state === "gameover")) {
          this.loadLevel(this.levelIndex, false, false);
          return;
        }
        if (this.state === "title" && (code === "Enter" || code === "Space")) {
          this.loadLevel(this.selectedLevelIndex, false, false);
          return;
        }
        if (this.state === "gameover" && (code === "Enter" || code === "Space")) {
          this.loadLevel(this.levelIndex, false, false);
          return;
        }
        if ((this.state === "levelComplete" || this.state === "victory") && (code === "Enter" || code === "Space")) {
          this.ui.btnNext.click();
          return;
        }

        if (code === "KeyA" || key === "a") this.input.left = true;
        if (code === "KeyD" || key === "d") this.input.right = true;
        if (code === "KeyS" || key === "s") this.input.down = true;
        if ((code === "Space" || code === "KeyW" || key === "w") && !e.repeat) {
          this.input.jumpHeld = true;
          this.input.jumpPressedBuffer = PHYSICS.jumpBuffer;
        }
        // Disparo con las flechas del teclado (además de J, Z, F)
        if (code === "ArrowRight") {
          this.player.facing = 1;
          this.input.fireHeld = true;
          if (this.state === "playing") this.tryShoot();
        }
        if (code === "ArrowLeft") {
          this.player.facing = -1;
          this.input.fireHeld = true;
          if (this.state === "playing") this.tryShoot();
        }
        if (code === "ArrowDown") {
          this.input.down = true;
          this.input.fireHeld = true;
          if (this.state === "playing") this.tryShoot();
        }
        if (code === "ArrowUp") {
          this.input.fireHeld = true;
          if (this.state === "playing") this.tryShoot();
        }
        if (code === "KeyJ" || code === "KeyZ" || code === "KeyF" || key === "j" || key === "z" || key === "f") {
          e.preventDefault();
          this.input.fireHeld = true;
          if (this.state === "playing") this.tryShoot();
        }
        if ((code === "KeyK" || code === "KeyX" || key === "k" || key === "x") && !e.repeat && this.state === "playing") {
          this.throwGrenade();
        }
      }, { passive: false });

      window.addEventListener("keyup", (e) => {
        const code = e.code;
        const key = (e.key || "").toLowerCase();
        if (code === "KeyA" || key === "a") this.input.left = false;
        if (code === "KeyD" || key === "d") this.input.right = false;
        if (code === "KeyS" || key === "s") this.input.down = false;
        if (code === "Space" || code === "KeyW" || key === "w") {
          this.input.jumpHeld = false;
          if (this.state === "playing" && !this.player.jetpackActive && this.player.vy < -65) {
            this.player.vy *= PHYSICS.jumpCutMultiplier;
          }
        }
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(code)) {
          if (code === "ArrowDown") this.input.down = false;
          this.input.fireHeld = false;
        }
        if (code === "KeyJ" || code === "KeyZ" || code === "KeyF" || key === "j" || key === "z" || key === "f") {
          this.input.fireHeld = false;
        }
      });

      const bindTouch = (el, key) => {
        if (!el) return;
        const press = (e) => {
          e.preventDefault();
          this.sound.unlock();
          this.activePointers[key].add(e.pointerId);
          el.classList.add("is-pressed");
          try { el.setPointerCapture?.(e.pointerId); } catch (_) {}
          if (key === "jump") {
            this.input.jumpHeld = true;
            this.input.jumpPressedBuffer = PHYSICS.jumpBuffer;
          } else if (key === "fire") {
            this.input.fireHeld = true;
            if (this.state === "playing") this.tryShoot();
          } else if (key === "bomb") {
            if (this.state === "playing") this.throwGrenade();
          } else {
            this.input[key] = true;
          }
        };
        const release = (e) => {
          this.activePointers[key].delete(e.pointerId);
          if (this.activePointers[key].size === 0) {
            el.classList.remove("is-pressed");
            if (key === "jump") {
              this.input.jumpHeld = false;
              if (this.state === "playing" && !this.player.jetpackActive && this.player.vy < -65) {
                this.player.vy *= PHYSICS.jumpCutMultiplier;
              }
            } else if (key === "fire") {
              this.input.fireHeld = false;
            } else if (key !== "bomb") {
              this.input[key] = false;
            }
          }
        };
        el.addEventListener("pointerdown", press);
        el.addEventListener("pointerup", release);
        el.addEventListener("pointercancel", release);
        el.addEventListener("pointerleave", release);
      };

      bindTouch(this.ui.touchLeft, "left");
      bindTouch(this.ui.touchRight, "right");
      bindTouch(this.ui.touchJump, "jump");
      bindTouch(this.ui.touchFire, "fire");
      bindTouch(this.ui.touchBomb, "bomb");

      window.addEventListener("blur", () => {
        this.input.left = false;
        this.input.right = false;
        this.input.down = false;
        this.input.jumpHeld = false;
        this.input.fireHeld = false;
        Object.values(this.activePointers).forEach((s) => s.clear());
        [this.ui.touchLeft, this.ui.touchRight, this.ui.touchJump, this.ui.touchFire, this.ui.touchBomb]
          .forEach((b) => b.classList.remove("is-pressed"));
      });

      window.addEventListener("resize", () => this.updateTouchVisibility());
    }

    updateTouchVisibility() {
      const isTouch = window.matchMedia("(pointer: coarse)").matches || window.innerWidth <= 820;
      this.ui.touchControls.classList.toggle("is-hidden", !(isTouch && this.state === "playing"));
    }

    goToTitle() {
      this.state = "title";
      this.hideOverlays();
      this.ui.hud.classList.add("is-hidden");
      this.ui.screenTitle.classList.remove("is-hidden");
      this.loadLevel(this.selectedLevelIndex, true, false);
      this.updateTouchVisibility();
    }

    hideOverlays() {
      this.ui.screenTitle.classList.add("is-hidden");
      this.ui.screenVictory.classList.add("is-hidden");
      this.ui.screenGameOver.classList.add("is-hidden");
      this.updateTouchVisibility();
    }

    showToast(text, duration = 2.0) {
      this.ui.toast.textContent = text;
      this.ui.toast.classList.add("is-visible");
      this.toastTimer = duration;
    }

    updateHUD() {
      if (!this.level) return;
      this.ui.hearts.innerHTML = "";
      const maxL = this.getMaxLives();
      for (let i = 0; i < maxL; i++) {
        const span = document.createElement("span");
        span.className = "heart-icon" + (i >= this.lives ? " is-empty" : "");
        this.ui.hearts.appendChild(span);
      }
      this.ui.weaponBox.className = `hud-pill hud-weapon is-weapon-${this.weapon}`;
      this.ui.weaponBadge.textContent = this.weapon;
      this.ui.ammoText.textContent = this.weapon === "P" ? "∞" : String(this.ammo);
      this.ui.bombText.textContent = String(this.bombs);
      this.ui.planet.textContent = this.level.shortName;
      this.ui.scoreText.textContent = String(this.score);

      const freed = this.level.prisoners.filter((p) => p.freed).length;
      const total = this.level.prisoners.length;
      this.ui.rescuedText.textContent = `${freed}/${total}`;
      this.ui.rescuedBox.classList.toggle("is-complete", freed === total);
    }

    /* ----------------------------------------------------------------------
       ARMAS, DISPARO Y GRANADAS (ESTILO METAL SLUG)
       ---------------------------------------------------------------------- */
    tryShoot() {
      if (this.fireCooldown > 0 || this.state !== "playing") return;
      const p = this.player;
      const w = WEAPONS[this.weapon];
      const gear = this.getGear();

      // fastShot de PLAYER_GEAR aumenta cadencia y velocidad del proyectil
      const cdMult = gear.fastShot ? 0.55 : 1;
      const spdMult = gear.fastShot ? 1.2 : 1;
      const speed = w.speed * spdMult;

      this.fireCooldown = w.cooldown * cdMult;
      this.muzzleTimer = 0.11;
      this.recoilOffset = 2.6;
      this.sound.shoot(this.weapon);

      const airborneJet = p.jetpackFuel > 0 && !p.onGround;
      const shootDown = airborneJet && this.input.down;
      const spawnX = shootDown ? p.x + p.w / 2 : p.x + p.w / 2 + p.facing * (6 * p.bigScale);
      const spawnY = shootDown ? p.y + p.h : p.y + p.h * 0.48;
      this.muzzleAngle = shootDown ? Math.PI / 2 : 0;

      const pushBolt = (vx, vy, r = 3) => {
        this.playerBullets.push({
          x: spawnX,
          y: spawnY,
          prevX: spawnX,
          prevY: spawnY,
          vx,
          vy,
          r,
          life: 0.9,
          color: w.color,
          core: w.core,
          dmg: 1,
        });
      };

      if (shootDown) {
        // Disparo recto hacia abajo al volar con Jetpack
        if (this.weapon === "S") {
          [-0.25, 0, 0.25].forEach((ang) => pushBolt(Math.sin(ang) * speed, Math.cos(ang) * speed, 3.2));
        } else {
          pushBolt(0, speed, 3);
        }
      } else if (this.weapon === "S") {
        // Escopeta / Spread: 3 proyectiles en abanico
        [-0.2, 0, 0.2].forEach((ang) => pushBolt(Math.cos(ang) * speed * p.facing, Math.sin(ang) * speed, 3.2));
      } else if (this.weapon === "H") {
        // Láser Rápido: leve dispersión vertical
        const jitterY = (Math.random() - 0.5) * 18;
        pushBolt(speed * p.facing, jitterY, 3);
      } else {
        // Pistola láser base infinita
        pushBolt(speed * p.facing, 0, 3);
      }

      // Bonus estilo Metal Slug: si dispara en el aire con Jetpack activo, añade tiro diagonal abajo-adelante
      if (airborneJet && !shootDown && p.jetpackActive) {
        const ang = 0.62;
        pushBolt(Math.cos(ang) * speed * p.facing, Math.sin(ang) * speed, 2.8);
      }

      if (this.weapon !== "P") {
        this.ammo -= 1;
        if (this.ammo <= 0) {
          this.weapon = "P";
          this.ammo = Infinity;
          this.showToast("¡Sin munición! Pistola láser", 1.5);
        }
        this.updateHUD();
      }
    }

    throwGrenade() {
      if (this.bombs <= 0 || this.state !== "playing") return;
      this.bombs -= 1;
      this.updateHUD();
      this.sound.grenadeThrow();
      const p = this.player;
      this.grenades.push({
        x: p.x + p.w / 2 + p.facing * 5,
        y: p.y + 4,
        vx: p.facing * 125 + p.vx * 0.35,
        vy: -175,
        fuse: 0.95,
      });
    }

    equipWeapon(code) {
      if (code === "jetpack") {
        this.player.jetpackFuel = this.player.jetpackMaxFuel;
        this.sound.powerup();
        this.spawnBurst(this.player.x + 5, this.player.y + 7, "#4cc9f0", 14, 65);
        this.addFloatingText(this.player.x + 5, this.player.y - 6, "¡JETPACK!", "#7ff0ff");
        this.showToast("Jetpack activo: mantén Salto en el aire", 2.4);
        return;
      }
      if (code === "grow") {
        const p = this.player;
        const bottom = p.y + p.h;
        p.big = true;
        p.bigTimer = 20.0;
        p.h = 19;
        p.y = bottom - p.h;
        p.squashX = 1.18;
        p.squashY = 1.25;
        this.sound.powerup();
        this.spawnBurst(p.x + 5, p.y + 9, "#ff8fab", 14, 62);
        this.addFloatingText(p.x + 5, p.y - 6, "¡GIGANTE!", "#ffd978");
        this.showToast("¡Seta gigante! Resistes +1 golpe", 2.2);
        return;
      }
      if (code === "G") {
        this.bombs = Math.min(MAX_BOMBS, this.bombs + 3);
        this.sound.weaponPickup();
        this.addFloatingText(this.player.x + 5, this.player.y - 4, "+3 GRANADAS", "#ffd3b5");
        this.updateHUD();
        return;
      }
      if (code === "medkit") {
        if (this.lives < this.getMaxLives()) {
          this.lives += 1;
          this.addFloatingText(this.player.x + 5, this.player.y - 4, "+1 VIDA", "#ff9db4");
        } else {
          this.score += 250;
          this.addFloatingText(this.player.x + 5, this.player.y - 4, "+250 PTS", "#ffd978");
        }
        this.sound.medkit();
        this.updateHUD();
        return;
      }
      const w = WEAPONS[code];
      if (!w) return;
      this.weapon = code;
      this.ammo = w.defaultAmmo;
      this.sound.weaponPickup();
      this.addFloatingText(this.player.x + 5, this.player.y - 5, w.name.toUpperCase(), code === "H" ? "#ffd978" : "#7ff0ff");
      this.showToast(`¡Arma obtenida: ${w.name}!`, 1.8);
      this.updateHUD();
    }

    spawnPickup(x, y, type) {
      this.pickups.push({ x, y, vx: (Math.random() - 0.5) * 40, vy: -145, type, life: 16 });
    }

    /* ----------------------------------------------------------------------
       BUCLE PRINCIPAL
       ---------------------------------------------------------------------- */
    loop(now) {
      const dt = Math.min(MAX_DT, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.update(dt);
      this.render();
      requestAnimationFrame((t) => this.loop(t));
      if (this.coopConn && this.coopConn.open && this.player) {
        this.coopConn.send({
          x: this.player.x,
          y: this.player.y,
          facing: this.player.facing,
          color: this.getGear().outfitColor || "#7ff0ff",
        });
      }
    }

    update(dt) {
      if (this.state === "paused") return;
      this.elapsedTime += dt;
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) this.ui.toast.classList.remove("is-visible");
      }
      if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      if (this.muzzleTimer > 0) this.muzzleTimer = Math.max(0, this.muzzleTimer - dt);
      if (this.recoilOffset > 0) this.recoilOffset = Math.max(0, this.recoilOffset - dt * 18);

      // Partículas ambientales por planeta
      for (const m of this.ambientMotes) {
        if (this.theme.key === "hielo") {
          m.y += m.speedY * dt;
          m.x += Math.sin(this.elapsedTime * 1.5 + m.phase) * 14 * dt;
          if (m.y > this.level.height + 10) { m.y = -10; m.x = Math.random() * this.level.width; }
        } else {
          m.x += m.speedX * dt;
          if (m.x > this.level.width + 50) m.x = -30;
        }
      }

      this.updateParticles(dt);
      this.updateExplosions(dt);
      this.updateFloatingTexts(dt);

      if (this.state === "launching") {
        this.launchTimer += dt;
        const ship = this.level.ship;
        ship.liftY -= (65 + this.launchTimer * 240) * dt;
        if (Math.random() < 0.8) {
          this.spawnBurst(ship.x + 16, ship.y + ship.liftY + ship.h - 2, "#ffd978", 2, 42);
        }
        if (this.launchTimer >= 1.45) {
          this.showVictoryOverlay();
        }
        return;
      }

      if (this.state !== "playing") {
        this.player.animTimer += dt;
        this.updateMovingPlatforms(dt);
        this.updateEnemies(dt);
        return;
      }

      this.levelTimer += dt;
      if (this.input.fireHeld && this.weapon === "H") this.tryShoot();

      this.updateMovingPlatforms(dt);
      this.updatePlayer(dt);
      this.updateProjectiles(dt);
      this.updateGrenades(dt);
      this.updateEnemies(dt);
      this.updatePrisoners(dt);
      this.updatePickups(dt);
      this.updateWorldObjects(dt);
      this.updateCamera(dt);
    }

    updateMovingPlatforms(dt) {
      for (const mp of this.level.movingPlatforms) {
        const prevX = mp.x;
        const prevY = mp.y;
        if (mp.axis === "x") {
          mp.x += mp.dir * mp.speed * dt;
          if (mp.x <= mp.minX) { mp.x = mp.minX; mp.dir = 1; }
          else if (mp.x >= mp.maxX) { mp.x = mp.maxX; mp.dir = -1; }
        } else {
          mp.y += mp.dir * mp.speed * dt;
          if (mp.y <= mp.minY) { mp.y = mp.minY; mp.dir = 1; }
          else if (mp.y >= mp.maxY) { mp.y = mp.maxY; mp.dir = -1; }
        }
        mp.vx = (mp.x - prevX) / dt;
        mp.vy = (mp.y - prevY) / dt;
      }
    }

    updatePlayer(dt) {
      const p = this.player;
      p.animTimer += dt;
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (this.input.jumpPressedBuffer > 0) this.input.jumpPressedBuffer = Math.max(0, this.input.jumpPressedBuffer - dt);

      p.squashX += (1 - p.squashX) * Math.min(1, dt * 14);
      p.squashY += (1 - p.squashY) * Math.min(1, dt * 14);

      if (p.onGround && p.standingPlatform) {
        p.x += p.standingPlatform.vx * dt;
        p.y += p.standingPlatform.vy * dt;
      }

      const moveDir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      const accel = p.onGround ? (this.theme.slippery ? PHYSICS.accelIce : PHYSICS.accelGround) : PHYSICS.accelAir;
      const decel = p.onGround ? (this.theme.slippery ? PHYSICS.decelIce : PHYSICS.decelGround) : PHYSICS.decelAir;

      if (moveDir !== 0) {
        p.vx += moveDir * accel * dt;
        if (Math.abs(p.vx) > PHYSICS.maxSpeed) p.vx = Math.sign(p.vx) * PHYSICS.maxSpeed;
        p.facing = moveDir;
      } else {
        if (Math.abs(p.vx) <= decel * dt) p.vx = 0;
        else p.vx -= Math.sign(p.vx) * decel * dt;
      }

      if (p.onGround) p.coyoteTimer = PHYSICS.coyoteTime;
      else p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);

      if (this.input.jumpPressedBuffer > 0 && p.coyoteTimer > 0) {
        p.vy = PHYSICS.jumpVel;
        p.onGround = false;
        p.coyoteTimer = 0;
        p.standingPlatform = null;
        this.input.jumpPressedBuffer = 0;
        p.squashX = 0.8;
        p.squashY = 1.24;
        this.sound.jump();
        this.spawnBurst(p.x + p.w / 2, p.y + p.h, this.theme.ambientAlt, 5, 34);
      }

      // Resetear saltos en el aire al tocar el suelo
      if (p.onGround) {
        p.airJumpsUsed = 0;
        p.jetpackActive = false;
      }

      // Doble salto (si está activo en PLAYER_GEAR)
      const gear = this.getGear();
      if (this.input.jumpPressedBuffer > 0 && !p.onGround && gear.doubleJump && p.airJumpsUsed < 1) {
        p.vy = PHYSICS.jumpVel * 0.92;
        p.airJumpsUsed = 1;
        this.input.jumpPressedBuffer = 0;
        p.squashX = 0.82;
        p.squashY = 1.22;
        this.sound.jump();
        this.spawnBurst(p.x + p.w / 2, p.y + p.h, "#b8f2ff", 6, 38);
      }

      // Temporizador de seta gigante
      if (p.big) {
        p.bigTimer -= dt;
        p.bigScale += (1.35 - p.bigScale) * Math.min(1, dt * 10);
        if (p.bigTimer <= 0) {
          const bottom = p.y + p.h;
          p.big = false;
          p.h = 14;
          p.y = bottom - p.h;
          this.sound.shrink();
        }
      } else {
        p.bigScale += (1 - p.bigScale) * Math.min(1, dt * 10);
      }

      // Jetpack: mantener Salto en el aire con combustible
      p.jetpackActive = false;
      if (p.jetpackFuel > 0 && !p.onGround && this.input.jumpHeld) {
        p.jetpackActive = true;
        p.jetpackFuel = Math.max(0, p.jetpackFuel - dt * 26);
        p.vy = Math.max(-185, p.vy - 920 * dt);
        if (this.jetpackSoundTimer <= 0) {
          this.sound.jetpack();
          this.jetpackSoundTimer = 0.08;
        } else {
          this.jetpackSoundTimer -= dt;
        }
        this.spawnBurst(p.x + p.w / 2, p.y + p.h, "#ff9238", 2, 28);
      }

      // Gravedad normal o caída lenta (slowFall de PLAYER_GEAR)
      const grav = p.vy < 0 ? PHYSICS.gravityUp : (gear.slowFall ? PHYSICS.gravityFall * 0.48 : PHYSICS.gravityFall);
      const maxFall = gear.slowFall ? 140 : PHYSICS.maxFall;
      p.vy = Math.min(maxFall, p.vy + grav * dt);
      p.x += p.vx * dt;
      if (p.x < 0) { p.x = 0; p.vx = 0; }
      else if (p.x + p.w > this.level.width) { p.x = this.level.width - p.w; p.vx = 0; }
      for (const s of this.level.solids) {
        if (s.oneWay) continue;
        if (this.rectsOverlap(p, s)) {
          if (p.vx > 0) p.x = s.x - p.w;
          else if (p.vx < 0) p.x = s.x + s.w;
          p.vx = 0;
        }
      }

      const prevBottom = p.y + p.h;
      const wasOnGround = p.onGround;
      p.y += p.vy * dt;
      p.onGround = false;
      p.standingPlatform = null;

      for (const s of this.level.solids) {
        if (!this.rectsOverlap(p, s)) continue;
        if (s.oneWay) {
          if (p.vy >= 0 && prevBottom <= s.y + 6) {
            p.y = s.y - p.h; p.vy = 0; p.onGround = true;
          }
        } else {
          if (p.vy >= 0) { p.y = s.y - p.h; p.vy = 0; p.onGround = true; }
          else if (p.vy < 0) { p.y = s.y + s.h; p.vy = 0; }
        }
      }

      for (const mp of this.level.movingPlatforms) {
        if (p.x + p.w <= mp.x || p.x >= mp.x + mp.w) continue;
        if (p.vy >= 0 && prevBottom <= mp.y + 8 && p.y + p.h >= mp.y) {
          p.y = mp.y - p.h; p.vy = 0; p.onGround = true; p.standingPlatform = mp;
        }
      }

      if (!wasOnGround && p.onGround) {
        p.squashX = 1.2; p.squashY = 0.82;
        this.spawnBurst(p.x + p.w / 2, p.y + p.h, this.theme.topHi, 4, 24);
      }

      if (p.y > this.level.height + 28) {
        this.damagePlayer(true);
      }
    }

    updateProjectiles(dt) {
      // Balas del jugador
      for (let i = this.playerBullets.length - 1; i >= 0; i--) {
        const b = this.playerBullets[i];
        b.life -= dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        let remove = b.life <= 0;

        // Colisión con terreno sólido
        if (!remove) {
          for (const s of this.level.solids) {
            if (!s.oneWay && b.x > s.x && b.x < s.x + s.w && b.y > s.y && b.y < s.y + s.h) {
              this.spawnBurst(b.x, b.y, b.color, 4, 40);
              remove = true;
              break;
            }
          }
        }

        // Colisión con cajas de suministros
        if (!remove) {
          for (const cr of this.level.crates) {
            if (cr.broken) continue;
            if (b.x > cr.x && b.x < cr.x + cr.w && b.y > cr.y && b.y < cr.y + cr.h) {
              this.breakCrate(cr);
              remove = true;
              break;
            }
          }
        }

        // Colisión con jaulas de prisioneros
        if (!remove) {
          for (const pr of this.level.prisoners) {
            if (pr.freed) continue;
            if (b.x > pr.x - 1 && b.x < pr.x + pr.w + 1 && b.y > pr.y - 2 && b.y < pr.y + pr.h) {
              pr.cageHp -= b.dmg;
              pr.flashTimer = 0.1;
              this.spawnBurst(b.x, b.y, "#7ff0ff", 6, 48);
              if (pr.cageHp <= 0) this.rescuePrisoner(pr);
              remove = true;
              break;
            }
          }
        }

        // Colisión con alienígenas
        if (!remove) {
          for (const en of this.level.enemies) {
            if (!en.alive) continue;
            if (b.x + b.r > en.x && b.x - b.r < en.x + en.w && b.y + b.r > en.y && b.y - b.r < en.y + en.h) {
              this.hitEnemy(en, b.dmg);
              this.spawnBurst(b.x, b.y, b.color, 5, 48);
              remove = true;
              break;
            }
          }
        }

        if (remove) this.playerBullets.splice(i, 1);
      }

      // Proyectiles enemigos lentos
      const p = this.player;
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const eb = this.enemyBullets[i];
        eb.life -= dt;
        eb.x += eb.vx * dt;
        eb.y += eb.vy * dt;
        let remove = eb.life <= 0;

        if (!remove) {
          for (const s of this.level.solids) {
            if (!s.oneWay && eb.x > s.x && eb.x < s.x + s.w && eb.y > s.y && eb.y < s.y + s.h) {
              this.spawnBurst(eb.x, eb.y, eb.color, 4, 30);
              remove = true;
              break;
            }
          }
        }

        if (!remove && p.invulnTimer <= 0 &&
            eb.x + 2.5 > p.x + 1 && eb.x - 2.5 < p.x + p.w - 1 &&
            eb.y + 2.5 > p.y + 1 && eb.y - 2.5 < p.y + p.h - 1) {
          this.damagePlayer(false, eb.x);
          remove = true;
        }

        if (remove) this.enemyBullets.splice(i, 1);
      }
    }

    updateGrenades(dt) {
      for (let i = this.grenades.length - 1; i >= 0; i--) {
        const g = this.grenades[i];
        g.fuse -= dt;
        g.vy += 460 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;

        // Rebote simple en suelo
        for (const s of this.level.solids) {
          if (g.x > s.x && g.x < s.x + s.w && g.y + 3 > s.y && g.y - 3 < s.y + s.h && g.vy > 0) {
            g.y = s.y - 3;
            g.vy = -g.vy * 0.45;
            g.vx *= 0.72;
          }
        }

        // Explota al tocar un alienígena o agotarse la mecha
        let explode = g.fuse <= 0;
        if (!explode) {
          for (const en of this.level.enemies) {
            if (!en.alive) continue;
            if (g.x + 4 > en.x && g.x - 4 < en.x + en.w && g.y + 4 > en.y && g.y - 4 < en.y + en.h) {
              explode = true;
              break;
            }
          }
        }

        if (explode) {
          this.triggerExplosion(g.x, g.y, true);
          this.grenades.splice(i, 1);
        }
      }
    }

    triggerExplosion(x, y, big = false) {
      const radius = big ? 44 : 18;
      this.explosions.push({ x, y, radius, life: big ? 0.34 : 0.22, maxLife: big ? 0.34 : 0.22 });
      this.sound.explosion(big);
      this.shake(big ? 0.26 : 0.11, big ? 4.5 : 2.2);
      this.spawnBurst(x, y, "#ffd978", big ? 20 : 10, big ? 95 : 58);
      this.spawnBurst(x, y, "#ff784f", big ? 12 : 6, big ? 72 : 42);

      if (big) {
        this.spawnBurst(x, y, "#ff85c0", 14, 88); // glaseado rosa
        this.spawnBurst(x, y, "#7ff0ff", 10, 82); // confeti cian
        this.spawnBurst(x, y, "#c084fc", 10, 78); // chispas moradas
        for (const en of this.level.enemies) {
          if (!en.alive) continue;
          const dx = en.x + en.w / 2 - x;
          const dy = en.y + en.h / 2 - y;
          if (dx * dx + dy * dy <= radius * radius) this.hitEnemy(en, 3);
        }
        for (const cr of this.level.crates) {
          if (!cr.broken && Math.hypot(cr.x + 8 - x, cr.y + 8 - y) <= radius) this.breakCrate(cr);
        }
        for (const pr of this.level.prisoners) {
          if (!pr.freed && Math.hypot(pr.x + 8 - x, pr.y + 8 - y) <= radius) this.rescuePrisoner(pr);
        }
      }
    }

    hitEnemy(en, dmg) {
      en.hp -= dmg;
      en.flashTimer = 0.12;
      if (en.hp <= 0) {
        en.alive = false;
        const pts = en.type === "bot" ? 150 : en.type === "drone" ? 120 : 100;
        this.score += pts;
        this.updateHUD();
        this.triggerExplosion(en.x + en.w / 2, en.y + en.h / 2, false);
        this.addFloatingText(en.x + en.w / 2, en.y, `+${pts}`, "#ffd978");
      }
    }

    breakCrate(cr) {
      cr.broken = true;
      this.sound.explosion(false);
      this.spawnBurst(cr.x + 8, cr.y + 8, "#c98b4d", 12, 65);
      this.spawnPickup(cr.x + 8, cr.y + 4, cr.drop);
    }

    rescuePrisoner(pr) {
      if (pr.freed) return;
      pr.freed = true;
      pr.celebrateTimer = 0.85;
      pr.runDir = this.player.x < pr.x ? 1 : -1;
      this.score += 200;
      this.sound.rescue();
      this.spawnBurst(pr.x + 8, pr.y + 8, "#7ff0ff", 16, 75);
      this.spawnBurst(pr.x + 8, pr.y + 8, "#ffd978", 12, 60);
      this.addFloatingText(pr.x + 8, pr.y - 6, "¡GRACIAS!", "#9ff5e2");
      this.spawnPickup(pr.x + 8, pr.y + 2, pr.reward);
      if (this.allies.length >= 1) return;
      const ALLY_TRAITS = [
        { name: "Estrella Triple", color: "#ffd978", isNegative: false, fireRate: 0.75, effect: "triple" },
        { name: "Curandero", color: "#6ee7b7", isNegative: false, fireRate: 1.4, effect: "heal" },
        { name: "Rayo Rápido", color: "#c084fc", isNegative: false, fireRate: 0.45, effect: "fast" },
        { name: "Bomba Loca", color: "#ff7de0", isNegative: false, fireRate: 1.8, effect: "confetti" },
        { name: "Gato Torpe (-Vel)", color: "#ff5c7a", isNegative: true, fireRate: 2.2, effect: "slow" },
        { name: "Sombra Maldita", color: "#a11d3f", isNegative: true, fireRate: 1.6, effect: "curse" },
      ];
      const trait = ALLY_TRAITS[Math.floor(Math.random() * ALLY_TRAITS.length)];
      this.allies.push({
        x: pr.x,
        y: pr.y,
        facing: 1,
        fireTimer: trait.fireRate,
        color: trait.color,
        traitName: trait.name,
        isNegative: trait.isNegative,
        effect: trait.effect,
        baseFireRate: trait.fireRate,
      });
      this.addFloatingText(
        pr.x + 8,
        pr.y - 16,
        trait.isNegative ? `¡Cuidado! ${trait.name}` : `¡Aliado: ${trait.name}!`,
        trait.isNegative ? "#ff5c7a" : "#7ff0ff"
      );
      this.updateHUD();
    }

    updateEnemies(dt) {
      const p = this.player;
      for (const en of this.level.enemies) {
        if (!en.alive) continue;
        en.phase += dt * 4.5;
        if (en.flashTimer > 0) en.flashTimer = Math.max(0, en.flashTimer - dt);

        en.x += en.dir * en.speed * dt;
        if (en.x <= en.minX) { en.x = en.minX; en.dir = 1; }
        else if (en.x >= en.maxX) { en.x = en.maxX; en.dir = -1; }

        if (en.type === "drone") {
          en.y = en.baseY + Math.sin(en.phase) * 9;
        }

        if (this.state !== "playing") continue;

        // Disparo lento de bots y drones cuando están cerca de cámara
        if (en.type === "bot" || en.type === "drone") {
          const distX = p.x - en.x;
          const distY = p.y - en.y;
          if (Math.abs(distX) < 230 && Math.abs(distY) < 120) {
            en.fireTimer -= dt;
            if (en.fireTimer <= 0) {
              en.fireTimer = en.fireRate;
              this.sound.enemyShoot();
              const ang = Math.atan2(distY, distX);
              const spd = en.type === "bot" ? 96 : 82;
              this.enemyBullets.push({
                x: en.x + en.w / 2, y: en.y + en.h / 2,
                vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
                life: 3.2, color: this.theme.key === "hielo" ? "#ff7de0" : "#ff9b52",
              });
            }
          }
        }

        const box = { x: en.x + 1, y: en.y + 1, w: en.w - 2, h: en.h - 2 };
        if (this.rectsOverlap(p, box)) {
          const isStomp = p.vy > 0 && p.y + p.h - p.vy * dt <= en.y + 8;
          if (isStomp) {
            this.hitEnemy(en, 3);
            p.vy = PHYSICS.stompVel;
            p.squashX = 1.22; p.squashY = 0.78;
            this.sound.stomp();
          } else if (p.invulnTimer <= 0) {
            this.damagePlayer(false, en.x + en.w / 2);
          }
        }
      }
    }

    updatePrisoners(dt) {
      const p = this.player;
      for (const pr of this.level.prisoners) {
        if (pr.flashTimer > 0) pr.flashTimer = Math.max(0, pr.flashTimer - dt);
        if (!pr.freed) {
          // Liberar también al acercarse
          if (this.rectsOverlap(p, { x: pr.x - 4, y: pr.y - 4, w: pr.w + 8, h: pr.h + 8 })) {
            this.rescuePrisoner(pr);
          }
        } else if (!pr.gone) {
          if (pr.celebrateTimer > 0) {
            pr.celebrateTimer -= dt;
          } else {
            pr.x += pr.runDir * 95 * dt;
            if (Math.abs(pr.x - this.cam.x) > VIRTUAL_W + 90) pr.gone = true;
          }
        }
      }
    }

    updatePickups(dt) {
      const p = this.player;
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const pk = this.pickups[i];
        pk.life -= dt;
        if (!pk.anchored) {
          pk.vy += 380 * dt;
          pk.x += pk.vx * dt;
          pk.y += pk.vy * dt;
        }
        // Asentar en plataformas o suelo
        for (const s of this.level.solids) {
          if (pk.x > s.x && pk.x < s.x + s.w && pk.y + 6 >= s.y && pk.y - 4 <= s.y + 8 && pk.vy >= 0) {
            pk.y = s.y - 6;
            pk.vy = 0;
            pk.vx *= 0.8;
          }
        }

        if (Math.hypot(p.x + p.w / 2 - pk.x, p.y + p.h / 2 - pk.y) < 16) {
          this.equipWeapon(pk.type);
          if (this.allies && this.allies.length) {
          for (const ally of this.allies) {
            if (ally.isNegative) {
              ally.isNegative = false;
              ally.color = "#6ee7b7";
              ally.traitName = "Purificado";
              ally.fireRate = 0.9;
              this.addFloatingText(ally.x, ally.y - 14, "¡Aliado purificado!", "#6ee7b7");
            }
          }
        }
          this.spawnBurst(pk.x, pk.y, "#fff0b3", 10, 52);
          this.pickups.splice(i, 1);
          continue;
        }
        if (pk.life <= 0) this.pickups.splice(i, 1);
      }
    }

    updateWorldObjects(dt) {
      const p = this.player;
      const pCenter = { x: p.x + p.w / 2, y: p.y + p.h / 2 };
      if (!this.allies) this.allies = [];
      for (let i = 0; i < this.allies.length; i++) {
        const ally = this.allies[i];
        const targetX = this.player.x - this.player.facing * (18 + i * 16);
        const targetY = this.player.y + Math.sin(this.elapsedTime * 5 + i) * 3;
        ally.x += (targetX - ally.x) * Math.min(1, dt * 6);
        ally.y += (targetY - ally.y) * Math.min(1, dt * 6);
        ally.facing = this.player.facing;
        ally.fireTimer -= dt;
        if (ally.isNegative && this.player.invulnTimer <= 0) {
          const dist = Math.hypot(this.player.x - ally.x, this.player.y - ally.y);
          if (dist < 14) {
            this.damagePlayer(1);
            this.player.invulnTimer = 2.0; // 2 segundos sin volver a hacerte daño
            this.addFloatingText(ally.x, ally.y - 12, "-1 ♥", "#ff5c7a");
          }
        }
        if (ally.fireTimer <= 0 && this.level && this.level.enemies) {
          const enemy = this.level.enemies.find((e) => e.alive && Math.abs(e.x - ally.x) < 170);
          if (enemy) {
            const dx = enemy.x - ally.x;
            const dy = enemy.y - ally.y;
            const len = Math.hypot(dx, dy) || 1;
            this.playerBullets.push({
              x: ally.x + 4,
              y: ally.y + 4,
              vx: (dx / len) * 210,
              vy: (dy / len) * 210,
              life: 1.1,
              color: ally.color,
              core: "#ffffff",
            });
            ally.fireTimer = 1.15;
          }
        }
      }
// Bola de cristal cerca de la nave (intercambio de estrellas por poder)
      if (this.level && this.level.ship && !this.crystalUsed) {
        const cx = this.level.ship.x - 28;
        const cy = this.level.ship.y + 8;
        if (Math.hypot(this.player.x - cx, this.player.y - cy) < 20) {
          if (this.starsCollected >= 5) {
            this.starsCollected -= 5;
            this.crystalUsed = true;
            this.player.damageBoost = (this.player.damageBoost || 1) + 1;
            this.sound.rescue();
            this.spawnBurst(cx, cy, "#7ff0ff", 18, 90);
            this.addFloatingText(cx, cy - 16, "¡PODER +1 POR 5★!", "#7ff0ff");
            this.updateHUD();
          }
        }
      }
      // Cajas al tocarlas
      for (const cr of this.level.crates) {
        if (!cr.broken && this.rectsOverlap(p, cr)) this.breakCrate(cr);
      }

      // Hongos elásticos
      for (const m of this.level.mushrooms) {
        if (m.squash > 0) m.squash = Math.max(0, m.squash - dt * 5);
        const capBox = { x: m.x + 1, y: m.y + 2, w: m.w - 2, h: m.h - 2 };
        if (p.vy > -10 && this.rectsOverlap(p, capBox) && p.y + p.h <= m.y + 12) {
          p.y = m.y - p.h + 2;
          p.vy = PHYSICS.bounceVel;
          p.onGround = false;
          m.squash = 1;
          this.sound.bounce();
          this.spawnBurst(m.x + 8, m.y + 4, "#ffd978", 10, 62);
        }
      }

      // Espinas
      if (p.invulnTimer <= 0) {
        for (const hz of this.level.hazards) {
          if (this.rectsOverlap(p, { x: hz.x + 3, y: hz.y + 6, w: hz.w - 6, h: hz.h - 6 })) {
            this.damagePlayer(false, hz.x + 8);
            break;
          }
        }
      }

      // Estrellas / monedas
      for (const st of this.level.stars) {
        if (st.collected) continue;
        st.phase += dt * 3.1;
        st.y = st.baseY + Math.sin(st.phase) * 3;
        if (Math.hypot(pCenter.x - (st.x + 7), pCenter.y - (st.y + 6)) < 14) {
          st.collected = true;
          this.score += 50;
          this.sound.coin();
          this.spawnBurst(st.x + 7, st.y + 6, "#ffd978", 10, 60);
          this.addFloatingText(st.x + 7, st.y - 2, "+50", "#ffd978");
          this.updateHUD();
        }
      }

      // Checkpoints
      for (const cp of this.level.checkpoints) {
        if (cp.activated) continue;
        if (Math.abs(pCenter.x - (cp.x + 8)) < 18 && Math.abs(pCenter.y - (cp.y + 18)) < 28) {
          cp.activated = true;
          this.respawnPoint = { x: cp.x + 3, y: cp.y + 18 };
          this.sound.checkpoint();
          this.spawnBurst(cp.x + 8, cp.y + 9, "#ffd978", 14, 52);
          this.addFloatingText(cp.x + 8, cp.y + 2, "Baliza activa", "#ffd978");
        }
      }

      // Abordar nave espacial para despegar al siguiente planeta
      const sh = this.level.ship;
      if (this.rectsOverlap(p, { x: sh.x + 4, y: sh.y + 14, w: sh.w - 8, h: sh.h - 14 })) {
        this.state = "launching";
        this.launchTimer = 0;
        this.player.hidden = true;
        this.sound.liftoff();
        this.shake(1.1, 2.8);
        this.showToast("¡Despegando al siguiente planeta!", 1.8);
      }
    }

    damagePlayer(fellInPit, sourceX = this.player.x) {
      this.lives = Math.max(0, this.lives - 1);
      let lostWeapon = false;
      if (this.weapon !== "P") {
        this.weapon = "P";
        this.ammo = Infinity;
        lostWeapon = true;
      }
      this.sound.hurt();
      this.shake(0.24, 4.2);
      this.updateHUD();
      this.spawnBurst(this.player.x + 5, this.player.y + 7, "#f27c96", 14, 70);

      if (this.lives <= 0) {
        this.state = "gameover";
        this.sound.gameover();
        this.ui.screenGameOver.classList.remove("is-hidden");
        this.updateTouchVisibility();
        return;
      }

      if (!fellInPit && this.player.big) {
        const bottom = this.player.y + this.player.h;
        this.player.big = false;
        this.player.bigTimer = 0;
        this.player.h = 14;
        this.player.y = bottom - this.player.h;
        this.player.invulnTimer = PHYSICS.invulnTime;
        this.sound.shrink();
        this.shake(0.18, 3.2);
        this.addFloatingText(this.player.x + 5, this.player.y - 6, "¡Encogido!", "#ffd978");
        return;
      }
      if (fellInPit) {
        this.respawnPlayer();
        this.showToast(lostWeapon ? "¡Caída! Perdiste el arma especial" : "¡Cuidado con el abismo!", 1.7);
      } else {
        const pushDir = this.player.x + this.player.w / 2 < sourceX ? -1 : 1;
        this.player.vx = pushDir * 125;
        this.player.vy = -195;
        this.player.invulnTimer = PHYSICS.invulnTime;
        if (lostWeapon) {
          this.addFloatingText(this.player.x + 5, this.player.y - 6, "¡Arma perdida!", "#f27c96");
        }
      }
    }

    showVictoryOverlay() {
      this.sound.victory();
      const freed = this.level.prisoners.filter((p) => p.freed).length;
      const total = this.level.prisoners.length;

      this.ui.statScore.textContent = String(this.score);
      this.ui.statRescued.textContent = `${freed}/${total}`;
      this.ui.statHearts.textContent = `${this.lives}/${MAX_LIVES}`;
      this.ui.statTime.textContent = this.formatTime(this.levelTimer);

      const isFinal = this.levelIndex + 1 >= PLANETS.length;
      if (isFinal) {
        this.state = "victory";
        this.ui.victoryTitle.textContent = "¡Galaxia Salvada!";
        this.ui.victoryDesc.textContent = "El gatito liberó los 3 planetas y completó la misión espacial.";
        this.ui.btnNext.textContent = "↻ Jugar de nuevo";
      } else {
        this.state = "levelComplete";
        this.ui.victoryTitle.textContent = `¡${this.level.name} Liberado!`;
        this.ui.victoryDesc.textContent = `Rumbo al siguiente planeta: ${PLANETS[this.levelIndex + 1].name}.`;
        this.ui.btnNext.textContent = "Viajar al siguiente →";
      }
      this.ui.screenVictory.classList.remove("is-hidden");
      this.updateTouchVisibility();
    }

    formatTime(s) {
      return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    }

    updateCamera(dt) {
      const p = this.player;
      const targetX = p.x + p.w / 2 + p.facing * 36 - VIRTUAL_W / 2;
      const targetY = p.y - VIRTUAL_H * 0.6;
      const cx = Math.max(0, Math.min(Math.max(0, this.level.width - VIRTUAL_W), targetX));
      const cy = Math.max(0, Math.min(Math.max(0, this.level.height - VIRTUAL_H), targetY));
      this.cam.x += (cx - this.cam.x) * Math.min(1, dt * 6.5);
      this.cam.y += (cy - this.cam.y) * Math.min(1, dt * 5.2);
    }

    shake(duration, intensity) {
      this.shakeTime = Math.max(this.shakeTime, duration);
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    }

    spawnBurst(x, y, color, count = 8, speed = 60) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const spd = speed * (0.45 + Math.random() * 0.75);
        this.particles.push({
          x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 16,
          size: Math.random() > 0.55 ? 2 : 1,
          life: 0.3 + Math.random() * 0.3, maxLife: 0.6, color,
        });
      }
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) { this.particles.splice(i, 1); continue; }
        pt.vy += 120 * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
      }
    }

    updateExplosions(dt) {
      for (let i = this.explosions.length - 1; i >= 0; i--) {
        this.explosions[i].life -= dt;
        if (this.explosions[i].life <= 0) this.explosions.splice(i, 1);
      }
    }

    addFloatingText(x, y, text, color) {
      this.floatingTexts.push({ x, y, text, color, life: 0.95, maxLife: 0.95 });
    }

    updateFloatingTexts(dt) {
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.life -= dt;
        ft.y -= 18 * dt;
        if (ft.life <= 0) this.floatingTexts.splice(i, 1);
      }
    }

    rectsOverlap(a, b) {
      return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    }

    /* ----------------------------------------------------------------------
       RENDERIZADO PIXEL ART + 3 PARALLAX PLANETARIOS + ILUMINACIÓN
       ---------------------------------------------------------------------- */
    render() {
      const ctx = this.ctx;
      ctx.imageSmoothingEnabled = false;
      const shakeX = this.shakeTime > 0 ? Math.round((Math.random() - 0.5) * 2 * this.shakeIntensity) : 0;
      const shakeY = this.shakeTime > 0 ? Math.round((Math.random() - 0.5) * 2 * this.shakeIntensity) : 0;
      const camX = Math.round(this.cam.x) + shakeX;
      const camY = Math.round(this.cam.y) + shakeY;

      this.renderParallax(ctx, camX);

      ctx.save();
      ctx.translate(-camX, -camY);

      this.renderProps(ctx);
      this.renderTerrain(ctx);
      this.renderMovingPlatforms(ctx);
      this.renderSpaceship(ctx);
      this.renderCheckpoints(ctx);
      this.renderMushrooms(ctx);
      this.renderHazards(ctx);
      this.renderCrates(ctx);
      this.renderStars(ctx);
      this.renderPrisoners(ctx);
      this.renderPickups(ctx);
      this.renderEnemies(ctx);
      this.renderPlayer(ctx);
      this.renderProjectiles(ctx);
      this.renderGrenades(ctx);
      this.renderExplosions(ctx);
      this.renderAmbientMotes(ctx);
      this.renderParticles(ctx);
      this.renderFloatingTexts(ctx);
      this.renderLightingPass(ctx);

      ctx.restore();
      this.renderVignette(ctx);
    }

    fillPixelCircle(ctx, cx, cy, r) {
      for (let dy = -r; dy <= r; dy++) {
        const w = Math.floor(Math.sqrt(r * r - dy * dy));
        ctx.fillRect(cx - w, cy + dy, w * 2, 1);
      }
    }

    renderParallax(ctx, camX) {
      const th = this.theme;
      const sky = ctx.createLinearGradient(0, 0, 0, VIRTUAL_H);
      sky.addColorStop(0, th.sky[0]);
      sky.addColorStop(0.42, th.sky[1]);
      sky.addColorStop(0.76, th.sky[2]);
      sky.addColorStop(1, th.sky[3]);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      // Estrellas
      for (const s of this.bgStars) {
        const twinkle = 0.45 + 0.55 * Math.sin(this.elapsedTime * s.speed + s.phase);
        if (twinkle < 0.28) continue;
        ctx.globalAlpha = th.key === "marte" ? twinkle * 0.65 : twinkle;
        ctx.fillStyle = s.color;
        ctx.fillRect(Math.floor(s.x), Math.floor(s.y), s.size, s.size);
      }
      ctx.globalAlpha = 1;

      if (th.key === "luna") {
        // Luna llena con halo y montañas góticas
        const mx = 366 - Math.floor(camX * 0.03);
        const halo = ctx.createRadialGradient(mx, 50, 8, mx, 50, 72);
        halo.addColorStop(0, "rgba(186, 214, 255, 0.34)");
        halo.addColorStop(1, "rgba(40, 26, 76, 0)");
        ctx.fillStyle = halo;
        ctx.fillRect(mx - 72, -22, 144, 144);
        ctx.fillStyle = "#b8d0f5";
        this.fillPixelCircle(ctx, mx, 50, 22);
        ctx.fillStyle = "#e1edff";
        this.fillPixelCircle(ctx, mx - 2, 48, 19);
        ctx.fillStyle = "#9ab3de";
        ctx.fillRect(mx - 8, 43, 5, 4);
        ctx.fillRect(mx + 4, 53, 6, 5);
      } else if (th.key === "marte") {
        // Planeta anillado en el horizonte carmesí
        const px = 345 - Math.floor(camX * 0.03);
        ctx.fillStyle = "#f2a65a";
        this.fillPixelCircle(ctx, px, 64, 26);
        ctx.fillStyle = "#ffd18c";
        this.fillPixelCircle(ctx, px - 4, 60, 20);
        ctx.fillStyle = "rgba(255, 224, 166, 0.48)";
        ctx.fillRect(px - 44, 62, 88, 3);
        ctx.fillStyle = "rgba(232, 152, 92, 0.35)";
        ctx.fillRect(px - 38, 66, 76, 2);
      } else {
        // Auroras boreales animadas en Hielo Neón
        for (let b = 0; b < 3; b++) {
          ctx.fillStyle = b === 0 ? "rgba(74, 255, 214, 0.16)" : b === 1 ? "rgba(102, 204, 255, 0.14)" : "rgba(232, 102, 255, 0.12)";
          for (let x = 0; x < VIRTUAL_W; x += 6) {
            const wave = Math.sin(x * 0.018 + this.elapsedTime * (0.9 + b * 0.3) + b * 2) * 14;
            const y = 38 + b * 20 + Math.round(wave);
            ctx.fillRect(x, y, 6, 26 + Math.round(Math.cos(x * 0.03 + b) * 6));
          }
        }
      }

      // Capa lejana (0.12×)
      const p1 = -(camX * 0.12) % 240;
      ctx.fillStyle = th.farHills;
      for (let ox = p1 - 240; ox < VIRTUAL_W + 240; ox += 240) {
        const bx = Math.floor(ox);
        if (th.key === "marte") {
          // Mesetas y dunas suaves + obeliscos
          ctx.fillRect(bx + 18, 138, 48, 80);
          ctx.fillRect(bx + 112, 126, 66, 90);
          ctx.fillRect(bx + 190, 148, 42, 70);
          ctx.fillRect(bx + 82, 120, 8, 90);
          ctx.fillRect(bx, 178, 240, VIRTUAL_H - 178);
        } else {
          // Picos / agujas
          const peaks = [[0, 32, 56], [44, 54, 72], [108, 26, 48], [148, 68, 78], [194, 40, 60]];
          for (const [px, h, w] of peaks) {
            for (let y = 0; y < h; y++) {
              const span = Math.floor((y / h) * w);
              ctx.fillRect(bx + px + Math.floor((w - span) / 2), 178 - h + y, span, 1);
            }
          }
          ctx.fillRect(bx, 178, 240, VIRTUAL_H - 178);
        }
      }

      // Capa media (0.28×)
      const p2 = -(camX * 0.28) % 160;
      ctx.fillStyle = th.midHills;
      for (let ox = p2 - 160; ox < VIRTUAL_W + 160; ox += 160) {
        const bx = Math.floor(ox);
        if (th.key === "luna") {
          const trees = [[6, 54, 20], [32, 72, 24], [62, 46, 18], [88, 66, 22], [116, 78, 26], [140, 50, 18]];
          for (const [tx, h, w] of trees) {
            for (let tier = 0; tier < 3; tier++) {
              const thh = Math.floor(h * 0.45);
              const tww = Math.floor(w * (0.65 + tier * 0.22));
              const topY = 212 - h + tier * Math.floor(h * 0.22);
              for (let y = 0; y < thh; y++) {
                const span = Math.max(2, Math.floor((y / thh) * tww));
                ctx.fillRect(bx + tx + Math.floor((w - span) / 2), topY + y, span, 1);
              }
            }
          }
        } else if (th.key === "marte") {
          ctx.fillRect(bx + 12, 166, 28, 46);
          ctx.fillRect(bx + 54, 154, 14, 58);
          ctx.fillRect(bx + 86, 172, 40, 40);
          ctx.fillRect(bx + 138, 158, 12, 54);
        } else {
          // Cristales gigantes en Estación de Hielo Neón
          ctx.fillRect(bx + 18, 158, 14, 54);
          ctx.fillRect(bx + 68, 140, 18, 72);
          ctx.fillRect(bx + 120, 162, 16, 50);
          ctx.fillStyle = "rgba(110, 245, 255, 0.25)";
          ctx.fillRect(bx + 20, 160, 3, 46);
          ctx.fillRect(bx + 70, 142, 4, 64);
          ctx.fillStyle = th.midHills;
        }
        ctx.fillRect(bx, 212, 160, VIRTUAL_H - 212);
      }

      // Niebla atmosférica baja
      const fog = ctx.createLinearGradient(0, 176, 0, VIRTUAL_H);
      fog.addColorStop(0, "rgba(0,0,0,0)");
      fog.addColorStop(1, th.fog);
      ctx.fillStyle = fog;
      ctx.fillRect(0, 176, VIRTUAL_W, VIRTUAL_H - 176);
    }

    renderProps(ctx) {
      for (const pr of this.level.props) {
        const spr = this.shared[pr.kind === "lantern" ? "lanternOn" : pr.kind];
        if (spr) ctx.drawImage(spr, Math.floor(pr.x), Math.floor(pr.y));
      }
    }

    renderTerrain(ctx) {
      for (const s of this.level.solids) {
        const cols = Math.round(s.w / TILE);
        const rows = Math.round(s.h / TILE);
        if (s.oneWay) {
          const spr = s.kind === "stone" ? this.sprites.ledge : this.sprites.platform;
          for (let cx = 0; cx < cols; cx++) ctx.drawImage(spr, s.x + cx * TILE, s.y);
        } else {
          for (let ry = 0; ry < rows; ry++) {
            for (let cx = 0; cx < cols; cx++) {
              const spr = ry === 0 ? this.sprites.top[(cx + ry) % 2] : this.sprites.fill[(cx + ry * 3) % 2];
              ctx.drawImage(spr, s.x + cx * TILE, s.y + ry * TILE);
            }
          }
        }
      }
    }

    renderMovingPlatforms(ctx) {
      for (const mp of this.level.movingPlatforms) {
        const cols = Math.round(mp.w / TILE);
        const spr = mp.kind === "stone" ? this.sprites.ledge : this.sprites.platform;
        ctx.fillStyle = "rgba(182, 162, 232, 0.24)";
        if (mp.axis === "x") {
          ctx.fillRect(Math.floor(mp.minX + 8), Math.floor(mp.y + 4), Math.floor(mp.maxX - mp.minX + mp.w - 16), 1);
        } else {
          ctx.fillRect(Math.floor(mp.x + mp.w / 2), Math.floor(mp.minY + 4), 1, Math.floor(mp.maxY - mp.minY));
        }
        for (let cx = 0; cx < cols; cx++) ctx.drawImage(spr, Math.round(mp.x) + cx * TILE, Math.round(mp.y));
        ctx.fillStyle = "#ffd978";
        ctx.fillRect(Math.round(mp.x + mp.w / 2) - 1, Math.round(mp.y + 3), 2, 2);
      }
    }

    renderSpaceship(ctx) {
      const sh = this.level.ship;
      const x = Math.round(sh.x);
      const y = Math.round(sh.y + sh.liftY);

      // Plataforma de aterrizaje fija
      ctx.fillStyle = "#262038";
      ctx.fillRect(x - 4, Math.round(sh.y) + sh.h - 3, sh.w + 8, 4);
      ctx.fillStyle = this.state === "launching" ? "#ffae42" : "#7ff0ff";
      ctx.fillRect(x, Math.round(sh.y) + sh.h - 2, sh.w, 1);

      // Llamas del motor al despegar
      if (this.state === "launching") {
        const fl = 14 + Math.round(Math.random() * 14);
        ctx.fillStyle = "#ff7838";
        ctx.fillRect(x + 9, y + sh.h - 4, 14, fl);
        ctx.fillStyle = "#ffd978";
        ctx.fillRect(x + 11, y + sh.h - 4, 10, Math.floor(fl * 0.72));
        ctx.fillStyle = "#fff9dc";
        ctx.fillRect(x + 13, y + sh.h - 4, 6, Math.floor(fl * 0.42));
      }

      // Patas de aterrizaje
      ctx.fillStyle = "#161024";
      ctx.fillRect(x + 2, y + 36, 6, 10);
      ctx.fillRect(x + 24, y + 36, 6, 10);
      ctx.fillStyle = "#625b7d";
      ctx.fillRect(x + 3, y + 37, 4, 8);
      ctx.fillRect(x + 25, y + 37, 4, 8);

      // Aletas carmesí / doradas
      ctx.fillStyle = "#b83b5e";
      ctx.fillRect(x + 1, y + 26, 6, 12);
      ctx.fillRect(x + 25, y + 26, 6, 12);
      ctx.fillStyle = "#e85d7e";
      ctx.fillRect(x + 2, y + 28, 3, 8);
      ctx.fillRect(x + 27, y + 28, 3, 8);

      // Fuselaje pixelado
      ctx.fillStyle = "#140e21";
      ctx.fillRect(x + 6, y + 8, 20, 32);
      ctx.fillRect(x + 10, y + 2, 12, 8);
      ctx.fillRect(x + 13, y, 6, 3);
      ctx.fillStyle = "#d8e0f2";
      ctx.fillRect(x + 7, y + 9, 18, 29);
      ctx.fillRect(x + 11, y + 3, 10, 7);
      ctx.fillStyle = "#a2aec9";
      ctx.fillRect(x + 20, y + 9, 5, 29);
      ctx.fillStyle = "#f5b942";
      ctx.fillRect(x + 7, y + 28, 18, 3);
      ctx.fillRect(x + 14, y, 4, 4);

      // Ventana luminosa de cabina
      ctx.fillStyle = "#1f3e59";
      ctx.fillRect(x + 11, y + 12, 10, 10);
      ctx.fillStyle = "#6bf0ff";
      ctx.fillRect(x + 12, y + 13, 8, 8);
      ctx.fillStyle = "#e6fdff";
      ctx.fillRect(x + 13, y + 14, 3, 3);

      // Tobera
      ctx.fillStyle = "#2e2840";
      ctx.fillRect(x + 10, y + 39, 12, 6);
    }

    renderCheckpoints(ctx) {
      for (const cp of this.level.checkpoints) {
        ctx.drawImage(cp.activated ? this.shared.lanternOn : this.shared.lanternOff, Math.floor(cp.x), Math.floor(cp.y));
      }
    }

    renderMushrooms(ctx) {
      for (const m of this.level.mushrooms) {
        ctx.save();
        ctx.translate(m.x + 8, m.y + 16);
        ctx.scale(1 + m.squash * 0.28, 1 - m.squash * 0.28);
        ctx.drawImage(this.shared.mushroom, -8, -16);
        ctx.restore();
      }
    }

    renderHazards(ctx) {
      for (const hz of this.level.hazards) ctx.drawImage(this.sprites.thorns, Math.floor(hz.x), Math.floor(hz.y));
    }

    renderCrates(ctx) {
      for (const cr of this.level.crates) {
        if (!cr.broken) ctx.drawImage(this.shared.crate, Math.floor(cr.x), Math.floor(cr.y));
      }
    }

    renderStars(ctx) {
      for (const st of this.level.stars) {
        if (!st.collected) ctx.drawImage(this.shared.star, Math.round(st.x), Math.round(st.y));
      }
    }

    renderPrisoners(ctx) {
      for (const pr of this.level.prisoners) {
        if (pr.gone) continue;
        const x = Math.round(pr.x);
        const y = Math.round(pr.y);
        if (!pr.freed) {
          ctx.drawImage(this.shared.pow.tied, x, y);
          // Jaula de energía parpadeante
          const alpha = 0.55 + 0.3 * Math.sin(this.elapsedTime * 10);
          ctx.fillStyle = pr.flashTimer > 0 ? "#ffffff" : `rgba(110, 240, 255, ${alpha})`;
          ctx.fillRect(x, y - 1, 16, 2);
          ctx.fillRect(x, y + 15, 16, 2);
          for (let bx = 1; bx <= 13; bx += 4) ctx.fillRect(x + bx, y, 2, 16);
        } else {
          const frame = Math.floor(this.elapsedTime * 9) % 2;
          const spr = pr.celebrateTimer > 0 ? this.shared.pow.cheer[frame] : this.shared.pow.cheer[0];
          const bounce = pr.celebrateTimer > 0 ? Math.abs(Math.sin(this.elapsedTime * 12)) * 4 : Math.abs(Math.sin(this.elapsedTime * 18)) * 2;
          ctx.drawImage(spr, x, Math.round(y - bounce));
        }
      }
    }

    renderPickups(ctx) {
      for (const pk of this.pickups) {
        const x = Math.round(pk.x);
        const y = Math.round(pk.y + Math.sin(this.elapsedTime * 5) * 1.5);
          if (pk.type === "medkit") {
          ctx.drawImage(this.shared.medkit, x - 7, y - 6);
        } else if (pk.type === "jetpack") {
          ctx.drawImage(this.shared.jetpackIcon, x - 7, y - 6);
        } else if (pk.type === "grow") {
          ctx.drawImage(this.shared.growIcon, x - 7, y - 6);
        } else {
          const bg = pk.type === "H" ? "#e89223" : pk.type === "S" ? "#2bb8cf" : "#c75038";
          ctx.fillStyle = "#120c1c";
          ctx.fillRect(x - 6, y - 6, 12, 12);
          ctx.fillStyle = bg;
          ctx.fillRect(x - 5, y - 5, 10, 10);
          ctx.fillStyle = "#fff8dc";
          ctx.font = "bold 8px monospace";
          ctx.textAlign = "center";
          ctx.fillText(pk.type, x, y + 3);
        }
      }
    }

    renderEnemies(ctx) {
      for (const en of this.level.enemies) {
        if (!en.alive) continue;
        const frame = Math.floor(this.elapsedTime * (en.type === "drone" ? 9 : 4.5)) % 2;
        const spr = en.type === "bot" ? this.sprites.bot[frame] : en.type === "drone" ? this.sprites.drone[frame] : this.sprites.slime[frame];
        ctx.save();
        ctx.translate(Math.round(en.x + en.w / 2), Math.round(en.y + en.h));
        ctx.scale(en.dir >= 0 ? 1 : -1, 1);
        if (en.flashTimer > 0) ctx.globalAlpha = 0.5;
        ctx.drawImage(spr, -8, en.type === "drone" ? -12 : -14);
        ctx.restore();
      }
    }

    renderPlayer(ctx) {
      const p = this.player;
      if (p.hidden) return;
      if (p.invulnTimer > 0 && Math.floor(this.elapsedTime * 16) % 2 === 0) return;

      let spr;
      if (!p.onGround) spr = p.vy < 0 ? this.shared.cat.jump : this.shared.cat.fall;
      else if (Math.abs(p.vx) > 8) spr = this.shared.cat.run[Math.floor(p.animTimer * 10) % 2];
      else spr = this.shared.cat.idle[Math.floor(p.animTimer * 2.2) % 4];

      ctx.save();
      ctx.translate(Math.round(p.x + p.w / 2), Math.round(p.y + p.h));
      const scale = p.bigScale || 1;
      const finalSpr = this.getTintedCatSprite(spr, this.getGear().outfitColor);
      ctx.scale(p.facing * p.squashX * scale, p.squashY * scale);
      ctx.drawImage(finalSpr, -8, -15);

      // Arma pixel art con retroceso
      const rx = -Math.round(this.recoilOffset);
      ctx.fillStyle = "#120c1c";
      ctx.fillRect(1 + rx, -9, this.weapon === "H" ? 10 : 8, 4);
      ctx.fillStyle = this.weapon === "H" ? "#f5b942" : this.weapon === "S" ? "#57d6e6" : "#b8c7e0";
      ctx.fillRect(2 + rx, -8, this.weapon === "H" ? 8 : 6, 2);

      // Muzzle flash al disparar
      if (this.muzzleTimer > 0) {
        const mx = (this.weapon === "H" ? 11 : 9) + rx;
        ctx.fillStyle = "#ffd978";
        ctx.fillRect(mx, -10, 5, 6);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(mx, -9, 3, 4);
      }
      ctx.restore();

      if (this.allies && this.allies.length) {
        for (const ally of this.allies) {
          const ax = Math.round(ally.x);
          const ay = Math.round(ally.y);
          // Aura del poder (roja si es negativo)
          ctx.fillStyle = ally.isNegative ? "rgba(255, 70, 90, 0.35)" : "rgba(127, 240, 255, 0.25)";
          ctx.fillRect(ax - 5, ay - 9, 11, 11);
          // Cuerpo pequeño pixel art del aliado
          ctx.fillStyle = "#100b1a";
          ctx.fillRect(ax - 4, ay - 8, 9, 9);
          ctx.fillStyle = ally.color;
          ctx.fillRect(ax - 3, ay - 7, 7, 7);
          // Ojos brillantes
          ctx.fillStyle = ally.isNegative ? "#ff3b5c" : "#ffffff";
          ctx.fillRect(ax - 2, ay - 5, 2, 2);
          ctx.fillRect(ax + 1, ay - 5, 2, 2);
        }
      }
      if (this.remotePlayer) {
        const rx = Math.round(this.remotePlayer.x);
        const ry = Math.round(this.remotePlayer.y);
        ctx.fillStyle = "rgba(127, 240, 255, 0.25)";
        ctx.fillRect(rx - 6, ry - 15, 13, 15);
        ctx.fillStyle = this.remotePlayer.color || "#7ff0ff";
        ctx.fillRect(rx - 4, ry - 13, 9, 12);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(rx - 2, ry - 10, 2, 2);
        ctx.fillRect(rx + 2, ry - 10, 2, 2);
      }
    }

    renderProjectiles(ctx) {
      const confettiColors = ["#ff7de0", "#7ff0ff", "#ffd978", "#a78bfa", "#6ee7b7"];
      for (const b of this.playerBullets) {
        const bx = Math.round(b.x);
        const by = Math.round(b.y);
        if (this.weapon === "S") {
          // Confeti multicolor brillante
          const c = confettiColors[Math.floor((b.x + b.y) * 0.2) % confettiColors.length];
          ctx.fillStyle = c;
          ctx.fillRect(bx - 2, by - 2, 5, 5);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(bx - 1, by - 1, 2, 2);
        } else if (this.weapon === "P") {
          // Estrella dorada en cruz
          ctx.fillStyle = "#ffd978";
          ctx.fillRect(bx - 3, by - 1, 6, 2);
          ctx.fillRect(bx - 1, by - 3, 2, 6);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(bx - 1, by - 1, 2, 2);
        } else {
          // Rayo morado alargado
          ctx.fillStyle = b.color;
          ctx.fillRect(bx - 4, by - 1.5, 8, 3);
          ctx.fillStyle = b.core;
          ctx.fillRect(bx - 2, by - 1, 4, 2);
        }
      }
      for (const eb of this.enemyBullets) {
        ctx.fillStyle = "#180a1f";
        ctx.fillRect(Math.round(eb.x - 3), Math.round(eb.y - 3), 6, 6);
        ctx.fillStyle = eb.color;
        ctx.fillRect(Math.round(eb.x - 2), Math.round(eb.y - 2), 4, 4);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(Math.round(eb.x - 1), Math.round(eb.y - 1), 2, 2);
      }
    }

    renderGrenades(ctx) {
      for (const g of this.grenades) {
        const x = Math.round(g.x);
        const y = Math.round(g.y);
        // Contorno del pastel
        ctx.fillStyle = "#100b1a";
        ctx.fillRect(x - 4, y - 3, 8, 7);
        // Bizcocho de chocolate / vainilla
        ctx.fillStyle = "#8c5230";
        ctx.fillRect(x - 3, y, 6, 3);
        // Glaseado rosa
        ctx.fillStyle = "#ff85c0";
        ctx.fillRect(x - 3, y - 2, 6, 2);
        // Velita y llama parpadeante
        ctx.fillStyle = "#fff8dc";
        ctx.fillRect(x - 1, y - 5, 2, 3);
        ctx.fillStyle = Math.floor(this.elapsedTime * 18) % 2 === 0 ? "#ffd978" : "#ff6b42";
        ctx.fillRect(x - 1, y - 7, 2, 2);
      }
    }
    renderExplosions(ctx) {
      for (const ex of this.explosions) {
        const t = 1 - ex.life / ex.maxLife;
        const r = Math.round(ex.radius * (0.35 + t * 0.65));
        ctx.globalAlpha = Math.max(0, 1 - t * 0.9);
        ctx.fillStyle = t < 0.25 ? "#fff9db" : t < 0.55 ? "#ffd978" : "#ff6f42";
        this.fillPixelCircle(ctx, Math.round(ex.x), Math.round(ex.y), r);
        ctx.fillStyle = "#ffffff";
        this.fillPixelCircle(ctx, Math.round(ex.x), Math.round(ex.y), Math.max(2, Math.floor(r * 0.45)));
      }
      ctx.globalAlpha = 1;
    }

    renderAmbientMotes(ctx) {
      for (const m of this.ambientMotes) {
        if (this.theme.key === "hielo") {
          ctx.globalAlpha = 0.7;
          ctx.fillStyle = "#eefbff";
          ctx.fillRect(Math.round(m.x), Math.round(m.y), m.alt ? 2 : 1, m.alt ? 2 : 1);
        } else {
          const y = m.y + Math.sin(this.elapsedTime * 2 + m.phase) * m.ampY;
          ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(this.elapsedTime * 1.9 + m.phase));
          ctx.fillStyle = m.alt ? this.theme.ambientAlt : this.theme.ambientColor;
          ctx.fillRect(Math.round(m.x), Math.round(y), 1, 1);
        }
      }
      ctx.globalAlpha = 1;
    }

    renderParticles(ctx) {
      for (const pt of this.particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
      }
      ctx.globalAlpha = 1;
    }

    renderFloatingTexts(ctx) {
      ctx.font = "bold 7px monospace";
      ctx.textAlign = "center";
      for (const ft of this.floatingTexts) {
        ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
        ctx.fillStyle = "#090612";
        ctx.fillText(ft.text, Math.round(ft.x) + 1, Math.round(ft.y) + 1);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
      }
      ctx.globalAlpha = 1;
    }

    renderLightingPass(ctx) {
      const flicker = 0.92 + 0.08 * Math.sin(this.elapsedTime * 11);
      const glow = (gx, gy, rad, r, g, b, a) => {
        const rr = rad * flicker;
        const grad = ctx.createRadialGradient(gx, gy, 1, gx, gy, rr);
        grad.addColorStop(0, `rgba(${r},${g},${b},${a})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(gx - rr, gy - rr, rr * 2, rr * 2);
      };

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const pr of this.level.props) {
        if (pr.kind === "lantern") glow(pr.x + 8, pr.y + 9, 42, 245, 178, 66, 0.22);
        else if (pr.kind === "crystal") glow(pr.x + 8, pr.y + 9, 28, 92, 232, 255, 0.2);
      }
      for (const cp of this.level.checkpoints) {
        if (cp.activated) glow(cp.x + 8, cp.y + 9, 44, 255, 200, 92, 0.26);
      }
      for (const pr of this.level.prisoners) {
        if (!pr.freed) glow(pr.x + 8, pr.y + 8, 28, 102, 238, 255, 0.2);
      }
      const sh = this.level.ship;
      glow(sh.x + 16, sh.y + sh.liftY + 20, 48, 128, 224, 255, 0.22);
      ctx.restore();
    }

    renderVignette(ctx) {
      const vig = ctx.createRadialGradient(VIRTUAL_W / 2, VIRTUAL_H / 2, VIRTUAL_H * 0.42, VIRTUAL_W / 2, VIRTUAL_H / 2, VIRTUAL_W * 0.65);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(8,5,18,0.4)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    new SombraLunarGame();
  });
})();
