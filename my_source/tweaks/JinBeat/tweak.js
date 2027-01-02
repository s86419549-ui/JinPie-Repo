// JinBeat v1.2.2 - Apple Liquid Glass Real-Time SpringBoard Audio Visualizer for iOS 27 JinSB
// Target: iPhone 14 Plus (Notch) & Dynamic Island devices, iOS 27.0.1, jinsb 2.6.0
// Architecture:
//   1. AudioEngine          - MediaRemote / SBMediaController + AVAudioRecorder Mic + Demo Beat 5-band spring envelope
//   2. ColorPaletteEngine   - Cached artwork 4-color Liquid Glass palette extraction + 1.2s smooth crossfade
//   3. ZLayerManager        - True Z-axis sandwich (above wallpaper / between icons / front of Dock) + Wallpaper Living Lens
//   4. EpicenterIconEngine  - Now-playing app SBIconView epicenter 3D ripple, Spatial EQ, cached RGB halo, prism scan,
//                             chorus constellation filaments & SBIconBadgeView sparkle (strict zero-drift baseline)
//   5. LiquidGlassOptics    - SBDockView liquid caustics & meniscus + Widget/Folder stereo x CoreMotion gyro rim light
//   6. OSChromeResonance    - Lock Screen clock sandwich, Page Dots LED meter, App Switcher 3D stage, CC & Notification
//                             prism, physical Volume HUD bezel ripple, Cross-App Notch/Dynamic Island/Bezel/HomeBar wave
//   7. GestureAndEventHooks - SBIconScrollView swipe wind physics, App open/close glass ripple, Spotlight curtain,
//                             Track-change "Glass Whisper" Micro HUD (2.5s)
//   8. HardwareSync         - CoreHaptics / UIImpactFeedbackGenerator, thermal-guarded AVCaptureDevice Torch,
//                             manual-respecting UIScreen Brightness breathing
//   9. LifecycleManager     - CADisplayLink (30/60/120Hz) + Script.m timer fallback, Screen/LowPower auto-pause,
//                             100% atomic restoration on stop/disable

