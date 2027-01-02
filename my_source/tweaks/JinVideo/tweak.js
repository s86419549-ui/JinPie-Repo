// JinVideo v1.1.0 - Zero-Flash Multi-Slot Live Video Wallpapers & Keyboard Videos with Audio for iOS 27 JinSB.
// Features:
//   - Separate Home Screen & Lock Screen hardware-looping video wallpapers (AVQueuePlayer + AVPlayerLooper).
//   - 3 preloaded Keyboard video slots (日本語ローマ字 / English(Japan) / 絵文字) for instant 0-flash switching.
//   - Independent audio toggles & volume sliders + Silent Switch respect toggle + playback speed (0.5x-2.0x).
//   - Ultra-low-RPC cached InputUI detection (~3-4 RPCs/tick) + auto-resume after calls/Siri + screen-off pause.
//   - Zero touch hooks (100% pass-through on keyboard, zero SpringBoard Mach trap overhead).

(function () {
  "use strict";

  const VERSION = "1.1.0";
  const TAG_HOME_VIEW = 4970101;
  const TAG_LOCK_VIEW = 4970102;
  const TAG_KB_WIN = 4970103;
  const WIN_LEVEL_KB = 10000001.0;

  // Cached ObjC classes & singletons.
  const C = {};
  function getCls(name) {
    if (!Object.prototype.hasOwnProperty.call(C, name)) {
      try {
        C[name] = cls(name) || null;
      } catch (_) {
        C[name] = null;
      }
    }
    return C[name];
  }

  let cachedApp = null;
  let cachedFM = null;
  let cachedLockMgr = null;
  let cachedBacklight = null;
  let cachedPrefsDefaults = null;
  let cachedInputCtrl = null;
  let cachedDisplayId = null;
  let cachedJinsbVideoDir = null;

  function getApp() {
    if (!cachedApp) {
      try {
        const A = getCls("UIApplication");
        if (A) cachedApp = A.sharedApplication();
      } catch (_) {}
    }
    return cachedApp;
  }

  function getFM() {
    if (!cachedFM) {
      try {
        const FM = getCls("NSFileManager");
        if (FM) cachedFM = FM.defaultManager();
      } catch (_) {}
    }
    return cachedFM;
  }

  function safeLog() {
    try {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
      log("[JinVideo] " + parts.join(" "));
    } catch (_) {}
  }

  function getPref(key, fallback) {
    try {
      const v = pref(key);
      if (v === null || v === undefined || v === "") return fallback;
      return v;
    } catch (_) {
      return fallback;
    }
  }

  function parseBool(v, fallback) {
    if (v === true || v === 1 || v === "1" || v === "true" || v === "TRUE") return true;
    if (v === false || v === 0 || v === "0" || v === "false" || v === "FALSE") return false;
    return !!fallback;
  }

  function parseNum(v, fallback, lo, hi) {
    let n = Number(v);
    if (!isFinite(n)) n = fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  // =========================================================================
  // 1. Config & Video Directory Discovery (On My iPhone -> jinsb -> JinVideo)
  // =========================================================================

  let isActive = true;
  let cfg = null;
  let lastAudioCategory = "";

  function reloadConfig() {
    const fitRaw = String(getPref("videoFit", "Fill")).trim();
    const gravity = fitRaw === "Fit"
      ? "AVLayerVideoGravityResizeAspect"
      : "AVLayerVideoGravityResizeAspectFill";

    cfg = {
      enabled: isActive && parseBool(getPref("enabled", true), true),
      videoGravity: gravity,
      playbackRate: parseNum(getPref("playbackRate", 1.0), 1.0, 0.5, 2.0),
      respectSilentSwitch: parseBool(getPref("respectSilentSwitch", false), false),
      homeEnabled: parseBool(getPref("homeEnabled", true), true),
      homeVideo: String(getPref("homeVideo", "home.mp4")).trim(),
      homeAudio: parseBool(getPref("homeAudio", true), true),
      homeVolume: parseNum(getPref("homeVolume", 0.7), 0.7, 0.0, 1.0),
      lockEnabled: parseBool(getPref("lockEnabled", true), true),
      lockVideo: String(getPref("lockVideo", "lock.mp4")).trim(),
      lockAudio: parseBool(getPref("lockAudio", true), true),
      lockVolume: parseNum(getPref("lockVolume", 0.7), 0.7, 0.0, 1.0),
      kbEnabled: parseBool(getPref("kbEnabled", true), true),
      kbMode: String(getPref("kbMode", "Auto")).trim(),
      kbRomajiVideo: String(getPref("kbRomajiVideo", "romaji.mp4")).trim(),
      kbEnglishVideo: String(getPref("kbEnglishVideo", "english.mp4")).trim(),
      kbEmojiVideo: String(getPref("kbEmojiVideo", "emoji.mp4")).trim(),
      kbAudio: parseBool(getPref("kbAudio", true), true),
      kbVolume: parseNum(getPref("kbVolume", 0.5), 0.5, 0.0, 1.0),
      kbOpacity: parseNum(getPref("kbOpacity", 0.38), 0.38, 0.15, 0.85)
    };
    return cfg;
  }

  function discoverJinsbVideoDir() {
    if (cachedJinsbVideoDir) return cachedJinsbVideoDir;

    try {
      const d = getPref("_documents", "");
      if (d && String(d).indexOf("/") === 0) {
        cachedJinsbVideoDir = String(d).replace(/\/$/, "") + "/JinVideo";
      }
    } catch (_) {}

    if (!cachedJinsbVideoDir) {
      try {
        const WS = getCls("LSApplicationWorkspace");
        const ws = WS ? WS.defaultWorkspace() : null;
        const apps = ws ? ws.allInstalledApplications() : null;
        if (apps && apps.length) {
          for (let i = 0; i < apps.length; i++) {
            try {
              const a = apps[i];
              if (!a) continue;
              const bid = String(a.applicationIdentifier ? a.applicationIdentifier() : "").toLowerCase();
              const name = String(a.localizedName ? a.localizedName() : "").toLowerCase();
              if (bid.indexOf("jinsb") !== -1 || name === "jinsb") {
                const url = a.dataContainerURL ? a.dataContainerURL() : null;
                const p = url ? String(url.path()) : "";
                if (p && p.indexOf("/") === 0) {
                  cachedJinsbVideoDir = p.replace(/\/$/, "") + "/Documents/JinVideo";
                  break;
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    if (cachedJinsbVideoDir) {
      try {
        const fm = getFM();
        if (fm) {
          fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(
            cachedJinsbVideoDir,
            true,
            null,
            null
          );
          const readmePath = cachedJinsbVideoDir + "/README.txt";
          if (!fm.fileExistsAtPath_(readmePath)) {
            const msg =
              "JinVideo Folder\n" +
              "Place your .mp4 / .mov files here:\n" +
              "- home.mp4    : Home Screen Wallpaper\n" +
              "- lock.mp4    : Lock Screen Wallpaper\n" +
              "- romaji.mp4  : Keyboard (Japanese Romaji)\n" +
              "- english.mp4 : Keyboard (English Japan)\n" +
              "- emoji.mp4   : Keyboard (Emoji)\n";
            const NSString = getCls("NSString");
            if (NSString) {
              const ns = NSString.stringWithString_(msg);
              if (ns) ns.writeToFile_atomically_encoding_error_(readmePath, true, 4, null);
            }
          }
        }
      } catch (_) {}
    }

    return cachedJinsbVideoDir;
  }

  function resolveVideoURL(spec) {
    const raw = String(spec || "").trim();
    if (!raw) return null;

    const NSURL = getCls("NSURL");
    if (!NSURL) return null;

    if (/^https?:\/\//i.test(raw)) {
      try {
        return { key: raw, url: NSURL.URLWithString_(raw) };
      } catch (_) {
        return null;
      }
    }

    const fm = getFM();
    const candidates = [];
    if (raw.indexOf("/") === 0) {
      candidates.push(raw);
    } else {
      const dir = discoverJinsbVideoDir();
      if (dir) candidates.push(dir + "/" + raw);
      candidates.push("/var/mobile/Media/JinVideo/" + raw);
      candidates.push("/var/mobile/Media/DCIM/100APPLE/" + raw);
    }

    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i];
      try {
        if (!fm || fm.fileExistsAtPath_(p)) {
          return { key: p, url: NSURL.fileURLWithPath_(p) };
        }
      } catch (_) {}
    }
    return null;
  }

  // =========================================================================
  // 2. Audio Session & Reusable Hardware-Looping Video Player Slot
  // =========================================================================

  function ensureAudioSession(wantAudio) {
    if (!wantAudio) return;
    const targetCat = cfg && cfg.respectSilentSwitch
      ? "AVAudioSessionCategoryAmbient"
      : "AVAudioSessionCategoryPlayback";
    if (lastAudioCategory === targetCat) return;
    lastAudioCategory = targetCat;
    try {
      const AVAudioSession = getCls("AVAudioSession");
      const s = AVAudioSession ? AVAudioSession.sharedInstance() : null;
      if (s) {
        // Option 1 = AVAudioSessionCategoryOptionMixWithOthers (never kills background music).
        s.setCategory_withOptions_error_(targetCat, 1, null);
        s.setActive_error_(true, null);
      }
    } catch (e) {
      safeLog("audioSession error:", e);
    }
  }

  function createVideoSlot(name, tag) {
    return {
      name: name,
      tag: tag,
      urlKey: null,
      player: null,
      looper: null,
      layer: null,
      hostView: null,
      attachedParent: null,
      isPlaying: false,
      isVisible: false,
      layerHidden: true,
      lastMuted: null,
      lastVol: -1,
      lastRate: -1,
      lastGravity: "",
      lastFrameKey: ""
    };
  }

  function destroySlotPlayer(slot) {
    try {
      if (slot.player) slot.player.pause();
    } catch (_) {}
    try {
      if (slot.layer) slot.layer.removeFromSuperlayer();
    } catch (_) {}
    slot.player = null;
    slot.looper = null;
    slot.layer = null;
    slot.urlKey = null;
    slot.isPlaying = false;
    slot.layerHidden = true;
    slot.lastMuted = null;
    slot.lastVol = -1;
    slot.lastRate = -1;
    slot.lastGravity = "";
    slot.lastFrameKey = "";
  }

  function ensureSlotLoaded(slot, spec, bounds, hostViewOverride, startHidden) {
    const host = hostViewOverride || slot.hostView;
    const resolved = resolveVideoURL(spec);
    if (!resolved || !resolved.url) {
      if (slot.urlKey !== null) destroySlotPlayer(slot);
      return false;
    }

    const fKey = bounds.join(",");
    if (slot.urlKey === resolved.key && slot.player && slot.layer) {
      if (slot.lastFrameKey !== fKey) {
        slot.lastFrameKey = fKey;
        try { slot.layer.setFrame_(bounds); } catch (_) {}
      }
      if (slot.lastGravity !== cfg.videoGravity) {
        slot.lastGravity = cfg.videoGravity;
        try { slot.layer.setVideoGravity_(cfg.videoGravity); } catch (_) {}
      }
      return true;
    }

    destroySlotPlayer(slot);

    try {
      const AVPlayerItem = getCls("AVPlayerItem");
      const AVQueuePlayer = getCls("AVQueuePlayer");
      const AVPlayerLooper = getCls("AVPlayerLooper");
      const AVPlayerLayer = getCls("AVPlayerLayer");
      if (!AVPlayerItem || !AVQueuePlayer || !AVPlayerLayer) return false;

      const item = AVPlayerItem.playerItemWithURL_(resolved.url);
      if (!item) return false;

      const player = AVQueuePlayer.playerWithPlayerItem_(item);
      if (!player) return false;
      try {
        player.setActionAtItemEnd_(2);
      } catch (_) {}

      let looper = null;
      if (AVPlayerLooper) {
        try {
          looper = AVPlayerLooper.playerLooperWithPlayer_templateItem_(player, item);
        } catch (_) {
          looper = null;
        }
      }

      const layer = AVPlayerLayer.playerLayerWithPlayer_(player);
      layer.setVideoGravity_(cfg.videoGravity);
      layer.setFrame_(bounds);
      if (startHidden) {
        layer.setHidden_(true);
      }

      if (host) {
        host.layer().addSublayer_(layer);
      }

      slot.urlKey = resolved.key;
      slot.player = player;
      slot.looper = looper;
      slot.layer = layer;
      slot.isPlaying = false;
      slot.layerHidden = !!startHidden;
      slot.lastMuted = null;
      slot.lastVol = -1;
      slot.lastRate = -1;
      slot.lastGravity = cfg.videoGravity;
      slot.lastFrameKey = fKey;
      safeLog(slot.name, "loaded:", resolved.key);
      return true;
    } catch (e) {
      safeLog(slot.name, "load error:", e);
      return false;
    }
  }

  function setSlotLayerVisible(slot, visible) {
    if (!slot.layer) return;
    const hide = !visible;
    if (slot.layerHidden !== hide) {
      slot.layerHidden = hide;
      try {
        slot.layer.setHidden_(hide);
      } catch (_) {}
    }
  }

  function setSlotPlayback(slot, shouldPlay, wantAudio, volume, checkStall) {
    if (!slot.player) return;
    if (shouldPlay) {
      const muted = !(wantAudio && volume > 0.01);
      if (!muted) ensureAudioSession(true);
      if (slot.lastMuted !== muted) {
        slot.lastMuted = muted;
        try { slot.player.setMuted_(muted); } catch (_) {}
      }
      if (!muted && Math.abs(slot.lastVol - volume) > 0.01) {
        slot.lastVol = volume;
        try { slot.player.setVolume_(volume); } catch (_) {}
      }
      const targetRate = cfg.playbackRate || 1.0;
      if (!slot.isPlaying) {
        slot.isPlaying = true;
        slot.lastRate = targetRate;
        try {
          if (Math.abs(targetRate - 1.0) > 0.01) {
            slot.player.setRate_(targetRate);
          } else {
            slot.player.play();
          }
        } catch (_) {}
      } else if (Math.abs(slot.lastRate - targetRate) > 0.01) {
        slot.lastRate = targetRate;
        try { slot.player.setRate_(targetRate); } catch (_) {}
      } else if (checkStall) {
        // Auto-recover if iOS paused AVPlayer after a phone call / Siri interruption.
        try {
          const r = Number(slot.player.rate());
          if (r === 0) {
            if (Math.abs(targetRate - 1.0) > 0.01) slot.player.setRate_(targetRate);
            else slot.player.play();
          }
        } catch (_) {}
      }
    } else {
      if (slot.isPlaying) {
        slot.isPlaying = false;
        try { slot.player.pause(); } catch (_) {}
      }
      if (slot.lastMuted !== true) {
        slot.lastMuted = true;
        try { slot.player.setMuted_(true); } catch (_) {}
      }
    }
  }

  // =========================================================================
  // 3. SpringBoard State Detection (Cached InputUI + Live Keyboard Mode)
  // =========================================================================

  function findActiveScene() {
    try {
      const app = getApp();
      const mgr = app ? app.windowSceneManager() : null;
      if (mgr) {
        const s = mgr.activeDisplayWindowScene();
        if (s) return s;
      }
    } catch (_) {}
    try {
      const roots = views("SBRootFolderView");
      for (let i = 0; i < roots.length; i++) {
        const w = roots[i].window();
        const s = w ? w.windowScene() : null;
        if (s) return s;
      }
    } catch (_) {}
    return null;
  }

  function getScreenBounds(scene) {
    try {
      if (scene) {
        const b = scene.screen().bounds();
        if (b && b[2] > 0 && b[3] > 0) return [0, 0, Number(b[2]), Number(b[3])];
      }
    } catch (_) {}
    try {
      const b = getCls("UIScreen").mainScreen().bounds();
      if (b && b[2] > 0 && b[3] > 0) return [0, 0, Number(b[2]), Number(b[3])];
    } catch (_) {}
    return [0, 0, Number(device.width) || 393, Number(device.height) || 852];
  }

  function getOrientation() {
    try {
      const app = getApp();
      if (app) {
        const o = Number(app.activeInterfaceOrientation());
        if (o >= 1 && o <= 4) return o;
      }
    } catch (_) {}
    return 1;
  }

  function fixedRect(rect, sw, sh, o) {
    const midX = rect[0] + rect[2] / 2;
    const midY = rect[1] + rect[3] / 2;
    const dx = midX - sw / 2;
    const dy = midY - sh / 2;
    let w = rect[2];
    let h = rect[3];
    let W = sw;
    let H = sh;
    let x = dx;
    let y = dy;
    if (o === 2) {
      x = -dx;
      y = -dy;
    } else if (o === 3) {
      x = -dy;
      y = dx;
    } else if (o === 4) {
      x = dy;
      y = -dx;
    }
    if (o >= 3) {
      const tw = w;
      w = h;
      h = tw;
      const tW = W;
      W = H;
      H = tW;
    }
    return [W / 2 + x - w / 2, H / 2 + y - h / 2, w, h];
  }

  function isScreenOn() {
    try {
      if (!cachedBacklight) {
        const BC = getCls("SBBacklightController");
        if (BC) cachedBacklight = BC.sharedInstance();
      }
      if (cachedBacklight && cachedBacklight.screenIsOn) {
        return !!cachedBacklight.screenIsOn();
      }
    } catch (_) {}
    return true;
  }

  function isLockScreenVisible() {
    try {
      if (!cachedLockMgr) {
        const LM = getCls("SBLockScreenManager");
        if (LM) cachedLockMgr = LM.sharedInstance();
      }
      if (cachedLockMgr) {
        if (cachedLockMgr.isLockScreenVisible) return !!cachedLockMgr.isLockScreenVisible();
        if (cachedLockMgr.isUILocked) return !!cachedLockMgr.isUILocked();
      }
    } catch (_) {}
    return false;
  }

  function isAppInForeground() {
    try {
      const app = getApp();
      if (app && app._accessibilityFrontMostApplication) {
        const front = app._accessibilityFrontMostApplication();
        if (front) return true;
      }
    } catch (_) {}
    return false;
  }

  let cachedKbRect = null;
  let cachedKbProbeKey = "";

  function ensureInputController(scene) {
    if (cachedInputCtrl && cachedDisplayId) return true;
    try {
      const app = getApp();
      const coord = app ? app.systemUIScenesCoordinator() : null;
      if (coord) cachedInputCtrl = coord.inputUISceneController();
      const scr = scene ? scene.screen() : getCls("UIScreen").mainScreen();
      if (scr) cachedDisplayId = scr.displayIdentity();
    } catch (_) {}
    return !!(cachedInputCtrl && cachedDisplayId);
  }

  // Ultra-low-RPC keyboard detector: 1 RPC when hidden or steady, 5-step binary probe only when opening/rotating.
  function detectKeyboardRect(scene, sw, sh, orient, forceProbe) {
    if (ensureInputController(scene)) {
      try {
        const testPt = function (ix, iy) {
          const r = fixedRect([ix, iy, 1, 1], sw, sh, orient);
          return !!cachedInputCtrl.pointInScreenFixedCoordinateSpace_isInsideKeyboardContentOnDisplay_(
            [r[0], r[1]],
            cachedDisplayId
          );
        };
        if (testPt(sw * 0.5, sh - 60)) {
          const probeKey = sw + "x" + sh + "@" + orient;
          if (cachedKbRect && cachedKbProbeKey === probeKey && !forceProbe) {
            return cachedKbRect;
          }
          let lo = Math.round(sh * 0.45);
          let hi = sh - 60;
          for (let step = 0; step < 5; step++) {
            const mid = Math.round((lo + hi) / 2);
            if (testPt(sw * 0.5, mid)) hi = mid;
            else lo = mid;
          }
          const kbTop = Math.max(Math.round(sh * 0.42), hi);
          const kbH = Math.max(180, sh - kbTop);
          cachedKbRect = [0, kbTop, sw, kbH];
          cachedKbProbeKey = probeKey;
          return cachedKbRect;
        }
        cachedKbRect = null;
        return null;
      } catch (_) {
        cachedInputCtrl = null;
      }
    }

    try {
      const hosts = views("UIInputSetHostView");
      for (let i = 0; i < hosts.length; i++) {
        const h = hosts[i];
        if (!h || h.isHidden()) continue;
        const f = h.frame();
        if (f && f[2] > 200 && f[3] > 140 && f[1] < sh - 20) {
          return [0, Number(f[1]), sw, Number(f[3])];
        }
      }
    } catch (_) {}

    return null;
  }

  function classifyKeyboardIdentifier(idStr) {
    const s = String(idStr || "").toLowerCase();
    if (!s) return null;
    if (s.indexOf("emoji") !== -1) return "Emoji";
    if (
      s.indexOf("ja_jp") !== -1 ||
      s.indexOf("romaji") !== -1 ||
      s.indexOf("japanese") !== -1 ||
      s.indexOf("kana") !== -1
    ) {
      return "Romaji";
    }
    if (s.indexOf("en_jp") !== -1 || s.indexOf("en_us") !== -1 || s.indexOf("en_") === 0) {
      return "English(Japan)";
    }
    return null;
  }

  function detectActiveKeyboardMode() {
    if (cfg.kbMode && cfg.kbMode !== "Auto") return cfg.kbMode;

    try {
      const KMC = getCls("UIKeyboardInputModeController");
      const ctrl = KMC ? KMC.sharedInputModeController() : null;
      if (ctrl) {
        const cur = ctrl.currentInputMode ? ctrl.currentInputMode() : null;
        if (cur) {
          const m = classifyKeyboardIdentifier(cur.identifier ? cur.identifier() : "");
          if (m) return m;
        }
        if (ctrl.currentInputModeInPreference) {
          const prefMode = ctrl.currentInputModeInPreference();
          if (prefMode) {
            const m2 = classifyKeyboardIdentifier(prefMode.identifier ? prefMode.identifier() : prefMode);
            if (m2) return m2;
          }
        }
      }
    } catch (_) {}

    try {
      if (!cachedPrefsDefaults) {
        const UD = getCls("NSUserDefaults");
        if (UD) cachedPrefsDefaults = UD.alloc().initWithSuiteName_("com.apple.Preferences");
      }
      if (cachedPrefsDefaults) {
        try { cachedPrefsDefaults.synchronize(); } catch (_) {}
        const curNext = cachedPrefsDefaults.objectForKey_("KeyboardsCurrentAndNext");
        if (curNext && curNext.length && curNext.length > 0) {
          const m = classifyKeyboardIdentifier(curNext[0]);
          if (m) return m;
        }
        const lastUsed = cachedPrefsDefaults.objectForKey_("KeyboardLastUsed");
        if (lastUsed) {
          const m = classifyKeyboardIdentifier(lastUsed);
          if (m) return m;
        }
      }
    } catch (_) {}

    return "Romaji";
  }

  // =========================================================================
  // 4. Host Containers: Home, Lock, and 3 Preloaded Keyboard Slots
  // =========================================================================

  const homeSlot = createVideoSlot("Home", TAG_HOME_VIEW);
  const lockSlot = createVideoSlot("Lock", TAG_LOCK_VIEW);

  const kbSlots = {
    "Romaji": createVideoSlot("KB-Romaji", TAG_KB_WIN),
    "English(Japan)": createVideoSlot("KB-English", TAG_KB_WIN),
    "Emoji": createVideoSlot("KB-Emoji", TAG_KB_WIN)
  };
  const KB_MODE_KEYS = ["Romaji", "English(Japan)", "Emoji"];

  let kbWin = null;
  let kbStage = null;
  let kbHostView = null;
  let kbWinVisible = false;
  let lastKbRectKey = "";
  let lastActiveKbMode = "";
  let currentScene = null;
  let tickCounter = 0;

  function ensureWallpaperHost(slot, viewClassNames, bounds) {
    // Fast path: already attached to a live window.
    if (slot.attachedParent && slot.hostView) {
      try {
        if (slot.attachedParent.window()) {
          return true;
        }
      } catch (_) {}
      slot.attachedParent = null;
    }

    let targetParent = null;
    for (let c = 0; c < viewClassNames.length; c++) {
      try {
        const list = views(viewClassNames[c]);
        if (list && list.length > 0) {
          for (let i = 0; i < list.length; i++) {
            const v = list[i];
            if (!v) continue;
            const f = v.bounds();
            if (f && f[2] >= 250 && f[3] >= 400) {
              targetParent = v;
              break;
            }
          }
          if (targetParent) break;
        }
      } catch (_) {}
    }

    if (!targetParent) return false;

    if (!slot.hostView) {
      const UIView = getCls("UIView");
      const v = UIView.alloc().initWithFrame_(bounds);
      v.setTag_(slot.tag);
      v.setUserInteractionEnabled_(false);
      v.setClipsToBounds_(true);
      v.setBackgroundColor_(getCls("UIColor").clearColor());
      v.setAutoresizingMask_(18);
      whenGone(v, "setHidden:", 1);
      slot.hostView = v;
    }

    try {
      const subs = targetParent.subviews();
      if (subs && subs.length) {
        for (let i = 0; i < subs.length; i++) {
          try {
            if (Number(subs[i].tag()) === slot.tag && subs[i] !== slot.hostView) {
              subs[i].removeFromSuperview();
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    try {
      slot.hostView.setFrame_(targetParent.bounds());
      targetParent.insertSubview_atIndex_(slot.hostView, 0);
      targetParent.sendSubviewToBack_(slot.hostView);
      slot.attachedParent = targetParent;
      return true;
    } catch (e) {
      safeLog(slot.name, "attach error:", e);
      return false;
    }
  }

  function ensureKeyboardWindow(scene, sw, sh) {
    if (kbWin && kbStage && kbHostView) return true;
    const UIWindow = getCls("UIWindow");
    const UIView = getCls("UIView");
    const clear = getCls("UIColor").clearColor();

    const w = scene
      ? UIWindow.alloc().initWithWindowScene_(scene)
      : UIWindow.alloc().initWithFrame_([0, 0, sw, sh]);
    w.setTag_(TAG_KB_WIN);
    w.setWindowLevel_(WIN_LEVEL_KB);
    w.setBackgroundColor_(clear);
    w.setUserInteractionEnabled_(false);
    w.setHidden_(true);
    whenGone(w, "setHidden:", 1);

    const stage = UIView.alloc().initWithFrame_([0, 0, sw, sh]);
    stage.setBackgroundColor_(clear);
    stage.setUserInteractionEnabled_(false);
    stage.setClipsToBounds_(true);
    w.addSubview_(stage);

    const host = UIView.alloc().initWithFrame_([0, 0, sw, Math.round(sh * 0.34)]);
    host.setBackgroundColor_(clear);
    host.setUserInteractionEnabled_(false);
    host.setClipsToBounds_(true);
    host.layer().setCornerRadius_(18);
    stage.addSubview_(host);

    kbWin = w;
    kbStage = stage;
    kbHostView = host;
    kbWinVisible = false;
    return true;
  }

  function layoutKeyboardWindow(rect, sw, sh, orient, opacity) {
    if (!kbWin || !kbStage || !kbHostView) return;
    const key = rect.join(",") + "|" + sw + "x" + sh + "@" + orient + "|" + opacity;
    if (key === lastKbRectKey) return;
    lastKbRectKey = key;

    const winFrame = fixedRect(rect, sw, sh, orient);
    kbWin.setFrame_(winFrame);

    const rw = rect[2];
    const rh = rect[3];
    const side = orient >= 3;
    const center = side ? [rh / 2, rw / 2] : [rw / 2, rh / 2];
    const angle = orient === 2 ? Math.PI : orient === 3 ? Math.PI / 2 : orient === 4 ? -Math.PI / 2 : 0;
    const c = Math.cos(angle);
    const s = Math.sin(angle);

    kbStage.setTransform_([1, 0, 0, 1, 0, 0]);
    kbStage.setBounds_([0, 0, rw, rh]);
    kbStage.setCenter_(center);
    kbStage.setTransform_([c, s, -s, c, 0, 0]);

    kbHostView.setFrame_([0, 0, rw, rh]);
    kbHostView.setAlpha_(opacity);

    const layerBounds = [0, 0, rw, rh];
    for (let i = 0; i < KB_MODE_KEYS.length; i++) {
      const sl = kbSlots[KB_MODE_KEYS[i]];
      if (sl.layer) {
        sl.lastFrameKey = layerBounds.join(",");
        try { sl.layer.setFrame_(layerBounds); } catch (_) {}
      }
    }
  }

  function pauseAllKeyboards() {
    for (let i = 0; i < KB_MODE_KEYS.length; i++) {
      const sl = kbSlots[KB_MODE_KEYS[i]];
      setSlotPlayback(sl, false, false, 0, false);
      setSlotLayerVisible(sl, false);
    }
    if (kbWin && kbWinVisible) {
      kbWinVisible = false;
      try { kbWin.setHidden_(true); } catch (_) {}
    }
  }

  function pauseAll() {
    setSlotPlayback(homeSlot, false, false, 0, false);
    setSlotPlayback(lockSlot, false, false, 0, false);
    if (homeSlot.hostView && homeSlot.isVisible) {
      homeSlot.isVisible = false;
      try { homeSlot.hostView.setHidden_(true); } catch (_) {}
    }
    if (lockSlot.hostView && lockSlot.isVisible) {
      lockSlot.isVisible = false;
      try { lockSlot.hostView.setHidden_(true); } catch (_) {}
    }
    pauseAllKeyboards();
  }

  function kbSpecForMode(m) {
    if (m === "Emoji") return cfg.kbEmojiVideo;
    if (m === "English(Japan)") return cfg.kbEnglishVideo;
    return cfg.kbRomajiVideo;
  }

  // =========================================================================
  // 5. Main State Loop (0.45s tick, zero-flash 3-slot keyboard switching)
  // =========================================================================

  function tick() {
    try {
      if (!cfg) reloadConfig();
      if (!cfg.enabled || !isScreenOn()) {
        pauseAll();
        return;
      }

      tickCounter += 1;
      const checkStall = (tickCounter % 5 === 0);

      const scene = currentScene || findActiveScene();
      if (scene) currentScene = scene;
      const bounds = getScreenBounds(scene);
      const sw = bounds[2];
      const sh = bounds[3];
      const orient = getOrientation();

      const locked = isLockScreenVisible();
      const inApp = !locked && isAppInForeground();
      const onHome = !locked && !inApp;

      // 1. Lock Screen Wallpaper
      if (cfg.lockEnabled && locked) {
        const okHost = ensureWallpaperHost(lockSlot, ["CSCoverSheetView", "SBDashBoardView", "SBCoverSheetWindow"], bounds);
        const okVid = okHost && ensureSlotLoaded(lockSlot, cfg.lockVideo, bounds, null, false);
        if (okVid) {
          if (!lockSlot.isVisible) {
            lockSlot.isVisible = true;
            lockSlot.hostView.setHidden_(false);
          }
          setSlotPlayback(lockSlot, true, cfg.lockAudio, cfg.lockVolume, checkStall);
        } else {
          setSlotPlayback(lockSlot, false, false, 0, false);
        }
      } else {
        setSlotPlayback(lockSlot, false, false, 0, false);
        if (lockSlot.hostView && lockSlot.isVisible) {
          lockSlot.isVisible = false;
          lockSlot.hostView.setHidden_(true);
        }
      }

      // 2. Home Screen Wallpaper
      if (cfg.homeEnabled && onHome) {
        const okHost = ensureWallpaperHost(homeSlot, ["SBHomeScreenWindow", "SBRootFolderView"], bounds);
        const okVid = okHost && ensureSlotLoaded(homeSlot, cfg.homeVideo, bounds, null, false);
        if (okVid) {
          if (!homeSlot.isVisible) {
            homeSlot.isVisible = true;
            homeSlot.hostView.setHidden_(false);
          }
          setSlotPlayback(homeSlot, true, cfg.homeAudio, cfg.homeVolume, checkStall);
        } else {
          setSlotPlayback(homeSlot, false, false, 0, false);
        }
      } else {
        setSlotPlayback(homeSlot, false, false, 0, false);
        if (homeSlot.hostView && homeSlot.isVisible) {
          homeSlot.isVisible = false;
          homeSlot.hostView.setHidden_(true);
        }
      }

      // 3. Keyboard Video Overlay (3 preloaded slots -> 0-flash switching!)
      if (cfg.kbEnabled && !locked) {
        const activeMode = detectActiveKeyboardMode();
        const modeChanged = (activeMode !== lastActiveKbMode);
        const kbRect = detectKeyboardRect(scene, sw, sh, orient, modeChanged);

        if (kbRect) {
          lastActiveKbMode = activeMode;
          ensureKeyboardWindow(scene, sw, sh);
          layoutKeyboardWindow(kbRect, sw, sh, orient, cfg.kbOpacity);

          const layerBounds = [0, 0, kbRect[2], kbRect[3]];
          const activeSlot = kbSlots[activeMode] || kbSlots.Romaji;
          const okActive = ensureSlotLoaded(activeSlot, kbSpecForMode(activeMode), layerBounds, kbHostView, true);

          for (let i = 0; i < KB_MODE_KEYS.length; i++) {
            const k = KB_MODE_KEYS[i];
            const sl = kbSlots[k];
            if (sl === activeSlot && okActive) {
              setSlotLayerVisible(sl, true);
              setSlotPlayback(sl, true, cfg.kbAudio, cfg.kbVolume, checkStall);
            } else {
              setSlotPlayback(sl, false, false, 0, false);
              setSlotLayerVisible(sl, false);
            }
          }

          if (okActive) {
            if (!kbWinVisible) {
              kbWinVisible = true;
              kbWin.setHidden_(false);
            }
          } else if (kbWinVisible) {
            kbWinVisible = false;
            kbWin.setHidden_(true);
          }
        } else {
          pauseAllKeyboards();
        }
      } else {
        pauseAllKeyboards();
      }
    } catch (e) {
      safeLog("tick error:", e);
    }
  }

  // Gently pre-warm the 3 keyboard slots after boot so first globe/emoji switch has 0 flash.
  function prewarmKeyboards() {
    after(2.2, function () {
      try {
        if (!cfg || !cfg.enabled || !cfg.kbEnabled) return;
        const scene = currentScene || findActiveScene();
        const b = getScreenBounds(scene);
        ensureKeyboardWindow(scene, b[2], b[3]);
        const defBounds = [0, 0, b[2], Math.round(b[3] * 0.34)];
        for (let i = 0; i < KB_MODE_KEYS.length; i++) {
          const k = KB_MODE_KEYS[i];
          ensureSlotLoaded(kbSlots[k], kbSpecForMode(k), defBounds, kbHostView, true);
        }
      } catch (_) {}
    });
  }

  function bootstrap() {
    try {
      safeLog("JinVideo v" + VERSION + " loading on", device.model, "iOS", device.system);
      reloadConfig();
      const dir = discoverJinsbVideoDir();
      if (dir) safeLog("video folder:", dir);

      onPrefs(function () {
        try {
          reloadConfig();
          lastKbRectKey = "";
          cachedKbRect = null;
          tick();
        } catch (e) {
          safeLog("onPrefs error:", e);
        }
      });

      onSwitch(function (on) {
        try {
          isActive = !!on;
          reloadConfig();
          if (!isActive) pauseAll();
          else tick();
        } catch (e) {
          safeLog("onSwitch error:", e);
        }
      });

      after(1.0, tick);
      prewarmKeyboards();
      every(0.45, tick);
      safeLog("JinVideo v" + VERSION + " ready");
    } catch (e) {
      safeLog("bootstrap error:", e);
    }
  }

  try {
    bootstrap();
  } catch (e) {
    safeLog("fatal error:", e);
  }
})();