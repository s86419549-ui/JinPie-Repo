// JinVideo v1.0.0 - Live Video Wallpapers (Home / Lock separate) + Per-Mode Keyboard Video (Emoji / Romaji / English(Japan)) with Audio for iOS 27 JinSB.
// Built strictly against verified 34306/jinsb Script.m runtime APIs.
// Globals used: cls, views, after, every, pref, onPrefs, onSwitch, whenGone, log, device.
// Zero touch hooks, hardware-accelerated AVQueuePlayer + AVPlayerLooper, automatic screen-off & app-foreground pause.

(function () {
  "use strict";

  const VERSION = "1.0.0";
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

  function reloadConfig() {
    cfg = {
      enabled: isActive && parseBool(getPref("enabled", true), true),
      masterVolume: parseNum(getPref("masterVolume", 0.7), 0.7, 0.0, 1.0),
      homeEnabled: parseBool(getPref("homeEnabled", true), true),
      homeVideo: String(getPref("homeVideo", "home.mp4")).trim(),
      homeAudio: parseBool(getPref("homeAudio", true), true),
      lockEnabled: parseBool(getPref("lockEnabled", true), true),
      lockVideo: String(getPref("lockVideo", "lock.mp4")).trim(),
      lockAudio: parseBool(getPref("lockAudio", true), true),
      kbEnabled: parseBool(getPref("kbEnabled", true), true),
      kbMode: String(getPref("kbMode", "Auto")).trim(),
      kbRomajiVideo: String(getPref("kbRomajiVideo", "romaji.mp4")).trim(),
      kbEnglishVideo: String(getPref("kbEnglishVideo", "english.mp4")).trim(),
      kbEmojiVideo: String(getPref("kbEmojiVideo", "emoji.mp4")).trim(),
      kbAudio: parseBool(getPref("kbAudio", true), true),
      kbOpacity: parseNum(getPref("kbOpacity", 0.38), 0.38, 0.15, 0.85),
      kbHeightPct: parseNum(getPref("kbHeightPct", 34), 34, 24, 48)
    };
    return cfg;
  }

  function discoverJinsbVideoDir() {
    if (cachedJinsbVideoDir) return cachedJinsbVideoDir;

    // 1. Check _documents pref if present.
    try {
      const d = getPref("_documents", "");
      if (d && String(d).indexOf("/") === 0) {
        cachedJinsbVideoDir = String(d).replace(/\/$/, "") + "/JinVideo";
      }
    } catch (_) {}

    // 2. Locate jinsb app container via LSApplicationWorkspace.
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

    // 3. Auto-create JinVideo folder + README.txt so it appears in Files app.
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

    // Direct http(s) URL.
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

  let audioConfigured = false;
  function ensureAudioSession(wantAudio) {
    if (!wantAudio || audioConfigured) return;
    audioConfigured = true;
    try {
      const AVAudioSession = getCls("AVAudioSession");
      const s = AVAudioSession ? AVAudioSession.sharedInstance() : null;
      if (s) {
        // AVAudioSessionCategoryPlayback + MixWithOthers (1) so video sound plays even on silent mode without killing music.
        s.setCategory_withOptions_error_("AVAudioSessionCategoryPlayback", 1, null);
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
      lastMuted: null,
      lastVol: -1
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
    slot.lastMuted = null;
    slot.lastVol = -1;
  }

  function ensureSlotLoaded(slot, spec, bounds) {
    const resolved = resolveVideoURL(spec);
    if (!resolved || !resolved.url) {
      if (slot.urlKey !== null) destroySlotPlayer(slot);
      return false;
    }

    if (slot.urlKey === resolved.key && slot.player && slot.layer) {
      try {
        slot.layer.setFrame_(bounds);
      } catch (_) {}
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
        player.setActionAtItemEnd_(2); // AVPlayerActionAtItemEndNone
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
      layer.setVideoGravity_("AVLayerVideoGravityResizeAspectFill");
      layer.setFrame_(bounds);

      if (slot.hostView) {
        slot.hostView.layer().insertSublayer_atIndex_(layer, 0);
      }

      slot.urlKey = resolved.key;
      slot.player = player;
      slot.looper = looper;
      slot.layer = layer;
      slot.isPlaying = false;
      slot.lastMuted = null;
      slot.lastVol = -1;
      safeLog(slot.name, "loaded:", resolved.key);
      return true;
    } catch (e) {
      safeLog(slot.name, "load error:", e);
      return false;
    }
  }

  function setSlotPlayback(slot, shouldPlay, wantAudio, volume) {
    if (!slot.player) return;
    if (shouldPlay) {
      if (wantAudio && volume > 0.01) ensureAudioSession(true);
      const muted = !(wantAudio && volume > 0.01);
      if (slot.lastMuted !== muted) {
        slot.lastMuted = muted;
        try {
          slot.player.setMuted_(muted);
        } catch (_) {}
      }
      if (!muted && Math.abs(slot.lastVol - volume) > 0.01) {
        slot.lastVol = volume;
        try {
          slot.player.setVolume_(volume);
        } catch (_) {}
      }
      if (!slot.isPlaying) {
        slot.isPlaying = true;
        try {
          slot.player.play();
        } catch (_) {}
      }
    } else {
      if (slot.isPlaying) {
        slot.isPlaying = false;
        try {
          slot.player.pause();
        } catch (_) {}
      }
      if (slot.lastMuted !== true) {
        slot.lastMuted = true;
        try {
          slot.player.setMuted_(true);
        } catch (_) {}
      }
    }
  }

  // =========================================================================
  // 3. SpringBoard State Detection (Screen / Lock / Home / Keyboard / Mode)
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

  // Detect live keyboard visibility & approximate height via iOS 27 InputUI scene controller.
  function detectKeyboardRect(scene, sw, sh, orient) {
    try {
      const app = getApp();
      const coord = app ? app.systemUIScenesCoordinator() : null;
      const ctrl = coord ? coord.inputUISceneController() : null;
      const scr = scene ? scene.screen() : getCls("UIScreen").mainScreen();
      const dispId = scr ? scr.displayIdentity() : null;
      if (ctrl && dispId) {
        // Test bottom-center point in fixed screen coordinates.
        const testPt = function (ix, iy) {
          const r = fixedRect([ix, iy, 1, 1], sw, sh, orient);
          return !!ctrl.pointInScreenFixedCoordinateSpace_isInsideKeyboardContentOnDisplay_(
            [r[0], r[1]],
            dispId
          );
        };
        if (testPt(sw * 0.5, sh - 60)) {
          // Probe top edge in 3 steps to tightly hug keyboard height (standard, emoji, suggestion bar).
          let lo = Math.round(sh * 0.45);
          let hi = sh - 60;
          for (let step = 0; step < 5; step++) {
            const mid = Math.round((lo + hi) / 2);
            if (testPt(sw * 0.5, mid)) {
              hi = mid;
            } else {
              lo = mid;
            }
          }
          const kbTop = Math.max(Math.round(sh * 0.42), hi);
          const kbH = Math.max(180, sh - kbTop);
          return [0, kbTop, sw, kbH];
        }
        return null;
      }
    } catch (_) {}

    // Fallback: inspect UIRemoteKeyboardWindow / UIInputSetHostView in SpringBoard.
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

    // 1. UIKeyboardInputModeController.
    try {
      const KMC = getCls("UIKeyboardInputModeController");
      const ctrl = KMC ? KMC.sharedInputModeController() : null;
      const cur = ctrl ? ctrl.currentInputMode() : null;
      if (cur) {
        const id = String(cur.identifier ? cur.identifier() : "");
        const m = classifyKeyboardIdentifier(id);
        if (m) return m;
      }
    } catch (_) {}

    // 2. System keyboard preferences (updated live by InputUI when switching keyboards).
    try {
      if (!cachedPrefsDefaults) {
        const UD = getCls("NSUserDefaults");
        if (UD) cachedPrefsDefaults = UD.alloc().initWithSuiteName_("com.apple.Preferences");
      }
      if (cachedPrefsDefaults) {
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
  // 4. Host Containers: Home Wallpaper, Lock Wallpaper, Keyboard Overlay
  // =========================================================================

  const homeSlot = createVideoSlot("Home", TAG_HOME_VIEW);
  const lockSlot = createVideoSlot("Lock", TAG_LOCK_VIEW);
  const kbSlot = createVideoSlot("Keyboard", TAG_KB_WIN);

  let kbWin = null;
  let kbStage = null;
  let lastKbRectKey = "";
  let currentScene = null;

  function ensureWallpaperHost(slot, viewClassNames, bounds) {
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

    if (slot.attachedParent !== targetParent) {
      try {
        // Remove any stale host from earlier runs.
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
        slot.attachedParent = targetParent;
      } catch (e) {
        safeLog(slot.name, "attach error:", e);
        return false;
      }
    }

    return true;
  }

  function ensureKeyboardWindow(scene, sw, sh) {
    if (kbWin && kbStage && kbSlot.hostView) return true;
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
    kbSlot.hostView = host;
    return true;
  }

  function layoutKeyboardWindow(rect, sw, sh, orient, opacity) {
    if (!kbWin || !kbStage || !kbSlot.hostView) return;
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

    kbSlot.hostView.setFrame_([0, 0, rw, rh]);
    kbSlot.hostView.setAlpha_(opacity);
    if (kbSlot.layer) {
      try {
        kbSlot.layer.setFrame_([0, 0, rw, rh]);
      } catch (_) {}
    }
  }

  // =========================================================================
  // 5. Main State Loop (0.5s tick, zero overhead when screen off)
  // =========================================================================

  function pauseAll() {
    setSlotPlayback(homeSlot, false, false, 0);
    setSlotPlayback(lockSlot, false, false, 0);
    setSlotPlayback(kbSlot, false, false, 0);
    if (homeSlot.hostView && homeSlot.isVisible) {
      homeSlot.isVisible = false;
      try { homeSlot.hostView.setHidden_(true); } catch (_) {}
    }
    if (lockSlot.hostView && lockSlot.isVisible) {
      lockSlot.isVisible = false;
      try { lockSlot.hostView.setHidden_(true); } catch (_) {}
    }
    if (kbWin && kbSlot.isVisible) {
      kbSlot.isVisible = false;
      try { kbWin.setHidden_(true); } catch (_) {}
    }
  }

  function tick() {
    try {
      if (!cfg) reloadConfig();
      if (!cfg.enabled || !isScreenOn()) {
        pauseAll();
        return;
      }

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
        const okVid = okHost && ensureSlotLoaded(lockSlot, cfg.lockVideo, bounds);
        if (okVid) {
          if (!lockSlot.isVisible) {
            lockSlot.isVisible = true;
            lockSlot.hostView.setHidden_(false);
          }
          setSlotPlayback(lockSlot, true, cfg.lockAudio, cfg.masterVolume);
        } else {
          setSlotPlayback(lockSlot, false, false, 0);
        }
      } else {
        setSlotPlayback(lockSlot, false, false, 0);
        if (lockSlot.hostView && lockSlot.isVisible) {
          lockSlot.isVisible = false;
          lockSlot.hostView.setHidden_(true);
        }
      }

      // 2. Home Screen Wallpaper
      if (cfg.homeEnabled && onHome) {
        const okHost = ensureWallpaperHost(homeSlot, ["SBHomeScreenWindow", "SBRootFolderView"], bounds);
        const okVid = okHost && ensureSlotLoaded(homeSlot, cfg.homeVideo, bounds);
        if (okVid) {
          if (!homeSlot.isVisible) {
            homeSlot.isVisible = true;
            homeSlot.hostView.setHidden_(false);
          }
          setSlotPlayback(homeSlot, true, cfg.homeAudio, cfg.masterVolume);
        } else {
          setSlotPlayback(homeSlot, false, false, 0);
        }
      } else {
        setSlotPlayback(homeSlot, false, false, 0);
        if (homeSlot.hostView && homeSlot.isVisible) {
          homeSlot.isVisible = false;
          homeSlot.hostView.setHidden_(true);
        }
      }

      // 3. Keyboard Video Overlay (Emoji / Romaji / English(Japan))
      if (cfg.kbEnabled && !locked) {
        const kbRect = detectKeyboardRect(scene, sw, sh, orient);
        if (kbRect) {
          const activeMode = detectActiveKeyboardMode();
          const spec =
            activeMode === "Emoji"
              ? cfg.kbEmojiVideo
              : activeMode === "English(Japan)"
                ? cfg.kbEnglishVideo
                : cfg.kbRomajiVideo;

          ensureKeyboardWindow(scene, sw, sh);
          layoutKeyboardWindow(kbRect, sw, sh, orient, cfg.kbOpacity);
          const okKb = ensureSlotLoaded(kbSlot, spec, [0, 0, kbRect[2], kbRect[3]]);
          if (okKb) {
            if (!kbSlot.isVisible) {
              kbSlot.isVisible = true;
              kbWin.setHidden_(false);
            }
            setSlotPlayback(kbSlot, true, cfg.kbAudio, cfg.masterVolume);
          } else {
            setSlotPlayback(kbSlot, false, false, 0);
            if (kbSlot.isVisible) {
              kbSlot.isVisible = false;
              kbWin.setHidden_(true);
            }
          }
        } else {
          setSlotPlayback(kbSlot, false, false, 0);
          if (kbWin && kbSlot.isVisible) {
            kbSlot.isVisible = false;
            kbWin.setHidden_(true);
          }
        }
      } else {
        setSlotPlayback(kbSlot, false, false, 0);
        if (kbWin && kbSlot.isVisible) {
          kbSlot.isVisible = false;
          kbWin.setHidden_(true);
        }
      }
    } catch (e) {
      safeLog("tick error:", e);
    }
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
      every(0.5, tick);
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