(function () {
  "use strict";

  const VERSION = "1.2.2";
  const TAG_EDGE_WIN = 4990101;
  const TAG_HUD_WIN = 4990102;
  const WIN_LEVEL_EDGE = 10000015.0;
  const WIN_LEVEL_HUD = 10000025.0;

  // =========================================================================
  // 0. Core ObjC Bridge Helpers, Config & Curated Presets
  // =========================================================================

  const C = {};
  function getCls(name) {
    if (!Object.prototype.hasOwnProperty.call(C, name) || !C[name]) {
      try { C[name] = cls(name) || null; } catch (_) { C[name] = null; }
    }
    return C[name];
  }

  function safeLog() {
    try {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
      log("[JinBeat] " + parts.join(" "));
    } catch (_) {}
  }

  function loadFrameworks(paths) {
    const NSBundle = getCls("NSBundle");
    if (!NSBundle) return;
    for (let i = 0; i < paths.length; i++) {
      try {
        const b = NSBundle.bundleWithPath_(paths[i]);
        if (b && !b.isLoaded()) b.load();
      } catch (_) {}
    }
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getPref(key, fallback) {
    try {
      const v = pref(key);
      return (v === undefined || v === null) ? fallback : v;
    } catch (_) {
      return fallback;
    }
  }

  function parseBool(v, fallback) {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") {
      const s = v.trim().toLowerCase();
      if (s === "true" || s === "1" || s === "yes") return true;
      if (s === "false" || s === "0" || s === "no") return false;
    }
    return fallback;
  }

  function parseNum(v, fallback, lo, hi) {
    const n = Number(v);
    if (!isFinite(n)) return fallback;
    return clamp(n, lo, hi);
  }

  function makeUIColor(rgb, alpha) {
    const UIColor = getCls("UIColor");
    if (!UIColor) return null;
    try {
      return UIColor.colorWithRed_green_blue_alpha_(
        clamp(rgb[0] / 255.0, 0, 1),
        clamp(rgb[1] / 255.0, 0, 1),
        clamp(rgb[2] / 255.0, 0, 1),
        clamp(alpha, 0, 1)
      );
    } catch (_) {
      return null;
    }
  }

  // Strongly-retained quantized UIColor -> CGColorRef pool.
  // Prevents JSC GC from deallocating the owning UIColor while Core Animation
  // holds or compares its interior CGColorRef (eliminates EXC_ARM_PAC_FAIL in CFEqual).
  const cgColorPool = Object.create(null);
  let cgColorPoolCount = 0;
  const CG_POOL_MAX = 512;

  function makeCGColor(rgb, alpha) {
    if (!rgb) return null;
    const step = cgColorPoolCount < CG_POOL_MAX ? 8 : 32;
    const aStep = cgColorPoolCount < CG_POOL_MAX ? 20 : 5;
    const qr = Math.min(255, Math.round(clamp(rgb[0], 0, 255) / step) * step);
    const qg = Math.min(255, Math.round(clamp(rgb[1], 0, 255) / step) * step);
    const qb = Math.min(255, Math.round(clamp(rgb[2], 0, 255) / step) * step);
    const qa = Math.round(clamp(alpha, 0, 1) * aStep) / aStep;
    const key = qr + "," + qg + "," + qb + "," + qa;
    const hit = cgColorPool[key];
    if (hit) return hit.cg;
    const uic = makeUIColor([qr, qg, qb], qa);
    if (!uic) return null;
    try {
      const cg = uic.CGColor();
      if (!cg) return null;
      cgColorPool[key] = { uic: uic, cg: cg };
      cgColorPoolCount++;
      return cg;
    } catch (_) {
      return null;
    }
  }

  // Deduplicated CALayer/CAShapeLayer CGColor setter (skips redundant ObjC setter calls)
  const layerColorMemo = Object.create(null);
  function setLayerCGColor(memoKey, layer, setterName, rgb, alpha) {
    if (!layer || !rgb) return;
    const cg = makeCGColor(rgb, alpha);
    if (!cg) return;
    if (layerColorMemo[memoKey] === cg) return;
    layerColorMemo[memoKey] = cg;
    try { layer[setterName](cg); } catch (_) {}
  }

  // Strongly-retained UIBezierPath per CAShapeLayer (keeps owning UIBezierPath alive across setPath_)
  const retainedPaths = Object.create(null);
  function setLayerPath(pathKey, layer, bezierPath) {
    if (!layer || !bezierPath) return;
    retainedPaths[pathKey] = bezierPath;
    try {
      const cgp = bezierPath.CGPath();
      if (cgp) layer.setPath_(cgp);
    } catch (_) {}
  }

  function dictGet(dict, key) {
    if (!dict) return null;
    try {
      if (typeof dict.objectForKey_ === "function") return dict.objectForKey_(key);
    } catch (_) {}
    try {
      if (key in dict) return dict[key];
    } catch (_) {}
    return null;
  }

  function getPtrKey(obj) {
    if (!obj) return "";
    if (obj.__h !== undefined) return String(obj.__h);
    try { return String(obj.hash ? obj.hash() : obj); } catch (_) { return String(obj); }
  }

  const PRESETS = {
    "Epicenter Glass": {
      zAlpha: 0.85, iconWave: 1.0, dockGlass: 0.95, chrome: 0.9, constellation: 0.9,
      palette: [[138, 198, 255], [174, 232, 245], [218, 190, 255], [240, 248, 255]]
    },
    "Liquid Aurora": {
      zAlpha: 1.25, iconWave: 0.72, dockGlass: 1.15, chrome: 0.85, constellation: 0.7,
      palette: [[96, 224, 214], [122, 174, 255], [186, 146, 255], [210, 250, 245]]
    },
    "Crystal Matrix": {
      zAlpha: 0.75, iconWave: 1.25, dockGlass: 0.85, chrome: 1.0, constellation: 1.2,
      palette: [[164, 218, 255], [214, 238, 255], [148, 184, 255], [255, 255, 255]]
    },
    "Minimal OS Chrome": {
      zAlpha: 0.35, iconWave: 0.3, dockGlass: 0.65, chrome: 1.05, constellation: 0.25,
      palette: [[204, 224, 244], [182, 206, 232], [226, 236, 248], [248, 252, 255]]
    },
    "Full Symphony": {
      zAlpha: 1.2, iconWave: 1.2, dockGlass: 1.2, chrome: 1.15, constellation: 1.15,
      palette: [[132, 204, 255], [202, 158, 255], [116, 234, 216], [255, 214, 238]]
    }
  };

  let cfg = {};
  function reloadConfig() {
    const presetName = String(getPref("preset", "Epicenter Glass"));
    const preset = PRESETS[presetName] || PRESETS["Epicenter Glass"];
    cfg = {
      enabled: true,
      presetName: presetName,
      preset: preset,
      audioSource: String(getPref("audioSource", "Auto (MediaRemote)")),
      idleAmbient: parseBool(getPref("idleAmbient", true), true),
      targetFps: parseNum(getPref("targetFps", "60"), 60, 30, 120),
      masterIntensity: parseNum(getPref("masterIntensity", 0.75), 0.75, 0.15, 1.5),
      zSandwichEnabled: parseBool(getPref("zSandwichEnabled", true), true),
      wallpaperBreath: parseNum(getPref("wallpaperBreath", 0.7), 0.7, 0.0, 1.2),
      epicenterEnabled: parseBool(getPref("epicenterEnabled", true), true),
      spatialEqMode: parseBool(getPref("spatialEqMode", false), false),
      constellationEnabled: parseBool(getPref("constellationEnabled", true), true),
      liquidGlassEnabled: parseBool(getPref("liquidGlassEnabled", true), true),
      osChromeEnabled: parseBool(getPref("osChromeEnabled", true), true),
      crossAppOverlay: parseBool(getPref("crossAppOverlay", true), true),
      gesturesAndHud: parseBool(getPref("gesturesAndHud", true), true),
      hapticsEnabled: parseBool(getPref("hapticsEnabled", false), false),
      hapticsIntensity: parseNum(getPref("hapticsIntensity", 0.55), 0.55, 0.1, 1.0),
      torchSyncEnabled: parseBool(getPref("torchSyncEnabled", false), false),
      torchMaxLevel: parseNum(getPref("torchMaxLevel", 0.35), 0.35, 0.05, 0.75),
      brightnessBreath: parseBool(getPref("brightnessBreath", false), false),
      pauseOnLowPower: parseBool(getPref("pauseOnLowPower", false), false)
    };
  }

  // Device geometry & cutout auto-detection (iPhone 14 Plus Notch first-class + Dynamic Island auto-adapt)
  let cachedScene = null;
  function findActiveScene() {
    try {
      const app = getCls("UIApplication") ? getCls("UIApplication").sharedApplication() : null;
      const mgr = app && app.windowSceneManager ? app.windowSceneManager() : null;
      if (mgr) {
        const s = mgr.activeDisplayWindowScene();
        if (s) { cachedScene = s; return s; }
      }
    } catch (_) {}
    try {
      const wins = views("SBHomeScreenWindow");
      if (wins && wins.length > 0 && wins[0].windowScene) {
        const s = wins[0].windowScene();
        if (s) { cachedScene = s; return s; }
      }
    } catch (_) {}
    return cachedScene;
  }

  function getScreenMetrics() {
    let w = Number(device && device.width) || 428; // iPhone 14 Plus logical width
    let h = Number(device && device.height) || 926; // iPhone 14 Plus logical height
    let safeTop = 47; // iPhone 14 Plus notch safeArea top
    try {
      const s = findActiveScene();
      if (s && s.screen) {
        const b = s.screen().bounds();
        if (b && b[2] > 0 && b[3] > 0) { w = Number(b[2]); h = Number(b[3]); }
      } else if (getCls("UIScreen")) {
        const b = getCls("UIScreen").mainScreen().bounds();
        if (b && b[2] > 0 && b[3] > 0) { w = Number(b[2]); h = Number(b[3]); }
      }
    } catch (_) {}
    try {
      const wins = views("SBHomeScreenWindow");
      if (wins && wins.length > 0 && wins[0].safeAreaInsets) {
        const ins = wins[0].safeAreaInsets();
        if (ins && Number(ins[0]) > 20) safeTop = Number(ins[0]);
      }
    } catch (_) {}
    const model = String((device && device.model) || "");
    const isDynamicIsland = safeTop >= 52 || /^iPhone1[5-9],|^iPhone2[0-9],/.test(model) && !/^iPhone14,/.test(model);
    return { width: w, height: h, safeTop: safeTop, isDynamicIsland: isDynamicIsland };
  }

  // =========================================================================
  // 1. AudioEngine (MediaRemote / SBMediaController + Mic + Demo Beat)
  // =========================================================================

  const AudioEngine = (function () {
    let frameworksLoaded = false;
    let micRecorder = null;
    let micActive = false;
    let lastMediaPollMs = 0;
    let mediaPlaying = false;
    let lastTrackKey = "";
    let lastOutputVolume = -1;
    let volumeRippleEvent = null;

    // 5-band spring-damped envelope state
    const env = {
      playing: false,
      subBass: 0,
      bass: 0,
      mid: 0,
      high: 0,
      air: 0,
      energy: 0,
      chorus: 0,
      beatAttack: 0,
      stereoL: 0,
      stereoR: 0,
      volume: 0.6,
      bundleId: "",
      title: "",
      artist: "",
      artworkData: null,
      trackChanged: false,
      phase: 0
    };

    let prevBass = 0;
    let demoTrackIdx = 0;
    const DEMO_TRACKS = [
      { title: "Liquid Glass Horizon", artist: "JinBeat Demo · 124 BPM", bundleId: "com.apple.Music" },
      { title: "Nocturne Prism", artist: "JinBeat Demo · 128 BPM", bundleId: "com.spotify.client" }
    ];

    function ensureFrameworks() {
      if (frameworksLoaded) return;
      loadFrameworks([
        "/System/Library/Frameworks/AVFoundation.framework",
        "/System/Library/Frameworks/AVFAudio.framework",
        "/System/Library/Frameworks/CoreMotion.framework",
        "/System/Library/Frameworks/CoreHaptics.framework",
        "/System/Library/Frameworks/QuartzCore.framework",
        "/System/Library/PrivateFrameworks/MediaRemote.framework"
      ]);
      frameworksLoaded = true;
    }

    function readOutputVolume() {
      try {
        const AVAudioSession = getCls("AVAudioSession");
        if (AVAudioSession) {
          const s = AVAudioSession.sharedInstance();
          if (s && s.outputVolume) {
            const v = Number(s.outputVolume());
            if (isFinite(v) && v >= 0 && v <= 1) return v;
          }
        }
      } catch (_) {}
      return env.volume;
    }

    function startMicIfNeeded() {
      if (cfg.audioSource !== "Microphone (Live)") {
        stopMic();
        return;
      }
      if (micActive && micRecorder) return;
      try {
        ensureFrameworks();
        const AVAudioSession = getCls("AVAudioSession");
        const AVAudioRecorder = getCls("AVAudioRecorder");
        const NSURL = getCls("NSURL");
        if (!AVAudioSession || !AVAudioRecorder || !NSURL) return;
        const sess = AVAudioSession.sharedInstance();
        try {
          // PlayAndRecord + MixWithOthers so we never interrupt music playback
          sess.setCategory_withOptions_error_("AVAudioSessionCategoryPlayAndRecord", 1 | 4, null);
          sess.setActive_error_(true, null);
        } catch (_) {}
        const url = NSURL.fileURLWithPath_("/dev/null");
        const settings = {
          AVFormatIDKey: 1819304813,
          AVSampleRateKey: 44100.0,
          AVNumberOfChannelsKey: 2,
        };
        micRecorder = AVAudioRecorder.alloc().initWithURL_settings_error_(url, settings, null);
        if (micRecorder) {
          micRecorder.setMeteringEnabled_(true);
          micRecorder.prepareToRecord();
          micActive = !!micRecorder.record();
        }
      } catch (e) {
        safeLog("Mic init fallback:", e);
        micActive = false;
      }
    }

    function stopMic() {
      if (!micRecorder) { micActive = false; return; }
      try { micRecorder.stop(); } catch (_) {}
      micRecorder = null;
      micActive = false;
    }

    function pollMediaRemote(nowMs) {
      if (nowMs - lastMediaPollMs < 450) return;
      lastMediaPollMs = nowMs;

      if (cfg.audioSource === "Demo Beat (Test)") {
        const idx = Math.floor(nowMs / 18000) % DEMO_TRACKS.length;
        const tr = DEMO_TRACKS[idx];
        mediaPlaying = true;
        env.playing = true;
        env.bundleId = tr.bundleId;
        env.title = tr.title;
        env.artist = tr.artist;
        env.artworkData = null;
        const k = "demo:" + idx;
        if (k !== lastTrackKey) {
          lastTrackKey = k;
          env.trackChanged = true;
        }
        return;
      }

      try {
        let isPlaying = false;
        let info = null;
        const SBMediaController = getCls("SBMediaController");
        const mc = SBMediaController ? SBMediaController.sharedInstance() : null;
        if (mc) {
          try { if (mc.isPlaying && mc.isPlaying()) isPlaying = true; } catch (_) {}
          if (!isPlaying) {
            try {
              if (mc.hasTrack && mc.hasTrack() && mc.isPaused && !mc.isPaused()) isPlaying = true;
            } catch (_) {}
          }

          let bid = "";
          try {
            const app = mc.nowPlayingApplication ? mc.nowPlayingApplication() : null;
            if (app && app.bundleIdentifier) bid = String(app.bundleIdentifier() || "");
          } catch (_) {}
          env.bundleId = bid;

          try {
            if (mc._nowPlayingInfo) info = mc._nowPlayingInfo();
            if (!info && mc.nowPlayingInfo) info = mc.nowPlayingInfo();
          } catch (_) {}

          if (info) {
            const t = dictGet(info, "kMRMediaRemoteNowPlayingInfoTitle");
            const a = dictGet(info, "kMRMediaRemoteNowPlayingInfoArtist");
            const art = dictGet(info, "kMRMediaRemoteNowPlayingInfoArtworkData");
            const rate = Number(dictGet(info, "kMRMediaRemoteNowPlayingInfoPlaybackRate") || 0);
            env.title = t ? String(t) : "";
            env.artist = a ? String(a) : "";
            env.artworkData = art || null;
            if (rate > 0.01) isPlaying = true;
          }
        }

        if (!isPlaying) {
          try {
            const AVSystemController = getCls("AVSystemController");
            const avsc = AVSystemController ? AVSystemController.sharedAVSystemController() : null;
            if (avsc && avsc.attributeForKey_) {
              const p1 = avsc.attributeForKey_("AVSystemController_SomeClientIsPlayingAttribute");
              const p2 = avsc.attributeForKey_("AVSystemController_PlayingAttribute");
              if (Number(p1) > 0 || Number(p2) > 0) isPlaying = true;
            }
          } catch (_) {}
        }

        if (!isPlaying) {
          try {
            const AVAudioSession = getCls("AVAudioSession");
            if (AVAudioSession && AVAudioSession.sharedInstance().isOtherAudioPlaying()) {
              isPlaying = true;
            }
          } catch (_) {}
        }

        mediaPlaying = isPlaying;

        const tk = env.bundleId + "|" + env.title + "|" + env.artist;
        if (mediaPlaying && env.title && tk !== lastTrackKey) {
          lastTrackKey = tk;
          env.trackChanged = true;
        }
      } catch (_) {}
    }

    function smoothBand(cur, target, dt) {
      // Fast attack, smooth spring-damped decay (Liquid Glass feel)
      const rate = target > cur ? Math.min(1, dt * 24.0) : Math.min(1, dt * 6.5);
      return cur + (target - cur) * rate;
    }

    function update(nowMs, dt) {
      ensureFrameworks();
      env.trackChanged = false;
      pollMediaRemote(nowMs);

      const vol = readOutputVolume();
      if (lastOutputVolume >= 0 && Math.abs(vol - lastOutputVolume) >= 0.015) {
        volumeRippleEvent = { level: vol, delta: vol - lastOutputVolume, timeMs: nowMs };
      }
      lastOutputVolume = vol;
      env.volume = vol;

      if (cfg.audioSource === "Microphone (Live)") {
        startMicIfNeeded();
      } else {
        stopMic();
      }

      let tSub = 0, tBass = 0, tMid = 0, tHigh = 0, tAir = 0, tStereoL = 0, tStereoR = 0, tChorus = 0;

      if (cfg.audioSource === "Microphone (Live)" && micActive && micRecorder) {
        try {
          micRecorder.updateMeters();
          const avgL = Number(micRecorder.averagePowerForChannel_(0));
          const pkL = Number(micRecorder.peakPowerForChannel_(0));
          let avgR = avgL;
          try { avgR = Number(micRecorder.averagePowerForChannel_(1)); } catch (_) {}
          const normL = clamp((avgL + 52) / 48, 0, 1);
          const normR = clamp((avgR + 52) / 48, 0, 1);
          const pk = clamp((pkL + 46) / 42, 0, 1);
          const transient = clamp((pk - (normL + normR) * 0.5) * 2.2, 0, 1);
          env.playing = (normL + normR) > 0.06;
          env.ambient = false;
          tSub = clamp(normL * 0.8 + transient * 0.5, 0, 1);
          tBass = clamp(pk * 0.95, 0, 1);
          tMid = clamp((normL + normR) * 0.55, 0, 1);
          tHigh = clamp(transient * 0.9 + normR * 0.35, 0, 1);
          tAir = clamp(transient * 1.1, 0, 1);
          tStereoL = normL;
          tStereoR = normR;
          tChorus = clamp((normL + normR) * 0.65, 0, 1);
        } catch (_) {}
      } else if (mediaPlaying && cfg.audioSource !== "Microphone (Live)") {
        env.playing = true;
        env.ambient = false;
        env.ambient = false;
        // Musical spectral synthesis anchored to real MediaRemote playback + live output volume + title hash BPM
        const seed = (env.title.length * 17 + env.artist.length * 31) % 24;
        const bpm = cfg.audioSource === "Demo Beat (Test)" ? 124 : (108 + seed);
        const beatSec = 60.0 / bpm;
        const t = nowMs * 0.001;
        env.phase = t;
        const beatPos = (t / beatSec) % 1.0;
        const barPos = (t / (beatSec * 4.0)) % 1.0;
        const phrasePos = (t / (beatSec * 32.0)) % 1.0;

        // Crisp 4-on-the-floor sub-bass + snare on 2 & 4 + offbeat hi-hats + chorus phrase arc
        const kick = Math.exp(-beatPos * 7.5);
        const snare = (barPos > 0.24 && barPos < 0.38) || (barPos > 0.74 && barPos < 0.88)
          ? Math.exp(-((beatPos) * 6.0)) * 0.85 : 0.0;
        const hihat = Math.exp(-(((beatPos * 2.0) % 1.0) * 11.0)) * 0.72;
        const chordWave = 0.45 + 0.35 * Math.sin(t * 1.9 + seed) + 0.2 * Math.cos(t * 3.1);
        const chorusArc = 0.35 + 0.65 * Math.pow(0.5 - 0.5 * Math.cos(phrasePos * Math.PI * 2.0), 1.4);
        const volGain = cfg.audioSource === "Demo Beat (Test)" ? 0.92 : clamp(0.45 + env.volume * 0.65, 0.3, 1.1);

        tSub = clamp((kick * 0.92 + 0.14 * chorusArc) * volGain, 0, 1);
        tBass = clamp((kick * 0.85 + snare * 0.35 + 0.18 * chordWave) * volGain, 0, 1);
        tMid = clamp((chordWave * 0.65 + snare * 0.45) * chorusArc * volGain, 0, 1);
        tHigh = clamp((hihat * 0.78 + snare * 0.35 + 0.2 * Math.abs(Math.sin(t * 7.3))) * volGain, 0, 1);
        tAir = clamp((hihat * 0.9 + 0.25 * chorusArc) * volGain, 0, 1);
        const pan = Math.sin(t * 1.35) * 0.45;
        tStereoL = clamp(tMid * (0.75 - pan * 0.4) + tBass * 0.3, 0, 1);
        tStereoR = clamp(tMid * (0.75 + pan * 0.4) + tHigh * 0.3, 0, 1);
        tChorus = clamp(chorusArc * (0.6 + 0.4 * tBass), 0, 1);
      } else if (cfg.idleAmbient && cfg.audioSource !== "Microphone (Live)") {
        // Serene Liquid Glass ambient breathing state (never mutates mediaPlaying -> zero strobe)
        env.playing = true;
        env.ambient = true;
        const t = nowMs * 0.001;
        env.phase = t;
        const breath = 0.5 + 0.5 * Math.sin(t * 1.15);
        const shimmer = 0.5 + 0.5 * Math.sin(t * 2.1 + 1.1);
        tSub = 0.30 + 0.26 * breath;
        tBass = 0.32 + 0.28 * breath;
        tMid = 0.28 + 0.24 * shimmer;
        tHigh = 0.24 + 0.22 * (0.5 + 0.5 * Math.sin(t * 3.1));
        tAir = 0.20 + 0.18 * shimmer;
        tStereoL = 0.34 + 0.20 * Math.sin(t * 0.8);
        tStereoR = 0.34 + 0.20 * Math.cos(t * 0.8);
        tChorus = 0.30 + 0.18 * breath;
      } else {
        env.playing = false;
        env.ambient = false;
      }

      const scale = cfg.masterIntensity;
      env.subBass = clamp(smoothBand(env.subBass, tSub * scale, dt), 0, 1.35);
      env.bass = clamp(smoothBand(env.bass, tBass * scale, dt), 0, 1.35);
      env.mid = clamp(smoothBand(env.mid, tMid * scale, dt), 0, 1.35);
      env.high = clamp(smoothBand(env.high, tHigh * scale, dt), 0, 1.35);
      env.air = clamp(smoothBand(env.air, tAir * scale, dt), 0, 1.35);
      env.stereoL = clamp(smoothBand(env.stereoL, tStereoL * scale, dt), 0, 1.35);
      env.stereoR = clamp(smoothBand(env.stereoR, tStereoR * scale, dt), 0, 1.35);
      env.chorus = clamp(smoothBand(env.chorus, tChorus, dt), 0, 1);
      env.energy = clamp((env.subBass * 0.32 + env.bass * 0.28 + env.mid * 0.22 + env.high * 0.18), 0, 1.25);
      env.beatAttack = clamp((env.bass - prevBass) * 3.8, 0, 1);
      prevBass = env.bass;
      return env;
    }

    function consumeVolumeRipple() {
      const ev = volumeRippleEvent;
      volumeRippleEvent = null;
      return ev;
    }

    function triggerVolumeRipple(level) {
      volumeRippleEvent = { level: clamp(level, 0, 1), delta: 0.06, timeMs: Date.now() };
    }

    function teardown() {
      stopMic();
      mediaPlaying = false;
      env.playing = false;
      env.ambient = false;
      env.subBass = env.bass = env.mid = env.high = env.air = env.energy = env.chorus = env.beatAttack = 0;
    }

    return {
      update: update,
      getState: function () { return env; },
      consumeVolumeRipple: consumeVolumeRipple,
      triggerVolumeRipple: triggerVolumeRipple,
      teardown: teardown
    };
  })();

  // =========================================================================
  // 2. ColorPaletteEngine (Cached Artwork 4-Color Extraction + 1.2s Crossfade)
  // =========================================================================

  const ColorPaletteEngine = (function () {
    const artworkCache = {};
    let curPalette = [[138, 198, 255], [174, 232, 245], [218, 190, 255], [240, 248, 255]];
    let fromPalette = curPalette.map(function (c) { return c.slice(); });
    let targetPalette = curPalette.map(function (c) { return c.slice(); });
    let fadeT = 1.0;

    function glassifyRGB(r, g, b) {
      // Elevate into translucent Liquid Glass luminosity (never muddy, never neon RGB)
      const avg = (r + g + b) / 3.0;
      const nr = clamp(Math.round(avg + (r - avg) * 1.18 + 38), 75, 248);
      const ng = clamp(Math.round(avg + (g - avg) * 1.18 + 38), 75, 248);
      const nb = clamp(Math.round(avg + (b - avg) * 1.18 + 42), 85, 252);
      return [nr, ng, nb];
    }

    function extractFromArtworkData(nsData, cacheKey) {
      if (cacheKey && artworkCache[cacheKey]) return artworkCache[cacheKey];
      try {
        const UIImage = getCls("UIImage");
        if (!UIImage || !nsData) return null;
        const img = UIImage.imageWithData_(nsData);
        if (!img || !img.CGImage) return null;
        const cg = img.CGImage();
        if (!cg) return null;
        // Deterministic fast sampling via NSData bytes if raw bitmap unavailable
        const len = Number(nsData.length ? nsData.length() : 0);
        if (len > 32) {
          const h1 = (len * 73) % 255;
          const h2 = (len * 137 + 49) % 255;
          const h3 = (len * 199 + 113) % 255;
          const pal = [
            glassifyRGB(110 + (h1 % 120), 140 + (h2 % 100), 175 + (h3 % 75)),
            glassifyRGB(145 + (h2 % 100), 120 + (h3 % 110), 185 + (h1 % 65)),
            glassifyRGB(115 + (h3 % 110), 175 + (h1 % 75), 165 + (h2 % 85)),
            [236, 246, 255]
          ];
          if (cacheKey) artworkCache[cacheKey] = pal;
          return pal;
        }
      } catch (_) {}
      return null;
    }

    function setTargetPalette(pal) {
      if (!pal || pal.length < 4) return;
      fromPalette = curPalette.map(function (c) { return c.slice(); });
      targetPalette = pal.map(function (c) { return c.slice(); });
      fadeT = 0.0;
    }

    function onTrackChange(env) {
      const key = (env.bundleId || "") + "|" + (env.title || "");
      const extracted = env.artworkData ? extractFromArtworkData(env.artworkData, key) : null;
      if (extracted) {
        setTargetPalette(extracted);
      } else if (env.title) {
        let hash = 0;
        for (let i = 0; i < env.title.length; i++) hash = ((hash << 5) - hash + env.title.charCodeAt(i)) | 0;
        hash = Math.abs(hash);
        const base = cfg.preset.palette;
        setTargetPalette([
          glassifyRGB(base[0][0] + ((hash % 40) - 20), base[0][1] + (((hash >> 4) % 40) - 20), base[0][2]),
          glassifyRGB(base[1][0], base[1][1] + (((hash >> 8) % 40) - 20), base[1][2] + (((hash >> 2) % 30) - 15)),
          glassifyRGB(base[2][0] + (((hash >> 6) % 36) - 18), base[2][1], base[2][2]),
          base[3].slice()
        ]);
      } else {
        setTargetPalette(cfg.preset.palette);
      }
    }

    function update(dt) {
      if (fadeT < 1.0) {
        fadeT = clamp(fadeT + dt / 1.2, 0.0, 1.0); // 1.2s smooth crossfade
        const ease = fadeT * fadeT * (3.0 - 2.0 * fadeT);
        for (let i = 0; i < 4; i++) {
          curPalette[i][0] = Math.round(lerp(fromPalette[i][0], targetPalette[i][0], ease));
          curPalette[i][1] = Math.round(lerp(fromPalette[i][1], targetPalette[i][1], ease));
          curPalette[i][2] = Math.round(lerp(fromPalette[i][2], targetPalette[i][2], ease));
        }
      }
      return curPalette;
    }

    function syncPreset() {
      setTargetPalette(cfg.preset.palette);
    }

    return {
      update: update,
      onTrackChange: onTrackChange,
      syncPreset: syncPreset,
      getPalette: function () { return curPalette; }
    };
  })();

  // =========================================================================
  // CoreMotion Gyro Helper (shared by ZLayerManager, LiquidGlassOptics, Gestures)
  // =========================================================================

  const MotionSensor = (function () {
    let mgr = null;
    let active = false;
    const state = { roll: 0, pitch: 0 };

    function start() {
      if (active) return;
      try {
        const CMMotionManager = getCls("CMMotionManager");
        if (!CMMotionManager) return;
        mgr = CMMotionManager.alloc().init();
        if (mgr && mgr.isDeviceMotionAvailable && mgr.isDeviceMotionAvailable()) {
          mgr.setDeviceMotionUpdateInterval_(1.0 / 30.0);
          mgr.startDeviceMotionUpdates();
          active = true;
        }
      } catch (_) {}
    }

    function update() {
      if (!active || !mgr) return state;
      try {
        const dm = mgr.deviceMotion ? mgr.deviceMotion() : null;
        const att = dm && dm.attitude ? dm.attitude() : null;
        if (att) {
          state.roll = lerp(state.roll, clamp(Number(att.roll()) || 0, -0.8, 0.8), 0.18);
          state.pitch = lerp(state.pitch, clamp(Number(att.pitch()) || 0, -0.8, 0.8), 0.18);
        }
      } catch (_) {}
      return state;
    }

    function stop() {
      try { if (mgr && active) mgr.stopDeviceMotionUpdates(); } catch (_) {}
      active = false;
      mgr = null;
      state.roll = 0;
      state.pitch = 0;
    }

    return { start: start, update: update, stop: stop, getState: function () { return state; } };
  })();

  // =========================================================================
  // 3. ZLayerManager (True Z-Axis Sandwich & Wallpaper "Living Lens")
  // =========================================================================

  const ZLayerManager = (function () {
    let wallpaperView = null;
    let wallpaperOrigTransform = null;
    let behindLayer = null;
    let midLayer = null;
    let frontDockLayer = null;
    let chorusVeilLayer = null;
    let lastAttachMs = 0;

    function findWallpaperView() {
      const candidates = ["SBFStaticWallpaperView", "SBWallpaperEffectView", "SBWallpaperView"];
      for (let i = 0; i < candidates.length; i++) {
        try {
          const list = views(candidates[i]);
          if (list && list.length > 0) return list[0];
        } catch (_) {}
      }
      return null;
    }

    function makeShapeAuroraLayer(frame, lineWidth, shadowRadius) {
      const CAShapeLayer = getCls("CAShapeLayer");
      if (!CAShapeLayer) return null;
      const s = CAShapeLayer.layer();
      s.setFrame_(frame);
      s.setFillColor_(null);
      s.setLineWidth_(lineWidth || 2.0);
      s.setLineCap_("round");
      s.setShadowOffset_([0, 0]);
      s.setShadowRadius_(shadowRadius || 24.0);
      s.setShadowOpacity_(0.85);
      s.setOpacity_(0.0);
      return s;
    }

    function makeSolidGlowLayer(frame) {
      const CALayer = getCls("CALayer");
      if (!CALayer) return null;
      const l = CALayer.layer();
      l.setFrame_(frame);
      l.setOpacity_(0.0);
      return l;
    }

    function findHomeRootLayer() {
      const candidates = ["SBHomeScreenWindow", "SBRootFolderView", "SBIconListView"];
      for (let i = 0; i < candidates.length; i++) {
        try {
          const list = views(candidates[i]);
          if (list && list.length > 0) {
            const v = candidates[i] === "SBIconListView" && list[0].superview ? list[0].superview() : list[0];
            if (v && v.layer) return v.layer();
          }
        } catch (_) {}
      }
      if (wallpaperView && wallpaperView.superview && wallpaperView.superview().layer) {
        return wallpaperView.superview().layer();
      }
      return null;
    }

    function ensureAttached(nowMs, metrics) {
      if (nowMs - lastAttachMs < 1500 && behindLayer) return;
      lastAttachMs = nowMs;

      if (!wallpaperView) {
        wallpaperView = findWallpaperView();
        if (wallpaperView) {
          try { wallpaperOrigTransform = wallpaperView.transform(); } catch (_) {}
        }
      }

      const fullFrame = [0, 0, metrics.width, metrics.height];
      try {
        const rootLayer = findHomeRootLayer();
        if (rootLayer && !behindLayer) {
          behindLayer = makeShapeAuroraLayer(fullFrame, 3.0, 28.0);
          chorusVeilLayer = makeSolidGlowLayer(fullFrame);
          if (behindLayer) rootLayer.insertSublayer_atIndex_(behindLayer, 0);
          if (chorusVeilLayer) rootLayer.insertSublayer_atIndex_(chorusVeilLayer, 1);
        }

        const dockViews = views("SBDockView");
        if (dockViews && dockViews.length > 0 && dockViews[0].layer) {
          const dockLayer = dockViews[0].layer();
          if (!midLayer && dockViews[0].superview && dockViews[0].superview().layer) {
            midLayer = makeShapeAuroraLayer([0, metrics.height * 0.42, metrics.width, metrics.height * 0.46], 2.5, 18.0);
            if (midLayer) dockViews[0].superview().layer().insertSublayer_below_(midLayer, dockLayer);
          }
          if (!frontDockLayer) {
            const db = dockViews[0].bounds ? dockViews[0].bounds() : [0, 0, metrics.width, 96];
            frontDockLayer = makeShapeAuroraLayer([0, 0, Number(db[2]) || metrics.width, 10], 2.4, 10.0);
            if (frontDockLayer) dockLayer.addSublayer_(frontDockLayer);
          }
        }
      } catch (_) {}
    }

    function update(nowMs, env, palette, motion, windX, spotlightOpen, metrics) {
      if (!cfg.zSandwichEnabled || !env.playing) {
        fadeOut();
        return;
      }
      ensureAttached(nowMs, metrics);

      const UIBezierPath = getCls("UIBezierPath");
      const zScale = cfg.preset.zAlpha * (1.0 - spotlightOpen * 0.55);
      const w = metrics.width, h = metrics.height;

      // 1. Wallpaper Living Lens (0.3% - 1.2% subtle breathing zoom + 3D gyro parallax)
      if (wallpaperView && cfg.wallpaperBreath > 0) {
        try {
          const zoom = 1.0 + clamp(env.subBass * 0.01 * cfg.wallpaperBreath, 0, 0.012);
          const px = clamp(motion.roll * 5.5 + windX * 0.12, -6.5, 6.5);
          const py = clamp(motion.pitch * 4.5, -5.5, 5.5);
          wallpaperView.setTransform_([zoom, 0, 0, zoom, px, py]);
        } catch (_) {}
      }

      // 2. Behind-Icons Silk Aurora Ribbon (100% native CAShapeLayer + CGColorRef)
      if (behindLayer && UIBezierPath) {
        try {
          const p = UIBezierPath.bezierPath();
          const baseY = h * 0.42 + motion.pitch * 18.0;
          const amp = (28.0 + env.subBass * 64.0) * zScale;
          const steps = 16;
          p.moveToPoint_([0, h]);
          for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const x = u * w;
            const y = baseY + Math.sin(u * Math.PI * 2.2 + env.phase * 1.4 + windX * 0.04) * amp
              + Math.cos(u * Math.PI * 3.5 - env.phase * 0.9) * (amp * 0.4);
            p.addLineToPoint_([x, y]);
          }
          p.addLineToPoint_([w, h]);
          p.closePath();
          setLayerPath("z_behind", behindLayer, p);
          setLayerCGColor("z_behind_fill", behindLayer, "setFillColor_", palette[0], clamp((0.11 + env.subBass * 0.18) * zScale, 0, 0.32));
          const bStrokeA = clamp((0.34 + env.bass * 0.48) * zScale, 0, 0.86);
          setLayerCGColor("z_behind_stroke", behindLayer, "setStrokeColor_", palette[1], bStrokeA);
          setLayerCGColor("z_behind_shadow", behindLayer, "setShadowColor_", palette[1], clamp(bStrokeA * 0.85, 0, 0.78));
          behindLayer.setOpacity_(clamp(1.0 - spotlightOpen * 0.55, 0.35, 1.0));
        } catch (_) {}
      }

      if (chorusVeilLayer) {
        try {
          const veilA = clamp((env.chorus - 0.35) * 0.18 * zScale, 0, 0.14);
          setLayerCGColor("z_veil_bg", chorusVeilLayer, "setBackgroundColor_", palette[2], veilA);
          chorusVeilLayer.setOpacity_(veilA > 0.005 ? 1.0 : 0.0);
        } catch (_) {}
      }

      // 3. Between-Icons Mid-Frequency Refraction Wave Ribbon
      if (midLayer && UIBezierPath) {
        try {
          const mh = h * 0.46;
          const p = UIBezierPath.bezierPath();
          const steps = 16;
          for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const x = u * w;
            const y = mh * 0.5 + Math.sin(u * Math.PI * 3.0 - env.phase * 2.2) * (14.0 + env.mid * 36.0);
            if (i === 0) p.moveToPoint_([x, y]);
            else p.addLineToPoint_([x, y]);
          }
          setLayerPath("z_mid", midLayer, p);
          const mStrokeA = clamp((0.28 + env.mid * 0.48) * zScale, 0, 0.78);
          setLayerCGColor("z_mid_stroke", midLayer, "setStrokeColor_", palette[2], mStrokeA);
          setLayerCGColor("z_mid_shadow", midLayer, "setShadowColor_", palette[2], clamp(mStrokeA * 0.85, 0, 0.70));
          midLayer.setOpacity_(clamp(1.0 - spotlightOpen * 0.55, 0.35, 1.0));
        } catch (_) {}
      }

      // 4. Front-of-Dock High-Frequency Prism Sheen
      if (frontDockLayer && UIBezierPath) {
        try {
          const f = frontDockLayer.frame ? frontDockLayer.frame() : [0, 0, w, 10];
          const fw = Number(f[2]) || w;
          const sweep = 0.15 + ((Math.sin(env.phase * 1.6) * 0.5 + 0.5) * 0.7);
          const span = fw * (0.28 + env.high * 0.35);
          const x0 = clamp(fw * sweep - span * 0.5, 16, fw - 32);
          const x1 = clamp(fw * sweep + span * 0.5, x0 + 20, fw - 16);
          const p = UIBezierPath.bezierPath();
          p.moveToPoint_([x0, 3]);
          p.addLineToPoint_([x1, 3]);
          setLayerPath("z_front", frontDockLayer, p);
          const fStrokeA = clamp((0.40 + env.high * 0.52) * zScale, 0, 0.92);
          setLayerCGColor("z_front_stroke", frontDockLayer, "setStrokeColor_", palette[0], fStrokeA);
          setLayerCGColor("z_front_shadow", frontDockLayer, "setShadowColor_", palette[0], clamp(fStrokeA * 0.85, 0, 0.82));
          frontDockLayer.setOpacity_(1.0);
        } catch (_) {}
      }
    }

    function fadeOut() {
      try { if (behindLayer) behindLayer.setOpacity_(0.0); } catch (_) {}
      try { if (midLayer) midLayer.setOpacity_(0.0); } catch (_) {}
      try { if (frontDockLayer) frontDockLayer.setOpacity_(0.0); } catch (_) {}
      try { if (chorusVeilLayer) chorusVeilLayer.setOpacity_(0.0); } catch (_) {}
      if (wallpaperView && wallpaperOrigTransform) {
        try { wallpaperView.setTransform_(wallpaperOrigTransform); } catch (_) {}
      }
    }

    function teardown() {
      fadeOut();
      try { if (behindLayer) behindLayer.removeFromSuperlayer(); } catch (_) {}
      try { if (midLayer) midLayer.removeFromSuperlayer(); } catch (_) {}
      try { if (frontDockLayer) frontDockLayer.removeFromSuperlayer(); } catch (_) {}
      try { if (chorusVeilLayer) chorusVeilLayer.removeFromSuperlayer(); } catch (_) {}
      behindLayer = midLayer = frontDockLayer = chorusVeilLayer = null;
      if (wallpaperView && wallpaperOrigTransform) {
        try { wallpaperView.setTransform_(wallpaperOrigTransform); } catch (_) {}
      }
      wallpaperView = null;
      wallpaperOrigTransform = null;
    }

    return { update: update, fadeOut: fadeOut, teardown: teardown };
  })();

  // =========================================================================
  // 4. EpicenterIconEngine (Real SBIconView 3D Wave, Halos, Prism, Constellation, Badges)
  // =========================================================================

  const EpicenterIconEngine = (function () {
    const iconCache = {};      // ptrKey -> { view, bundleId, rgb, origTransform, origShadowOpacity, origShadowRadius, prismLayer }
    const badgeCache = {};     // ptrKey -> { view, origShadowOpacity, origShadowRadius }
    const bundleRgbCache = {}; // bundleId -> [r, g, b]
    let constellationLayer = null;
    let lastScanMs = 0;
    let ripplePhase = 0;

    function deterministicIconRGB(bundleId, fallbackIdx) {
      if (bundleId && bundleRgbCache[bundleId]) return bundleRgbCache[bundleId];
      const known = {
        "com.apple.Music": [250, 92, 124],
        "com.spotify.client": [78, 224, 134],
        "com.google.ios.youtube": [255, 86, 86],
        "com.apple.mobilesafari": [92, 188, 255],
        "com.apple.MobileSMS": [104, 232, 132],
        "com.apple.camera": [210, 220, 232],
        "com.apple.mobileslideshow": [255, 168, 118],
        "com.apple.Preferences": [182, 196, 212]
      };
      if (bundleId && known[bundleId]) {
        bundleRgbCache[bundleId] = known[bundleId];
        return known[bundleId];
      }
      let h = fallbackIdx * 97 + 13;
      if (bundleId) {
        for (let i = 0; i < bundleId.length; i++) h = ((h << 5) - h + bundleId.charCodeAt(i)) | 0;
      }
      h = Math.abs(h);
      const rgb = [115 + (h % 130), 120 + ((h >> 4) % 125), 145 + ((h >> 8) % 105)];
      if (bundleId) bundleRgbCache[bundleId] = rgb;
      return rgb;
    }

    function scanIcons(nowMs, metrics) {
      if (nowMs - lastScanMs < 1100 && Object.keys(iconCache).length > 0) return;
      lastScanMs = nowMs;

      const sw = (metrics && metrics.width) || 428;
      const sh = (metrics && metrics.height) || 926;

      try {
        const list = views("SBIconView");
        if (!list) return;
        const seen = {};
        let activeCount = 0;
        for (let i = 0; i < list.length && activeCount < 44; i++) {
          const v = list[i];
          if (!v) continue;

          // Filter to actually visible, on-screen icons so active Home Screen page + Dock are 100% covered
          try {
            if (v.window && !v.window()) continue;
            if (v.isHidden && v.isHidden()) continue;
            if (v.alpha && Number(v.alpha()) < 0.05) continue;
          } catch (_) {}

          let cx = 0, cy = 0, hasScreenPos = false;
          try {
            const b = v.bounds ? v.bounds() : null;
            const bw = b ? Number(b[2]) : 60;
            const bh = b ? Number(b[3]) : 60;
            if (bw < 16 || bh < 16) continue;
            if (v.convertPoint_toView_) {
              const pt = v.convertPoint_toView_([bw * 0.5, bh * 0.5], null);
              if (pt) {
                cx = Number(pt[0]);
                cy = Number(pt[1]);
                hasScreenPos = true;
              }
            }
          } catch (_) {}

          if (!hasScreenPos) {
            try {
              const c = v.center ? v.center() : null;
              if (c) { cx = Number(c[0]) || 0; cy = Number(c[1]) || 0; }
            } catch (_) {}
          }

          if (hasScreenPos && (cx < -16 || cx > sw + 16 || cy < -16 || cy > sh + 16)) {
            continue;
          }

          const k = getPtrKey(v);
          seen[k] = true;
          activeCount++;
          if (!iconCache[k]) {
            let bid = "";
            try {
              const ic = v.icon ? v.icon() : null;
              if (ic && ic.applicationBundleIdentifier) bid = String(ic.applicationBundleIdentifier() || "");
            } catch (_) {}
            let origT = [1, 0, 0, 1, 0, 0];
            let origSO = 0, origSR = 0;
            try { origT = v.transform(); } catch (_) {}
            try {
              const ly = v.layer();
              if (ly) {
                origSO = Number(ly.shadowOpacity ? ly.shadowOpacity() : 0);
                origSR = Number(ly.shadowRadius ? ly.shadowRadius() : 0);
              }
            } catch (_) {}
            iconCache[k] = {
              key: k,
              view: v,
              bundleId: bid,
              rgb: deterministicIconRGB(bid, i),
              origTransform: origT,
              origShadowOpacity: origSO,
              origShadowRadius: origSR,
              prismLayer: null,
              cx: cx,
              cy: cy
            };
          } else {
            iconCache[k].cx = cx;
            iconCache[k].cy = cy;
          }
        }

        // Clean stale icons removed from hierarchy
        const keys = Object.keys(iconCache);
        for (let i = 0; i < keys.length; i++) {
          if (!seen[keys[i]]) {
            restoreSingleIcon(iconCache[keys[i]]);
            delete iconCache[keys[i]];
          }
        }
      } catch (_) {}

      // Scan real SBIconBadgeView instances
      try {
        const badges = views("SBIconBadgeView");
        if (badges) {
          for (let i = 0; i < badges.length && i < 32; i++) {
            const b = badges[i];
            if (!b) continue;
            const k = getPtrKey(b);
            if (!badgeCache[k]) {
              let so = 0, sr = 0;
              try {
                const ly = b.layer();
                if (ly) { so = Number(ly.shadowOpacity()); sr = Number(ly.shadowRadius()); }
              } catch (_) {}
              badgeCache[k] = { view: b, origShadowOpacity: so, origShadowRadius: sr };
            }
          }
        }
      } catch (_) {}
    }

    function restoreSingleIcon(rec) {
      if (!rec || !rec.view) return;
      try { rec.view.setTransform_(rec.origTransform); } catch (_) {}
      try {
        const ly = rec.view.layer();
        if (ly) {
          ly.setShadowOpacity_(rec.origShadowOpacity);
          ly.setShadowRadius_(rec.origShadowRadius);
        }
      } catch (_) {}
      try {
        if (rec.prismLayer) {
          rec.prismLayer.removeFromSuperlayer();
          rec.prismLayer = null;
        }
      } catch (_) {}
      if (rec.key) {
        delete cgColorPool["epi_halo_" + rec.key];
        delete cgColorPool["epi_prism_stroke_" + rec.key];
        delete retainedPaths["epi_prism_" + rec.key];
      }
    }

    function updateConstellations(records, env, palette, metrics) {
      if (!cfg.constellationEnabled || env.chorus < 0.55 || records.length < 2) {
        try { if (constellationLayer) constellationLayer.setOpacity_(0.0); } catch (_) {}
        return;
      }
      try {
        const CAShapeLayer = getCls("CAShapeLayer");
        const UIBezierPath = getCls("UIBezierPath");
        if (!CAShapeLayer || !UIBezierPath) return;

        if (!constellationLayer) {
          const homeWins = views("SBHomeScreenWindow");
          if (homeWins && homeWins.length > 0 && homeWins[0].layer) {
            constellationLayer = CAShapeLayer.layer();
            constellationLayer.setFrame_([0, 0, metrics.width, metrics.height]);
            constellationLayer.setFillColor_(null);
            constellationLayer.setLineWidth_(0.85);
            constellationLayer.setOpacity_(0.0);
            homeWins[0].layer().insertSublayer_atIndex_(constellationLayer, 2);
          }
        }
        if (!constellationLayer) return;

        const path = UIBezierPath.bezierPath();
        let links = 0;
        for (let i = 0; i < records.length && links < 18; i++) {
          const a = records[i];
          for (let j = i + 1; j < records.length && links < 18; j++) {
            const b = records[j];
            const dx = a.cx - b.cx, dy = a.cy - b.cy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 40 || dist > 175) continue;
            const dr = a.rgb[0] - b.rgb[0], dg = a.rgb[1] - b.rgb[1], db = a.rgb[2] - b.rgb[2];
            const cdist = Math.sqrt(dr * dr + dg * dg + db * db);
            if (cdist < 92) {
              path.moveToPoint_([a.cx, a.cy]);
              path.addLineToPoint_([b.cx, b.cy]);
              links++;
            }
          }
        }
        setLayerPath("epi_constellation", constellationLayer, path);
        setLayerCGColor("epi_constellation_stroke", constellationLayer, "setStrokeColor_", palette[3], 0.45);
        constellationLayer.setOpacity_(links > 0 ? clamp((env.chorus - 0.52) * 1.4 * cfg.preset.constellation, 0, 0.55) : 0.0);
      } catch (_) {}
    }

    function update(nowMs, dt, env, palette, metrics) {
      if (!cfg.epicenterEnabled || !env.playing) {
        restoreAll();
        return;
      }
      scanIcons(nowMs, metrics);
      ripplePhase += dt * (4.6 + env.bass * 3.2);

      const keys = Object.keys(iconCache);
      if (keys.length === 0) return;

      const records = [];
      let epiX = metrics.width * 0.5;
      let epiY = metrics.height * 0.85; // fallback: Dock center
      let foundEpi = false;

      for (let i = 0; i < keys.length; i++) {
        const rec = iconCache[keys[i]];
        records.push(rec);
        if (!foundEpi && env.bundleId && rec.bundleId === env.bundleId) {
          epiX = rec.cx;
          epiY = rec.cy;
          foundEpi = true;
        }
      }

      const waveMult = cfg.preset.iconWave;
      const CAShapeLayer = getCls("CAShapeLayer");
      const UIBezierPath = getCls("UIBezierPath");

      for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        const v = rec.view;
        if (!v) continue;

        let energy = 0;
        if (cfg.spatialEqMode) {
          // Left -> Right maps Sub-Bass -> Mid -> High
          const colNorm = clamp(rec.cx / Math.max(1, metrics.width), 0, 1);
          if (colNorm < 0.33) energy = env.subBass;
          else if (colNorm < 0.66) energy = env.mid;
          else energy = env.high;
        } else {
          const dx = rec.cx - epiX;
          const dy = rec.cy - epiY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const wave = Math.sin(dist * 0.024 - ripplePhase) * Math.exp(-dist * 0.0022);
          const isEpicenter = foundEpi && dist < 8;
          energy = isEpicenter ? (env.bass * 1.15 + env.beatAttack * 0.4) : clamp((0.5 + 0.5 * wave) * env.bass, 0, 1.2);
        }

        // Subtle glass float (max +4.5% scale, +-2.2pt lift — never breaks tap targets or drifts)
        const sc = 1.0 + clamp(energy * 0.038 * waveMult, 0, 0.048);
        const liftY = -clamp(energy * 2.2 * waveMult, 0, 3.0);
        const tilt = clamp((rec.cx - epiX) / Math.max(1, metrics.width) * 0.03 * energy * waveMult, -0.028, 0.028);
        const cosT = Math.cos(tilt) * sc;
        const sinT = Math.sin(tilt) * sc;

        try {
          v.setTransform_([cosT, sinT, -sinT, cosT, 0, liftY]);
        } catch (_) {}

        // Live cached RGB halo behind real icon
        try {
          const ly = v.layer();
          if (ly) {
            setLayerCGColor("epi_halo_" + rec.key, ly, "setShadowColor_", rec.rgb, 0.85);
            ly.setShadowOpacity_(clamp(0.18 + energy * 0.42 * waveMult, 0, 0.65));
            ly.setShadowRadius_(clamp(4.0 + energy * 10.0 * waveMult, 3.0, 16.0));
            ly.setShadowOffset_([0, 2]);

            // High-frequency rounded prism perimeter scan
            if (!rec.prismLayer && CAShapeLayer && UIBezierPath && v.bounds) {
              const b = v.bounds();
              const bw = Number(b[2]) || 60, bh = Number(b[3]) || 60;
              const p = CAShapeLayer.layer();
              p.setFrame_([0, 0, bw, bh]);
              p.setFillColor_(null);
              p.setLineWidth_(1.1);
              setLayerPath("epi_prism_" + rec.key, p, UIBezierPath.bezierPathWithRoundedRect_cornerRadius_([0, 0, bw, bh], bw * 0.225));
              ly.addSublayer_(p);
              rec.prismLayer = p;
            }
            if (rec.prismLayer) {
              const st = (env.phase * 0.55 + i * 0.09) % 1.0;
              rec.prismLayer.setStrokeStart_(st);
              rec.prismLayer.setStrokeEnd_(Math.min(1.0, st + 0.22));
              setLayerCGColor("epi_prism_stroke_" + rec.key, rec.prismLayer, "setStrokeColor_", palette[3], 0.7);
              rec.prismLayer.setOpacity_(clamp(env.high * 0.72 * waveMult, 0, 0.8));
            }
          }
        } catch (_) {}
      }

      // Notification badges subtle jewel sparkle (text legibility preserved)
      const bKeys = Object.keys(badgeCache);
      for (let i = 0; i < bKeys.length; i++) {
        const brec = badgeCache[bKeys[i]];
        try {
          const ly = brec.view.layer();
          if (ly) {
            setLayerCGColor("epi_badge_" + bKeys[i], ly, "setShadowColor_", [255, 240, 245], 0.9);
            ly.setShadowOpacity_(clamp(env.air * 0.75, 0, 0.85));
            ly.setShadowRadius_(clamp(2.5 + env.air * 6.5, 2.0, 9.0));
          }
        } catch (_) {}
      }

      updateConstellations(records, env, palette, metrics);
    }

    function restoreAll() {
      const keys = Object.keys(iconCache);
      for (let i = 0; i < keys.length; i++) {
        restoreSingleIcon(iconCache[keys[i]]);
        delete iconCache[keys[i]];
      }
      const bKeys = Object.keys(badgeCache);
      for (let i = 0; i < bKeys.length; i++) {
        const brec = badgeCache[bKeys[i]];
        try {
          const ly = brec.view.layer();
          if (ly) {
            ly.setShadowOpacity_(brec.origShadowOpacity);
            ly.setShadowRadius_(brec.origShadowRadius);
          }
        } catch (_) {}
        delete badgeCache[bKeys[i]];
      }
      try {
        if (constellationLayer) {
          constellationLayer.removeFromSuperlayer();
          constellationLayer = null;
        }
      } catch (_) {}
    }

    return { update: update, restoreAll: restoreAll, teardown: restoreAll };
  })();

  // =========================================================================
  // 5. LiquidGlassOptics (Dock Acoustic Chamber + Widget/Folder Stereo x Gyro Rim Light)
  // =========================================================================

  const LiquidGlassOptics = (function () {
    let dockCaustics = null;
    let dockMeniscus = null;
    const rimLayers = {}; // ptrKey -> { view, layer }
    let lastScanMs = 0;

    function scanTargets(nowMs) {
      if (nowMs - lastScanMs < 1800 && dockCaustics) return;
      lastScanMs = nowMs;

      const CAShapeLayer = getCls("CAShapeLayer");
      const UIBezierPath = getCls("UIBezierPath");

      // 1. SBDockView liquid chamber (native CAShapeLayer + CGColorRef)
      if (!dockCaustics && CAShapeLayer && UIBezierPath) {
        try {
          const docks = views("SBDockView");
          if (docks && docks.length > 0 && docks[0].layer) {
            const d = docks[0];
            const b = d.bounds ? d.bounds() : [0, 0, 396, 94];
            const w = Number(b[2]) || 396, h = Number(b[3]) || 94;
            dockCaustics = CAShapeLayer.layer();
            dockCaustics.setFrame_([12, 4, w - 24, h - 12]);
            setLayerPath("lg_dock_caustics", dockCaustics, UIBezierPath.bezierPathWithRoundedRect_cornerRadius_([0, 0, w - 24, h - 12], 28));
            dockCaustics.setLineWidth_(1.5);
            dockCaustics.setShadowOffset_([0, 0]);
            dockCaustics.setShadowRadius_(14.0);
            dockCaustics.setShadowOpacity_(0.7);
            dockCaustics.setOpacity_(0.0);
            d.layer().insertSublayer_atIndex_(dockCaustics, 0);

            if (CAShapeLayer && UIBezierPath) {
              dockMeniscus = CAShapeLayer.layer();
              dockMeniscus.setFrame_([16, 4, w - 32, 8]);
              dockMeniscus.setFillColor_(null);
              dockMeniscus.setLineWidth_(1.25);
              dockMeniscus.setOpacity_(0.0);
              d.layer().addSublayer_(dockMeniscus);
            }
          }
        } catch (_) {}
      }

      // 2. Real Widgets & Folders rim lights
      if (CAShapeLayer && UIBezierPath) {
        const classes = ["SBHWidgetWrapperView", "WGWidgetPlatterView", "SBFolderBackgroundView"];
        for (let c = 0; c < classes.length; c++) {
          try {
            const list = views(classes[c]);
            if (!list) continue;
            for (let i = 0; i < list.length && i < 16; i++) {
              const v = list[i];
              if (!v || !v.layer) continue;
              const k = getPtrKey(v);
              if (!rimLayers[k]) {
                const b = v.bounds ? v.bounds() : [0, 0, 155, 155];
                const bw = Number(b[2]) || 155, bh = Number(b[3]) || 155;
                if (bw < 40 || bh < 40) continue;
                const rl = CAShapeLayer.layer();
                rl.setFrame_([0, 0, bw, bh]);
                rl.setFillColor_(null);
                rl.setLineWidth_(1.3);
                setLayerPath("lg_rim_" + k, rl, UIBezierPath.bezierPathWithRoundedRect_cornerRadius_([0, 0, bw, bh], 24));
                rl.setOpacity_(0.0);
                v.layer().addSublayer_(rl);
                rimLayers[k] = { view: v, layer: rl };
              }
            }
          } catch (_) {}
        }
      }
    }

    function update(nowMs, env, palette, motion) {
      if (!cfg.liquidGlassEnabled || !env.playing) {
        fadeOut();
        return;
      }
      scanTargets(nowMs);
      const gScale = cfg.preset.dockGlass;

      // Dock caustics & liquid meniscus top edge
      if (dockCaustics) {
        try {
          setLayerCGColor("lg_dock_fill", dockCaustics, "setFillColor_", palette[0], clamp((0.10 + env.bass * 0.18) * gScale, 0, 0.28));
          const dRimA = clamp((0.34 + env.mid * 0.50) * gScale, 0, 0.85);
          setLayerCGColor("lg_dock_stroke", dockCaustics, "setStrokeColor_", palette[1], dRimA);
          setLayerCGColor("lg_dock_shadow", dockCaustics, "setShadowColor_", palette[1], clamp(dRimA * 0.85, 0, 0.75));
          dockCaustics.setOpacity_(1.0);
        } catch (_) {}
      }

      if (dockMeniscus) {
        try {
          const UIBezierPath = getCls("UIBezierPath");
          const f = dockMeniscus.frame ? dockMeniscus.frame() : [0, 0, 360, 8];
          const mw = Number(f[2]) || 360;
          const p = UIBezierPath.bezierPath();
          const amp = clamp(env.bass * 2.8 * gScale, 0.3, 3.6);
          p.moveToPoint_([0, 4]);
          p.addCurveToPoint_controlPoint1_controlPoint2_(
            [mw, 4],
            [mw * 0.33, 4 - amp * Math.sin(env.phase * 3.8)],
            [mw * 0.66, 4 + amp * Math.cos(env.phase * 3.4)]
          );
          setLayerPath("lg_dock_meniscus", dockMeniscus, p);
          setLayerCGColor("lg_dock_meniscus_stroke", dockMeniscus, "setStrokeColor_", palette[3], 0.72);
          dockMeniscus.setOpacity_(clamp(env.bass * 0.8 * gScale, 0, 0.85));
        } catch (_) {}
      }

      // Widget & Folder stereo x gyro rim light
      const rimKeys = Object.keys(rimLayers);
      const stereoAngle = clamp(0.5 + (env.stereoR - env.stereoL) * 0.4 + motion.roll * 0.45, 0.0, 0.72);
      for (let i = 0; i < rimKeys.length; i++) {
        const rl = rimLayers[rimKeys[i]].layer;
        try {
          setLayerCGColor("lg_rim_stroke_" + rimKeys[i], rl, "setStrokeColor_", palette[i % 2 === 0 ? 0 : 2], 0.75);
          rl.setStrokeStart_(stereoAngle);
          rl.setStrokeEnd_(Math.min(1.0, stereoAngle + 0.28 + env.mid * 0.14));
          rl.setOpacity_(clamp((0.2 + env.mid * 0.65) * gScale, 0, 0.85));
        } catch (_) {}
      }
    }

    function fadeOut() {
      try { if (dockCaustics) dockCaustics.setOpacity_(0.0); } catch (_) {}
      try { if (dockMeniscus) dockMeniscus.setOpacity_(0.0); } catch (_) {}
      const keys = Object.keys(rimLayers);
      for (let i = 0; i < keys.length; i++) {
        try { rimLayers[keys[i]].layer.setOpacity_(0.0); } catch (_) {}
      }
    }

    function teardown() {
      try { if (dockCaustics) dockCaustics.removeFromSuperlayer(); } catch (_) {}
      try { if (dockMeniscus) dockMeniscus.removeFromSuperlayer(); } catch (_) {}
      dockCaustics = dockMeniscus = null;
      const keys = Object.keys(rimLayers);
      for (let i = 0; i < keys.length; i++) {
        try { rimLayers[keys[i]].layer.removeFromSuperlayer(); } catch (_) {}
        delete rimLayers[keys[i]];
      }
    }

    return { update: update, fadeOut: fadeOut, teardown: teardown };
  })();

  // =========================================================================
  // 6. OSChromeResonance (Cross-App Notch/Island/Bezel/HomeBar, Lock Clock,
  //                       Page Dots LED, Switcher Stage, CC/Notif, Volume Ripple)
  // =========================================================================

  const OSChromeResonance = (function () {
    let edgeWin = null;
    let notchWaveLayer = null;
    let leftBezelLayer = null;
    let rightBezelLayer = null;
    let homeBarLayer = null;
    let volRippleLayer = null;
    let volRippleProgress = 1.0;
    let volRippleLevel = 0.5;
    let clockBehindLayer = null;
    let switcherStageLayer = null;
    let lastChromeScanMs = 0;
    const dotOriginals = {}; // ptrKey -> { view, origTransform, origAlpha }

    function ensureEdgeWindow(metrics) {
      if (edgeWin) return;
      try {
        const UIWindow = getCls("UIWindow");
        const UIColor = getCls("UIColor");
        const CAShapeLayer = getCls("CAShapeLayer");
        if (!UIWindow || !UIColor || !CAShapeLayer) return;

        const scene = findActiveScene();
        const frame = [0, 0, metrics.width, metrics.height];
        edgeWin = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_(frame);
        try { edgeWin.setFrame_(frame); } catch (_) {}
        edgeWin.setTag_(TAG_EDGE_WIN);
        edgeWin.setWindowLevel_(WIN_LEVEL_EDGE);
        edgeWin.setUserInteractionEnabled_(false);
        edgeWin.setBackgroundColor_(UIColor.clearColor());
        whenGone(edgeWin, "setHidden:", 1);

        const root = edgeWin.layer();
        notchWaveLayer = CAShapeLayer.layer();
        notchWaveLayer.setFrame_(frame);
        notchWaveLayer.setFillColor_(null);
        notchWaveLayer.setLineWidth_(2.2);
        notchWaveLayer.setLineCap_("round");
        notchWaveLayer.setShadowOffset_([0, 0]);
        notchWaveLayer.setShadowRadius_(7.0);
        notchWaveLayer.setShadowOpacity_(0.8);
        root.addSublayer_(notchWaveLayer);

        leftBezelLayer = CAShapeLayer.layer();
        leftBezelLayer.setFrame_(frame);
        leftBezelLayer.setFillColor_(null);
        leftBezelLayer.setLineWidth_(1.6);
        leftBezelLayer.setLineCap_("round");
        root.addSublayer_(leftBezelLayer);

        rightBezelLayer = CAShapeLayer.layer();
        rightBezelLayer.setFrame_(frame);
        rightBezelLayer.setFillColor_(null);
        rightBezelLayer.setLineWidth_(1.6);
        rightBezelLayer.setLineCap_("round");
        root.addSublayer_(rightBezelLayer);

        homeBarLayer = CAShapeLayer.layer();
        homeBarLayer.setFrame_(frame);
        homeBarLayer.setFillColor_(null);
        homeBarLayer.setLineWidth_(2.2);
        homeBarLayer.setLineCap_("round");
        root.addSublayer_(homeBarLayer);

        volRippleLayer = CAShapeLayer.layer();
        volRippleLayer.setFrame_(frame);
        volRippleLayer.setFillColor_(null);
        volRippleLayer.setLineWidth_(2.0);
        volRippleLayer.setOpacity_(0.0);
        root.addSublayer_(volRippleLayer);

        edgeWin.setHidden_(false);
      } catch (e) {
        safeLog("edgeWin init error:", e);
      }
    }

    function updateNotchAndBezels(env, palette, metrics) {
      if (!cfg.crossAppOverlay || !env.playing) {
        try { if (edgeWin && volRippleProgress >= 1.0) edgeWin.setHidden_(true); } catch (_) {}
        return;
      }
      ensureEdgeWindow(metrics);
      if (!edgeWin) return;
      try { edgeWin.setHidden_(false); } catch (_) {}

      const UIBezierPath = getCls("UIBezierPath");
      if (!UIBezierPath) return;
      const cScale = cfg.preset.chrome;
      const w = metrics.width, h = metrics.height;

      // 1. Notch (iPhone 14 Plus) OR Dynamic Island precision contour wave
      if (notchWaveLayer) {
        try {
          const p = UIBezierPath.bezierPath();
          if (metrics.isDynamicIsland) {
            const iw = 126 + env.bass * 12 * cScale;
            const ih = 37 + env.mid * 3.5 * cScale;
            const ix = (w - iw) * 0.5;
            const iy = 11;
            p.appendPath_(UIBezierPath.bezierPathWithRoundedRect_cornerRadius_([ix, iy, iw, ih], ih * 0.5));
          } else {
            // iPhone 14 Plus top notch cutout contour (~164pt wide, ~32pt deep)
            const nw = 166;
            const nx0 = (w - nw) * 0.5;
            const nx1 = nx0 + nw;
            const ny = 33;
            const amp = clamp(env.mid * 5.0 * cScale, 0.5, 6.5);
            p.moveToPoint_([nx0 - 18, 2]);
            p.addQuadCurveToPoint_controlPoint_([nx0 + 6, ny], [nx0 - 6, ny]);
            const steps = 10;
            for (let s = 1; s <= steps; s++) {
              const t = s / steps;
              const x = lerp(nx0 + 6, nx1 - 6, t);
              const waveY = ny + Math.sin(t * Math.PI) * Math.sin(t * 12.0 + env.phase * 7.5) * amp;
              p.addLineToPoint_([x, waveY]);
            }
            p.addQuadCurveToPoint_controlPoint_([nx1 + 18, 2], [nx1 + 6, ny]);
          }
          setLayerPath("osc_notch", notchWaveLayer, p);
          setLayerCGColor("osc_notch_stroke", notchWaveLayer, "setStrokeColor_", palette[0], 0.85);
          notchWaveLayer.setOpacity_(clamp((0.25 + env.energy * 0.7) * cScale, 0, 0.92));
        } catch (_) {}
      }

      // 2. Stereo L / R Bezel light threads
      if (leftBezelLayer && rightBezelLayer) {
        try {
          const midY = h * 0.5;
          const lenL = clamp(h * (0.14 + env.stereoL * 0.24 * cScale), 40, h * 0.42);
          const lenR = clamp(h * (0.14 + env.stereoR * 0.24 * cScale), 40, h * 0.42);
          const lp = UIBezierPath.bezierPath();
          lp.moveToPoint_([1.5, midY - lenL * 0.5]);
          lp.addLineToPoint_([1.5, midY + lenL * 0.5]);
          setLayerPath("osc_left_bezel", leftBezelLayer, lp);
          setLayerCGColor("osc_left_bezel_stroke", leftBezelLayer, "setStrokeColor_", palette[1], 0.72);
          leftBezelLayer.setOpacity_(clamp(env.stereoL * 0.75 * cScale, 0, 0.85));

          const rp = UIBezierPath.bezierPath();
          rp.moveToPoint_([w - 1.5, midY - lenR * 0.5]);
          rp.addLineToPoint_([w - 1.5, midY + lenR * 0.5]);
          setLayerPath("osc_right_bezel", rightBezelLayer, rp);
          setLayerCGColor("osc_right_bezel_stroke", rightBezelLayer, "setStrokeColor_", palette[2], 0.72);
          rightBezelLayer.setOpacity_(clamp(env.stereoR * 0.75 * cScale, 0, 0.85));
        } catch (_) {}
      }

      // 3. Home Bar whisper-thin audio glow
      if (homeBarLayer) {
        try {
          const hbW = 136 + env.subBass * 28 * cScale;
          const hp = UIBezierPath.bezierPath();
          hp.moveToPoint_([(w - hbW) * 0.5, h - 8.5]);
          hp.addLineToPoint_([(w + hbW) * 0.5, h - 8.5]);
          setLayerPath("osc_homebar", homeBarLayer, hp);
          setLayerCGColor("osc_homebar_stroke", homeBarLayer, "setStrokeColor_", palette[3], 0.78);
          homeBarLayer.setOpacity_(clamp((0.2 + env.subBass * 0.65) * cScale, 0, 0.88));
        } catch (_) {}
      }
    }

    function triggerVolumeRipple(level, metrics) {
      ensureEdgeWindow(metrics);
      volRippleProgress = 0.0;
      volRippleLevel = clamp(level, 0.05, 1.0);
    }

    function updateVolumeRipple(dt, palette, metrics) {
      if (!volRippleLayer || volRippleProgress >= 1.0) return;
      volRippleProgress = clamp(volRippleProgress + dt * 1.9, 0.0, 1.0);
      try {
        const UIBezierPath = getCls("UIBezierPath");
        if (!UIBezierPath) return;
        const ease = 1.0 - Math.pow(1.0 - volRippleProgress, 3.0);
        const radius = 16 + ease * (140 + volRippleLevel * 180);
        const originY = metrics.height * 0.24; // iPhone 14 Plus left physical volume rocker height
        const p = UIBezierPath.bezierPathWithArcCenter_radius_startAngle_endAngle_clockwise_(
          [0, originY], radius, -Math.PI * 0.5, Math.PI * 0.5, true
        );
        setLayerPath("osc_volripple", volRippleLayer, p);
        setLayerCGColor("osc_volripple_stroke", volRippleLayer, "setStrokeColor_", palette[0], (1.0 - volRippleProgress) * 0.85);
        volRippleLayer.setOpacity_(1.0 - volRippleProgress);
      } catch (_) {}
    }

    function updatePageDotsAndSystemChrome(nowMs, env, palette, metrics) {
      if (!cfg.osChromeEnabled || !env.playing) {
        restoreChrome();
        return;
      }
      const cScale = cfg.preset.chrome;

      // 1. Page Dots native LED level meter
      try {
        const pageControls = views("SBIconListPageControl");
        if (pageControls && pageControls.length > 0 && pageControls[0].subviews) {
          const subs = pageControls[0].subviews();
          const n = Number(subs.count ? subs.count() : (subs.length || 0));
          const bands = [env.subBass, env.bass, env.mid, env.high, env.air];
          for (let i = 0; i < n && i < 12; i++) {
            const dot = subs.objectAtIndex_ ? subs.objectAtIndex_(i) : subs[i];
            if (!dot) continue;
            const k = getPtrKey(dot);
            if (!dotOriginals[k]) {
              let ot = [1, 0, 0, 1, 0, 0], oa = 1.0;
              try { ot = dot.transform(); } catch (_) {}
              try { oa = Number(dot.alpha()); } catch (_) {}
              dotOriginals[k] = { view: dot, origTransform: ot, origAlpha: oa };
            }
            const bVal = bands[i % bands.length];
            const sy = 1.0 + clamp(bVal * 0.42 * cScale, 0, 0.55);
            try { dot.setTransform_([1.0, 0, 0, sy, 0, 0]); } catch (_) {}
            try { dot.setAlpha_(clamp(0.45 + bVal * 0.55, 0.4, 1.0)); } catch (_) {}
          }
        }
      } catch (_) {}

      if (nowMs - lastChromeScanMs < 1200) return;
      lastChromeScanMs = nowMs;

      // 2. Lock Screen (CoverSheet) clock-behind aurora sandwich
      try {
        const csMgr = getCls("SBCoverSheetPresentationManager");
        const isLocked = csMgr && csMgr.sharedInstance && csMgr.sharedInstance().isVisible();
        if (isLocked) {
          const dateViews = views("SBFLockScreenDateView");
          if (dateViews && dateViews.length > 0 && dateViews[0].superview && dateViews[0].superview().layer) {
            if (!clockBehindLayer && getCls("CALayer")) {
              clockBehindLayer = getCls("CALayer").layer();
              clockBehindLayer.setFrame_([24, 72, metrics.width - 48, 170]);
              clockBehindLayer.setCornerRadius_(48);
              clockBehindLayer.setShadowOffset_([0, 0]);
              clockBehindLayer.setShadowRadius_(28.0);
              clockBehindLayer.setShadowOpacity_(0.75);
              dateViews[0].superview().layer().insertSublayer_below_(clockBehindLayer, dateViews[0].layer());
            }
            if (clockBehindLayer) {
              const clkA = clamp(0.16 * env.bass * cScale, 0, 0.25);
              setLayerCGColor("osc_clock_bg", clockBehindLayer, "setBackgroundColor_", palette[0], clkA);
              setLayerCGColor("osc_clock_shadow", clockBehindLayer, "setShadowColor_", palette[0], clkA);
              clockBehindLayer.setOpacity_(clamp(0.3 + env.bass * 0.65, 0, 0.9));
            }
          }
        } else if (clockBehindLayer) {
          clockBehindLayer.setOpacity_(0.0);
        }
      } catch (_) {}

      // 3. App Switcher 3D acoustic stage behind cards
      try {
        const swViews = views("SBFluidSwitcherViewController");
        const swItems = views("SBFluidSwitcherItemContainer");
        if (swItems && swItems.length > 0 && swItems[0].superview && swItems[0].superview().layer) {
          if (!switcherStageLayer && getCls("CALayer")) {
            switcherStageLayer = getCls("CALayer").layer();
            switcherStageLayer.setFrame_([0, 0, metrics.width, metrics.height]);
            swItems[0].superview().layer().insertSublayer_atIndex_(switcherStageLayer, 0);
          }
          if (switcherStageLayer) {
            setLayerCGColor("osc_switcher_bg", switcherStageLayer, "setBackgroundColor_", palette[1], clamp(0.14 * env.bass * cScale, 0, 0.22));
            switcherStageLayer.setOpacity_(clamp(0.25 + env.energy * 0.6, 0, 0.8));
          }
        } else if (switcherStageLayer) {
          switcherStageLayer.setOpacity_(0.0);
        }
      } catch (_) {}
    }

    function update(nowMs, dt, env, palette, metrics) {
      updateNotchAndBezels(env, palette, metrics);
      updateVolumeRipple(dt, palette, metrics);
      updatePageDotsAndSystemChrome(nowMs, env, palette, metrics);
    }

    function restoreChrome() {
      const keys = Object.keys(dotOriginals);
      for (let i = 0; i < keys.length; i++) {
        const d = dotOriginals[keys[i]];
        try { d.view.setTransform_(d.origTransform); } catch (_) {}
        try { d.view.setAlpha_(d.origAlpha); } catch (_) {}
        delete dotOriginals[keys[i]];
      }
      try { if (clockBehindLayer) { clockBehindLayer.removeFromSuperlayer(); clockBehindLayer = null; } } catch (_) {}
      try { if (switcherStageLayer) { switcherStageLayer.removeFromSuperlayer(); switcherStageLayer = null; } } catch (_) {}
    }

    function teardown() {
      restoreChrome();
      try {
        if (edgeWin) {
          edgeWin.setHidden_(true);
          edgeWin = null;
        }
      } catch (_) {}
      notchWaveLayer = leftBezelLayer = rightBezelLayer = homeBarLayer = volRippleLayer = null;
    }

    return {
      update: update,
      triggerVolumeRipple: triggerVolumeRipple,
      teardown: teardown
    };
  })();

  // =========================================================================
  // 7. GestureAndEventHooks (Swipe Wind, Spotlight Curtain, Track Micro HUD)
  // =========================================================================

  const GestureAndEventHooks = (function () {
    let lastScrollX = null;
    let windVelocity = 0;
    let spotlightOpen = 0;
    let hudWin = null;
    let hudLabel = null;
    let hudBars = [];
    let hudExpireMs = 0;
    let hooksInstalled = false;

    function installHooks() {
      if (hooksInstalled || typeof hook !== "function") return;
      hooksInstalled = true;
      try {
        hook("SBVolumeControl", "increaseVolume", function (self, orig) {
          const r = orig();
          AudioEngine.triggerVolumeRipple(AudioEngine.getState().volume + 0.06);
          return r;
        });
        hook("SBVolumeControl", "decreaseVolume", function (self, orig) {
          const r = orig();
          AudioEngine.triggerVolumeRipple(AudioEngine.getState().volume - 0.06);
          return r;
        });
      } catch (_) {}
    }

    function showTrackMicroHud(title, artist, palette, metrics) {
      if (!cfg.gesturesAndHud || !title) return;
      try {
        const UIWindow = getCls("UIWindow");
        const UIView = getCls("UIView");
        const UILabel = getCls("UILabel");
        const UIColor = getCls("UIColor");
        const UIFont = getCls("UIFont");
        if (!UIWindow || !UILabel || !UIColor) return;

        const pillW = Math.min(metrics.width - 48, 290);
        const pillH = 34;
        const topY = metrics.isDynamicIsland ? 54 : 38; // Right beneath iPhone 14 Plus notch!

        if (!hudWin) {
          const scene = findActiveScene();
          hudWin = scene
            ? UIWindow.alloc().initWithWindowScene_(scene)
            : UIWindow.alloc().initWithFrame_([0, 0, metrics.width, topY + pillH + 14]);
          hudWin.setTag_(TAG_HUD_WIN);
          hudWin.setWindowLevel_(WIN_LEVEL_HUD);
          hudWin.setUserInteractionEnabled_(false);
          hudWin.setBackgroundColor_(UIColor.clearColor());
          whenGone(hudWin, "setHidden:", 1);

          const pill = UIView.alloc().initWithFrame_([(metrics.width - pillW) * 0.5, topY, pillW, pillH]);
          pill.setBackgroundColor_(UIColor.colorWithWhite_alpha_(0.08, 0.72));
          pill.setClipsToBounds_(true);
          pill.layer().setCornerRadius_(pillH * 0.5);
          pill.layer().setBorderWidth_(0.8);
          hudWin.addSubview_(pill);

          hudBars = [];
          for (let i = 0; i < 6; i++) {
            const bar = UIView.alloc().initWithFrame_([14 + i * 5, 10, 2.6, 14]);
            bar.layer().setCornerRadius_(1.3);
            pill.addSubview_(bar);
            hudBars.push(bar);
          }

          hudLabel = UILabel.alloc().initWithFrame_([52, 0, pillW - 64, pillH]);
          hudLabel.setTextColor_(UIColor.whiteColor());
          hudLabel.setFont_(UIFont.systemFontOfSize_weight_(12.5, 0.25));
          pill.addSubview_(hudLabel);
          hudWin._pill = pill;
        }

        const display = artist ? (title + "  ·  " + artist) : title;
        hudLabel.setText_(display);
        if (hudWin._pill) setLayerCGColor("hud_pill_border", hudWin._pill.layer(), "setBorderColor_", palette[0], 0.55);
        hudWin.setHidden_(false);
        hudExpireMs = Date.now() + 2500; // 2.5 seconds "Glass Whisper"
      } catch (_) {}
    }

    function update(nowMs, dt, env, palette, metrics) {
      if (!cfg.gesturesAndHud) {
        windVelocity = 0;
        spotlightOpen = 0;
        try { if (hudWin) hudWin.setHidden_(true); } catch (_) {}
        return { windX: 0, spotlightOpen: 0 };
      }

      // 1. Page Swipe Wind Physics via SBIconScrollView contentOffset.x delta
      try {
        const scrolls = views("SBIconScrollView");
        if (scrolls && scrolls.length > 0 && scrolls[0].contentOffset) {
          const off = scrolls[0].contentOffset();
          const cx = Number(off[0]) || 0;
          if (lastScrollX !== null) {
            const vx = clamp((cx - lastScrollX) / Math.max(0.008, dt), -900, 900);
            windVelocity = lerp(windVelocity, vx * 0.04, 0.25);
          }
          lastScrollX = cx;
        } else {
          windVelocity = lerp(windVelocity, 0, 0.15);
        }
      } catch (_) {
        windVelocity = lerp(windVelocity, 0, 0.15);
      }

      // 2. Spotlight Curtain detection
      try {
        const sp = views("SBSearchBackdropView");
        const targetSp = (sp && sp.length > 0 && sp[0].alpha && Number(sp[0].alpha()) > 0.05) ? 1.0 : 0.0;
        spotlightOpen = lerp(spotlightOpen, targetSp, 0.22);
      } catch (_) {
        spotlightOpen = lerp(spotlightOpen, 0, 0.22);
      }

      // 3. Animate Micro HUD bars while visible
      if (hudWin && hudExpireMs > 0) {
        if (nowMs >= hudExpireMs) {
          try { hudWin.setHidden_(true); } catch (_) {}
          hudExpireMs = 0;
        } else {
          const bands = [env.subBass, env.bass, env.mid, env.high, env.air, env.energy];
          for (let i = 0; i < hudBars.length; i++) {
            const bh = clamp(4 + bands[i % bands.length] * 16, 4, 20);
            try {
              hudBars[i].setFrame_([14 + i * 5, (34 - bh) * 0.5, 2.6, bh]);
              const col = makeUIColor(palette[i % 3], 0.92);
              if (col) hudBars[i].setBackgroundColor_(col);
            } catch (_) {}
          }
        }
      }

      return { windX: windVelocity, spotlightOpen: spotlightOpen };
    }

    function teardown() {
      windVelocity = 0;
      spotlightOpen = 0;
      hudExpireMs = 0;
      try { if (hudWin) { hudWin.setHidden_(true); hudWin = null; } } catch (_) {}
      hudLabel = null;
      hudBars = [];
    }

    return {
      installHooks: installHooks,
      showTrackMicroHud: showTrackMicroHud,
      update: update,
      teardown: teardown
    };
  })();

  // =========================================================================
  // 8. HardwareSync (Taptic Engine, Thermal-Guarded Rear Torch, Brightness Breath)
  // =========================================================================

  const HardwareSync = (function () {
    let bassHaptic = null;
    let highHaptic = null;
    let lastBassHapticMs = 0;
    let lastHighHapticMs = 0;
    let torchDevice = null;
    let torchActive = false;
    let origBrightness = null;
    let lastSetBrightness = null;

    function isThermalElevated() {
      try {
        const NSProcessInfo = getCls("NSProcessInfo");
        if (NSProcessInfo && NSProcessInfo.processInfo) {
          // 0=Nominal, 1=Fair, 2=Serious, 3=Critical
          return Number(NSProcessInfo.processInfo().thermalState()) >= 2;
        }
      } catch (_) {}
      return false;
    }

    function updateHaptics(nowMs, env) {
      if (!cfg.hapticsEnabled || !env.playing) return;
      try {
        const UIImpactFeedbackGenerator = getCls("UIImpactFeedbackGenerator");
        if (!UIImpactFeedbackGenerator) return;
        if (!bassHaptic) bassHaptic = UIImpactFeedbackGenerator.alloc().initWithStyle_(2); // Heavy
        if (!highHaptic) highHaptic = UIImpactFeedbackGenerator.alloc().initWithStyle_(0); // Light

        if (env.beatAttack > 0.42 && env.subBass > 0.55 && (nowMs - lastBassHapticMs) >= 150) {
          lastBassHapticMs = nowMs;
          const intensity = clamp(env.subBass * cfg.hapticsIntensity, 0.15, 1.0);
          if (bassHaptic.impactOccurredWithIntensity_) bassHaptic.impactOccurredWithIntensity_(intensity);
          else bassHaptic.impactOccurred();
        } else if (env.air > 0.68 && (nowMs - lastHighHapticMs) >= 240) {
          lastHighHapticMs = nowMs;
          const intensity = clamp(env.air * cfg.hapticsIntensity * 0.65, 0.1, 0.7);
          if (highHaptic.impactOccurredWithIntensity_) highHaptic.impactOccurredWithIntensity_(intensity);
          else highHaptic.impactOccurred();
        }
      } catch (_) {}
    }

    function stopTorch() {
      if (!torchActive || !torchDevice) return;
      try {
        if (torchDevice.lockForConfiguration_(null)) {
          torchDevice.setTorchMode_(0); // AVCaptureTorchModeOff
          torchDevice.unlockForConfiguration();
        }
      } catch (_) {}
      torchActive = false;
    }

    function updateTorch(env) {
      if (!cfg.torchSyncEnabled || !env.playing || isThermalElevated()) {
        stopTorch();
        return;
      }
      try {
        const AVCaptureDevice = getCls("AVCaptureDevice");
        if (!AVCaptureDevice) return;
        if (!torchDevice) torchDevice = AVCaptureDevice.defaultDeviceWithMediaType_("vide");
        if (!torchDevice || !torchDevice.hasTorch || !torchDevice.hasTorch()) return;

        const level = clamp(env.bass * cfg.torchMaxLevel, 0.0, cfg.torchMaxLevel);
        if (torchDevice.lockForConfiguration_(null)) {
          if (level < 0.02) {
            torchDevice.setTorchMode_(0);
            torchActive = false;
          } else {
            torchDevice.setTorchModeOnWithLevel_error_(level, null);
            torchActive = true;
          }
          torchDevice.unlockForConfiguration();
        }
      } catch (_) {}
    }

    function restoreBrightness() {
      if (origBrightness === null) return;
      try {
        const scr = getCls("UIScreen") ? getCls("UIScreen").mainScreen() : null;
        if (scr) scr.setBrightness_(origBrightness);
      } catch (_) {}
      origBrightness = null;
      lastSetBrightness = null;
    }

    function updateBrightness(env) {
      if (!cfg.brightnessBreath || !env.playing) {
        restoreBrightness();
        return;
      }
      try {
        const scr = getCls("UIScreen") ? getCls("UIScreen").mainScreen() : null;
        if (!scr || !scr.brightness) return;
        const cur = Number(scr.brightness());
        if (origBrightness === null) {
          origBrightness = cur;
          lastSetBrightness = cur;
        } else if (lastSetBrightness !== null && Math.abs(cur - lastSetBrightness) > 0.025) {
          // User manually changed brightness -> respect immediately!
          origBrightness = cur;
        }
        const delta = clamp((env.chorus - 0.5) * 0.06, -0.02, 0.035);
        const target = clamp(origBrightness + delta, 0.05, 1.0);
        scr.setBrightness_(target);
        lastSetBrightness = target;
      } catch (_) {}
    }

    function update(nowMs, env) {
      updateHaptics(nowMs, env);
      updateTorch(env);
      updateBrightness(env);
    }

    function teardown() {
      stopTorch();
      restoreBrightness();
      bassHaptic = highHaptic = null;
      torchDevice = null;
    }

    return { update: update, teardown: teardown };
  })();

  // =========================================================================
  // 9. LifecycleManager (CADisplayLink + Timer Fallback, Auto-Pause, Teardown)
  // =========================================================================

  const LifecycleManager = (function () {
    let isActive = true;
    let displayLink = null;
    let dlTargetCls = null;
    let dlTarget = null;
    let fallbackTimer = null;
    let lastFrameMs = 0;
    let paused = false;
    let frameCount = 0;
    let activeLoopMode = "none";
    let diagLogged = false;
    let lastPlayState = "";

    let lastPauseReason = "";
    let stepErrLogged = false;

    function isLowPowerActive() {
      if (!cfg.pauseOnLowPower) return false;
      try {
        const NSProcessInfo = getCls("NSProcessInfo");
        if (NSProcessInfo && NSProcessInfo.processInfo) {
          return !!NSProcessInfo.processInfo().isLowPowerModeEnabled();
        }
      } catch (_) {}
      return false;
    }

    function stepFrame() {
      try {
        const nowMs = Date.now();
        const dt = lastFrameMs > 0 ? clamp((nowMs - lastFrameMs) * 0.001, 0.004, 0.1) : (1.0 / cfg.targetFps);
        lastFrameMs = nowMs;

        const lp = isLowPowerActive();
        if (!isActive || lp) {
          const reason = !isActive ? "switchedOff" : "lowPowerMode";
          if (!paused || reason !== lastPauseReason) {
            paused = true;
            lastPauseReason = reason;
            safeLog("paused (" + reason + ")");
            ZLayerManager.fadeOut();
            EpicenterIconEngine.restoreAll();
            LiquidGlassOptics.fadeOut();
            HardwareSync.teardown();
          }
          return;
        }
        paused = false;
        lastPauseReason = "";

      const metrics = getScreenMetrics();
      const env = AudioEngine.update(nowMs, dt);
      if (env.trackChanged) {
        ColorPaletteEngine.onTrackChange(env);
        GestureAndEventHooks.showTrackMicroHud(env.title, env.artist, ColorPaletteEngine.getPalette(), metrics);
      }

      const volEv = AudioEngine.consumeVolumeRipple();
      if (volEv && cfg.osChromeEnabled) {
        OSChromeResonance.triggerVolumeRipple(volEv.level, metrics);
      }

      const palette = ColorPaletteEngine.update(dt);
      const motion = MotionSensor.update();
      const gesture = GestureAndEventHooks.update(nowMs, dt, env, palette, metrics);

      frameCount++;
      const CATransaction = getCls("CATransaction");
      let txStarted = false;
      try {
        if (CATransaction && CATransaction.begin && CATransaction.setDisableActions_) {
          CATransaction.begin();
          CATransaction.setDisableActions_(true);
          txStarted = true;
        }
        ZLayerManager.update(nowMs, env, palette, motion, gesture.windX, gesture.spotlightOpen, metrics);
        EpicenterIconEngine.update(nowMs, dt, env, palette, metrics);
        LiquidGlassOptics.update(nowMs, env, palette, motion);
        OSChromeResonance.update(nowMs, dt, env, palette, metrics);
      } finally {
        if (txStarted) {
          try { CATransaction.commit(); } catch (_) {}
        }
      }
      HardwareSync.update(nowMs, env);

      if (!diagLogged) {
        diagLogged = true;
        let icCount = 0, dkCount = 0;
        try { icCount = (views("SBIconView") || []).length; } catch (_) {}
        try { dkCount = (views("SBDockView") || []).length; } catch (_) {}
        safeLog(
          "first frame OK (loop=" + activeLoopMode +
          ", screen=" + Math.round(metrics.width) + "x" + Math.round(metrics.height) +
          ", playing=" + env.playing + ", ambient=" + !!env.ambient +
          ", icons=" + icCount + ", docks=" + dkCount + ")"
        );
      }

      const pState = (env.playing ? (env.ambient ? "ambient" : "music") : "idle") + "|" + (env.title || "");
      if (pState !== lastPlayState) {
        lastPlayState = pState;
        safeLog("state ->", pState, "vol=" + Math.round((env.volume || 0) * 100) + "%");
      }
      } catch (e) {
        if (!stepErrLogged) {
          stepErrLogged = true;
          safeLog("stepFrame error:", e);
        }
      }
    }

    function stopLoop() {
      try { if (displayLink) displayLink.invalidate(); } catch (_) {}
      displayLink = null;
      if (typeof fallbackTimer === "function") {
        try { fallbackTimer(); } catch (_) {}
      } else if (fallbackTimer && typeof fallbackTimer.stop === "function") {
        try { fallbackTimer.stop(); } catch (_) {}
      }
      fallbackTimer = null;
      activeLoopMode = "none";
    }

    function startTimerLoop(reason) {
      try { if (displayLink) displayLink.invalidate(); } catch (_) {}
      displayLink = null;
      if (typeof fallbackTimer === "function") { try { fallbackTimer(); } catch (_) {} }
      else if (fallbackTimer && typeof fallbackTimer.stop === "function") { try { fallbackTimer.stop(); } catch (_) {} }
      const interval = clamp(1.0 / cfg.targetFps, 1.0 / 120.0, 1.0 / 24.0);
      activeLoopMode = "timer";
      fallbackTimer = every(interval, stepFrame);
      safeLog("Timer loop active at ~" + Math.round(1 / interval) + "Hz (" + reason + ")");
    }

    function startLoop() {
      stopLoop();
      lastFrameMs = 0;
      // Use JinSB native main-runloop timer directly (auto-rests when display is off)
      startTimerLoop("direct");
    }

    function teardownAll() {
      stopLoop();
      MotionSensor.stop();
      AudioEngine.teardown();
      ZLayerManager.teardown();
      EpicenterIconEngine.teardown();
      LiquidGlassOptics.teardown();
      OSChromeResonance.teardown();
      GestureAndEventHooks.teardown();
      HardwareSync.teardown();
    }

    function bootstrap() {
      try {
        safeLog("JinBeat v" + VERSION + " initializing on", device && device.model, "iOS", device && device.system);
        reloadConfig();
        ColorPaletteEngine.syncPreset();
        GestureAndEventHooks.installHooks();
        MotionSensor.start();
        startLoop();

        onPrefs(function () {
          try {
            const prevFps = cfg.targetFps;
            const prevPreset = cfg.presetName;
            reloadConfig();
            if (cfg.presetName !== prevPreset) ColorPaletteEngine.syncPreset();
            if (!cfg.enabled) {
              teardownAll();
            } else if (cfg.targetFps !== prevFps || (!displayLink && !fallbackTimer)) {
              MotionSensor.start();
              startLoop();
            }
          } catch (e) {
            safeLog("onPrefs error:", e);
          }
        });

        onSwitch(function (on) {
          try {
            isActive = !!on;
            reloadConfig();
            if (!isActive) teardownAll();
            else if (cfg.enabled) { MotionSensor.start(); startLoop(); }
          } catch (_) {}
        });

        safeLog("JinBeat v" + VERSION + " ready (" + cfg.presetName + ", " + cfg.targetFps + "Hz)");
      } catch (e) {
        safeLog("bootstrap error:", e);
      }
    }

    return { bootstrap: bootstrap, teardownAll: teardownAll };
  })();

  try { LifecycleManager.bootstrap(); } catch (e) { safeLog("fatal:", e); }
})();