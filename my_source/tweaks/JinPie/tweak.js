// JinPie - AutoHotPie-style radial pie launcher for iOS 27 JinSB.
// Built strictly against verified 34306/jinsb Script.m / Hook.m runtime APIs.
// Globals used: cls, hook, views, after, every, pref, onPrefs, onSwitch, whenGone, log, device.
// No Objective-C blocks (@?) are passed from JS.

(function () {
  "use strict";

  // =========================================================================
  // 1. Constants, Config & Defaults
  // =========================================================================

  const TAG_STRIP_WIN = 4870145;
  const TAG_PIE_WIN = 4870146;
  const TAG_STRIP_TOUCH = 4870161;
  const TAG_PIE_TOUCH = 4870162;

  const WIN_LEVEL_STRIP = 2050.0;
  const WIN_LEVEL_PIE_DRAG = 2049.0;
  const WIN_LEVEL_PIE_INTERACTIVE = 2051.0;

  const STRIP_W = 24;
  const STRIP_H = 116;
  const PILL_W = 6;
  const PILL_H = 64;
  const LONG_PRESS_SEC = 0.55;
  const LONG_PRESS_MOVE_LIMIT = 14;
  const MAX_SLICES = 8;

  const DEFAULT_SLICES = [
    "com.apple.mobilesafari",
    "com.apple.MobileSMS",
    "com.apple.camera",
    "sub:tools",
    "com.apple.Preferences",
    "sub:media",
    "com.apple.mobilephone",
    "com.apple.Maps"
  ];

  const ACCENTS = {
    Cyan: { r: 0.13, g: 0.83, b: 0.93, a: 1.0, softA: 0.34, borderA: 0.92 },
    Orange: { r: 0.98, g: 0.57, b: 0.24, a: 1.0, softA: 0.34, borderA: 0.92 },
    Purple: { r: 0.66, g: 0.45, b: 0.98, a: 1.0, softA: 0.34, borderA: 0.92 },
    Emerald: { r: 0.20, g: 0.84, b: 0.56, a: 1.0, softA: 0.34, borderA: 0.92 }
  };

  const SUB_PIES = {
    "sub:tools": {
      title: "Tools",
      glyph: "T",
      items: [
        "com.apple.calculator",
        "com.apple.mobilenotes",
        "com.apple.mobiletimer",
        "com.apple.DocumentsApp",
        "com.apple.compass",
        "com.apple.weather",
        "action:flashlight",
        "action:screenshot"
      ]
    },
    "sub:media": {
      title: "Media",
      glyph: "M",
      items: [
        "com.apple.mobileslideshow",
        "com.apple.Music",
        "com.apple.podcasts",
        "com.apple.tv",
        "com.apple.camera",
        "com.apple.VoiceMemos"
      ]
    }
  };

  const KNOWN_META = {
    "com.apple.mobilesafari": { name: "Safari", glyph: "S", rgb: [0.16, 0.56, 0.98] },
    "com.apple.MobileSMS": { name: "Messages", glyph: "M", rgb: [0.20, 0.78, 0.35] },
    "com.apple.camera": { name: "Camera", glyph: "C", rgb: [0.42, 0.45, 0.52] },
    "com.apple.Preferences": { name: "Settings", glyph: "G", rgb: [0.50, 0.52, 0.58] },
    "com.apple.mobilephone": { name: "Phone", glyph: "P", rgb: [0.18, 0.80, 0.44] },
    "com.apple.Maps": { name: "Maps", glyph: "M", rgb: [0.24, 0.72, 0.96] },
    "com.apple.calculator": { name: "Calculator", glyph: "=", rgb: [0.98, 0.58, 0.16] },
    "com.apple.mobilenotes": { name: "Notes", glyph: "N", rgb: [0.96, 0.80, 0.24] },
    "com.apple.mobiletimer": { name: "Clock", glyph: "K", rgb: [0.96, 0.55, 0.18] },
    "com.apple.DocumentsApp": { name: "Files", glyph: "F", rgb: [0.22, 0.58, 0.96] },
    "com.apple.compass": { name: "Compass", glyph: "N", rgb: [0.92, 0.34, 0.34] },
    "com.apple.weather": { name: "Weather", glyph: "W", rgb: [0.28, 0.68, 0.98] },
    "com.apple.mobileslideshow": { name: "Photos", glyph: "P", rgb: [0.94, 0.44, 0.62] },
    "com.apple.Music": { name: "Music", glyph: "M", rgb: [0.98, 0.26, 0.38] },
    "com.apple.podcasts": { name: "Podcasts", glyph: "P", rgb: [0.64, 0.34, 0.96] },
    "com.apple.tv": { name: "TV", glyph: "TV", rgb: [0.26, 0.28, 0.34] },
    "com.apple.VoiceMemos": { name: "Voice", glyph: "V", rgb: [0.94, 0.28, 0.30] },
    "action:flashlight": { name: "Flashlight", glyph: "FL", rgb: [0.98, 0.80, 0.26] },
    "action:screenshot": { name: "Screenshot", glyph: "SC", rgb: [0.46, 0.66, 0.98] },
    "action:lock": { name: "Lock", glyph: "LK", rgb: [0.62, 0.66, 0.74] }
  };

  const BADGE_PALETTE = [
    [0.18, 0.58, 0.96],
    [0.95, 0.52, 0.22],
    [0.62, 0.42, 0.94],
    [0.18, 0.78, 0.55],
    [0.92, 0.34, 0.48],
    [0.24, 0.74, 0.84]
  ];

  // Runtime session overrides applied via Quick App Picker.
  const sessionOverrides = {};
  const appInfoCache = {};
  const iconCache = {};

  let isActive = true;
  let stripWin = null;
  let stripPill = null;
  let stripTouch = null;

  let pieWin = null;
  let pieStage = null;
  let pieTouch = null;
  let pieContainer = null;
  let pieBackdrop = null;
  let pieRingBorder = null;
  let pieWedgeLayer = null;
  let pieDividerLayer = null;
  let pieHub = null;
  let pieHubTitle = null;
  let pieHubSub = null;
  let pieNodes = [];
  let wedgeSupported = true;

  // Quick App Picker UI references.
  let pickerCard = null;
  let pickerTitleLabel = null;
  let pickerPageLabel = null;
  let pickerModeLabel = null;
  let pickerSlotLabel = null;
  let pickerTiles = [];
  let pickerPrevRect = [0, 0, 0, 0];
  let pickerNextRect = [0, 0, 0, 0];
  let pickerCloseRect = [0, 0, 0, 0];
  let pickerModeRect = [0, 0, 0, 0];
  let pickerSlotRect = [0, 0, 0, 0];
  let pickerTileRects = [];
  let pickerApps = null;
  let pickerPage = 0;
  let pickerAssignMode = false;
  let pickerTargetSlot = 0;

  // Gesture / UI state machine.
  // mode: "idle" | "drag" | "sub" | "picker"
  let mode = "idle";
  let currentSubKey = null;
  let currentItems = [];
  let currentScreenW = 393;
  let currentScreenH = 852;
  let currentOrient = 1;
  let currentScene = null;
  let pieCenterX = 196;
  let pieCenterY = 426;
  let pieOuterR = 140;
  let pieHubR = 42;
  let pieDeadzoneR = 36;
  let pieIconR = 94;
  let activeSliceIdx = -1;
  let touchStartX = 0;
  let touchStartY = 0;
  let dragMovedPastLimit = false;
  let pressToken = 0;

  let selectionGen = null;
  let impactGen = null;
  let hooksInstalled = false;
  let stopWatchdog = null;

  function safeLog() {
    try {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) {
        parts.push(String(arguments[i]));
      }
      log("[JinPie] " + parts.join(" "));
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

  function getConfig() {
    const enabled = isActive && !!getPref("enabled", true);
    let count = parseInt(String(getPref("sliceCount", "8")), 10);
    if (count !== 4 && count !== 6 && count !== 8) count = 8;
    const edgeRaw = String(getPref("edgeSide", "Right"));
    const edgeSide = edgeRaw.toLowerCase() === "left" ? "Left" : "Right";
    let yPct = Number(getPref("handleYPercent", 52));
    if (!isFinite(yPct)) yPct = 52;
    yPct = Math.max(20, Math.min(80, yPct));
    const accentName = String(getPref("accentColor", "Cyan"));
    const accent = ACCENTS[accentName] || ACCENTS.Cyan;
    const slices = [];
    for (let i = 0; i < count; i++) {
      const key = "slice" + (i + 1);
      if (Object.prototype.hasOwnProperty.call(sessionOverrides, key)) {
        slices.push(sessionOverrides[key]);
      } else {
        const raw = String(getPref(key, DEFAULT_SLICES[i] || "")).trim();
        slices.push(raw || DEFAULT_SLICES[i]);
      }
    }
    return { enabled, count, edgeSide, yPct, accentName, accent, slices };
  }

  function makeColor(r, g, b, a) {
    return cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a);
  }

  function makeAccentColor(accent, alpha) {
    return makeColor(accent.r, accent.g, accent.b, alpha === undefined ? accent.a : alpha);
  }

  function makeClearColor() {
    return cls("UIColor").clearColor();
  }

  function makeWhiteColor(alpha) {
    return cls("UIColor").colorWithWhite_alpha_(1.0, alpha);
  }

  function makeDarkColor(alpha) {
    return makeColor(0.06, 0.08, 0.13, alpha);
  }

  function hashColor(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return BADGE_PALETTE[Math.abs(h) % BADGE_PALETTE.length];
  }

  function labelFromId(entry) {
    if (!entry) return "?";
    const s = String(entry).trim();
    if (KNOWN_META[s]) return KNOWN_META[s].name;
    if (s.indexOf("sub:") === 0) {
      const tail = s.slice(4);
      return tail ? tail.charAt(0).toUpperCase() + tail.slice(1) : "Group";
    }
    if (s.indexOf("action:") === 0) {
      const act = s.slice(7);
      return act ? act.charAt(0).toUpperCase() + act.slice(1) : "Action";
    }
    const parts = s.split(".");
    const last = parts[parts.length - 1] || s;
    const cleaned = last.replace(/^mobile/i, "");
    const base = cleaned.length > 0 ? cleaned : last;
    return base.charAt(0).toUpperCase() + base.slice(1);
  }

  function glyphFromName(name) {
    if (!name) return "?";
    const s = String(name).trim();
    return s ? s.slice(0, s.length <= 2 ? s.length : 1).toUpperCase() : "?";
  }

  // =========================================================================
  // 2. App Resolver & Launcher
  // =========================================================================

  function getAppIcon(bundleId) {
    if (!bundleId) return null;
    if (Object.prototype.hasOwnProperty.call(iconCache, bundleId)) {
      return iconCache[bundleId];
    }
    let img = null;
    try {
      const UIImage = cls("UIImage");
      if (UIImage) {
        img = UIImage._applicationIconImageForBundleIdentifier_format_(bundleId, 2);
      }
    } catch (_) {
      img = null;
    }
    iconCache[bundleId] = img || null;
    return iconCache[bundleId];
  }

  function resolveAppInfo(entry) {
    const key = String(entry || "").trim();
    if (!key) {
      return {
        entry: "",
        name: "Empty",
        glyph: "-",
        isSub: false,
        isAction: false,
        rgb: [0.32, 0.36, 0.44],
        icon: null
      };
    }

    if (Object.prototype.hasOwnProperty.call(appInfoCache, key)) {
      return appInfoCache[key];
    }

    let info = null;
    if (key.indexOf("sub:") === 0) {
      const sub = SUB_PIES[key];
      const title = sub ? sub.title : labelFromId(key);
      info = {
        entry: key,
        name: title,
        glyph: sub ? sub.glyph : glyphFromName(title),
        isSub: true,
        isAction: false,
        rgb: [0.22, 0.32, 0.48],
        icon: null
      };
    } else if (key.indexOf("action:") === 0) {
      const km = KNOWN_META[key];
      const title = km ? km.name : labelFromId(key);
      info = {
        entry: key,
        name: title,
        glyph: km ? km.glyph : glyphFromName(title),
        isSub: false,
        isAction: true,
        rgb: km ? km.rgb : [0.34, 0.42, 0.56],
        icon: null
      };
    } else {
      const km = KNOWN_META[key];
      let name = km ? km.name : labelFromId(key);
      try {
        const ProxyCls = cls("LSApplicationProxy");
        if (ProxyCls) {
          const proxy = ProxyCls.applicationProxyForIdentifier_(key);
          if (proxy) {
            const loc = proxy.localizedName();
            if (loc && String(loc).length > 0 && String(loc) !== "(null)") {
              name = String(loc);
            }
          }
        }
      } catch (_) {}
      const icon = getAppIcon(key);
      info = {
        entry: key,
        name: name,
        glyph: km ? km.glyph : glyphFromName(name),
        isSub: false,
        isAction: false,
        rgb: km ? km.rgb : hashColor(key),
        icon: icon
      };
    }

    appInfoCache[key] = info;
    return info;
  }

  function loadAllInstalledApps() {
    if (pickerApps && pickerApps.length > 0) {
      return pickerApps;
    }
    const list = [];
    const seen = {};
    try {
      const WS = cls("LSApplicationWorkspace");
      const ws = WS ? WS.defaultWorkspace() : null;
      const apps = ws ? ws.allInstalledApplications() : null;
      if (apps && apps.length) {
        for (let i = 0; i < apps.length; i++) {
          try {
            const a = apps[i];
            if (!a) continue;
            const bid = a.applicationIdentifier ? String(a.applicationIdentifier()) : "";
            if (!bid || bid === "null" || seen[bid]) continue;
            let name = "";
            try {
              const loc = a.localizedName();
              if (loc) name = String(loc);
            } catch (_) {}
            if (!name || name === "null") name = labelFromId(bid);
            seen[bid] = true;
            list.push({ bundleId: bid, name: name });
          } catch (_) {}
        }
      }
    } catch (e) {
      safeLog("allInstalledApplications error:", e);
    }

    if (list.length === 0) {
      const keys = Object.keys(KNOWN_META);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.indexOf("action:") === 0) continue;
        list.push({ bundleId: k, name: KNOWN_META[k].name });
      }
    }

    list.sort(function (a, b) {
      const na = a.name.toLowerCase();
      const nb = b.name.toLowerCase();
      if (na < nb) return -1;
      if (na > nb) return 1;
      return 0;
    });

    pickerApps = list;
    return pickerApps;
  }

  function triggerSelectionHaptic() {
    try {
      if (!selectionGen) {
        const Gen = cls("UISelectionFeedbackGenerator");
        if (Gen) selectionGen = Gen.alloc().init();
      }
      if (selectionGen) selectionGen.selectionChanged();
    } catch (_) {}
  }

  function triggerImpactHaptic() {
    try {
      if (!impactGen) {
        const Gen = cls("UIImpactFeedbackGenerator");
        if (Gen) impactGen = Gen.alloc().initWithStyle_(1);
      }
      if (impactGen) impactGen.impactOccurred();
    } catch (_) {}
  }

  function launchTarget(entry) {
    const key = String(entry || "").trim();
    if (!key) return false;

    if (key === "action:flashlight") {
      try {
        const FC = cls("SBUIFlashlightController");
        const fc = FC ? FC.sharedInstance() : null;
        if (fc) {
          const lv = Number(fc.level());
          fc.setLevel_(lv ? 0 : 4);
          return true;
        }
      } catch (e) {
        safeLog("flashlight error:", e);
      }
      return false;
    }

    if (key === "action:screenshot") {
      try {
        const app = cls("UIApplication").sharedApplication();
        if (app) {
          after(0.18, function () {
            try {
              app.takeScreenshot();
            } catch (err) {
              safeLog("screenshot error:", err);
            }
          });
          return true;
        }
      } catch (e) {
        safeLog("screenshot error:", e);
      }
      return false;
    }

    if (key === "action:lock") {
      try {
        const app = cls("UIApplication").sharedApplication();
        if (app) {
          app._simulateLockButtonPress();
          return true;
        }
      } catch (e) {
        safeLog("lock error:", e);
      }
      return false;
    }

    // Standard bundle ID launch: primary LSApplicationWorkspace, fallback UIApplication.
    let ok = false;
    try {
      const WS = cls("LSApplicationWorkspace");
      const ws = WS ? WS.defaultWorkspace() : null;
      if (ws) {
        ok = !!ws.openApplicationWithBundleID_(key);
      }
    } catch (e) {
      safeLog("LSApplicationWorkspace launch error:", e);
      ok = false;
    }

    if (!ok) {
      try {
        const app = cls("UIApplication").sharedApplication();
        if (app) {
          ok = !!app.launchApplicationWithIdentifier_suspended_(key, false);
        }
      } catch (e) {
        safeLog("UIApplication launch fallback error:", e);
        ok = false;
      }
    }

    if (!ok) {
      safeLog("launch failed for:", key);
    }
    return ok;
  }

  // =========================================================================
  // 3. Overlay Host & Edge Trigger
  // =========================================================================

  function findActiveWindowScene() {
    try {
      const app = cls("UIApplication").sharedApplication();
      const mgr = app ? app.windowSceneManager() : null;
      if (mgr) {
        const active = mgr.activeDisplayWindowScene();
        if (active) return active;
      }
    } catch (_) {}

    try {
      const roots = views("SBRootFolderView");
      let fallback = null;
      for (let i = 0; i < roots.length; i++) {
        const w = roots[i].window();
        const s = w ? w.windowScene() : null;
        if (!s) continue;
        if (!fallback) fallback = s;
        if (Number(s.activationState()) === 0) return s;
      }
      if (fallback) return fallback;
    } catch (_) {}

    try {
      const icons = views("SBIconView");
      for (let i = 0; i < icons.length; i++) {
        const w = icons[i].window();
        const s = w ? w.windowScene() : null;
        if (s) return s;
      }
    } catch (_) {}

    return null;
  }

  function getScreenSize(scene) {
    try {
      if (scene) {
        const scr = scene.screen();
        const b = scr ? scr.bounds() : null;
        if (b && b[2] > 0 && b[3] > 0) return [Number(b[2]), Number(b[3])];
      }
    } catch (_) {}
    try {
      const b = cls("UIScreen").mainScreen().bounds();
      if (b && b[2] > 0 && b[3] > 0) return [Number(b[2]), Number(b[3])];
    } catch (_) {}
    return [Number(device.width) || 393, Number(device.height) || 852];
  }

  function getOrientation() {
    let o = 1;
    try {
      const app = cls("UIApplication").sharedApplication();
      o = Number(app.activeInterfaceOrientation());
    } catch (_) {}
    return o >= 1 && o <= 4 ? o : 1;
  }

  function orientAngle(o) {
    if (o === 2) return Math.PI;
    if (o === 3) return Math.PI / 2;
    if (o === 4) return -Math.PI / 2;
    return 0;
  }

  function makeRotationTransform(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [c, s, -s, c, 0, 0];
  }

  function makeScaleTransform(sx, sy) {
    return [sx, 0, 0, sy, 0, 0];
  }

  // Maps a rect in interface coordinates (screenW x screenH) into fixed upright window coordinates.
  function fixedRect(rect, sw, sh, o) {
    const midX = rect[0] + rect[2] / 2;
    const midY = rect[1] + rect[3] / 2;
    let dx = midX - sw / 2;
    let dy = midY - sh / 2;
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

  function makeTouchReceiver(tag, frame) {
    // Use UIProgressView because SpringBoard does not interact with it, isolating our touch hooks cleanly.
    const pv = cls("UIProgressView").alloc().initWithFrame_(frame);
    pv.setTag_(tag);
    pv.setBackgroundColor_(makeClearColor());
    pv.setProgressTintColor_(makeClearColor());
    pv.setTrackTintColor_(makeClearColor());
    pv.setUserInteractionEnabled_(true);
    pv.setOpaque_(false);
    try {
      pv.setMultipleTouchEnabled_(false);
    } catch (_) {}
    try {
      pv.setExclusiveTouch_(true);
    } catch (_) {}
    return pv;
  }

  function cleanupExistingWindows() {
    try {
      const wins = views("UIWindow");
      for (let i = 0; i < wins.length; i++) {
        const w = wins[i];
        try {
          const t = Number(w.tag());
          if (t === TAG_STRIP_WIN || t === TAG_PIE_WIN) {
            w.setHidden_(true);
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  function ensureBlurView(frame, radius) {
    let effect = null;
    try {
      effect = cls("UIBlurEffect").effectWithStyle_(19);
    } catch (_) {}
    if (!effect) {
      try {
        effect = cls("UIBlurEffect").effectWithStyle_(2);
      } catch (_) {}
    }
    if (effect) {
      try {
        const v = cls("UIVisualEffectView").alloc().initWithEffect_(effect);
        v.setFrame_(frame);
        v.setUserInteractionEnabled_(false);
        v.layer().setCornerRadius_(radius);
        v.setClipsToBounds_(true);
        return v;
      } catch (_) {}
    }
    const fallback = cls("UIView").alloc().initWithFrame_(frame);
    fallback.setBackgroundColor_(makeDarkColor(0.84));
    fallback.setUserInteractionEnabled_(false);
    fallback.layer().setCornerRadius_(radius);
    fallback.setClipsToBounds_(true);
    return fallback;
  }

  function getBlurContentView(v) {
    try {
      if (v && v.respondsToSelector_("contentView")) {
        const cv = v.contentView();
        if (cv) return cv;
      }
    } catch (_) {}
    return v;
  }

  function makeLabel(frame, text, fontSize, bold, color, align) {
    const l = cls("UILabel").alloc().initWithFrame_(frame);
    l.setText_(String(text || ""));
    l.setFont_(
      bold
        ? cls("UIFont").boldSystemFontOfSize_(fontSize)
        : cls("UIFont").systemFontOfSize_(fontSize)
    );
    l.setTextColor_(color);
    l.setTextAlignment_(align === undefined ? 1 : align);
    l.setUserInteractionEnabled_(false);
    l.setNumberOfLines_(1);
    try {
      l.setAdjustsFontSizeToFitWidth_(true);
      l.setMinimumScaleFactor_(0.65);
    } catch (_) {}
    return l;
  }

  function buildStripWindow(scene) {
    const cfg = getConfig();
    const size = getScreenSize(scene);
    currentScreenW = size[0];
    currentScreenH = size[1];
    currentOrient = getOrientation();
    currentScene = scene;

    const w = scene
      ? cls("UIWindow").alloc().initWithWindowScene_(scene)
      : cls("UIWindow").alloc().initWithFrame_([0, 0, STRIP_W, STRIP_H]);
    w.setTag_(TAG_STRIP_WIN);
    w.setWindowLevel_(WIN_LEVEL_STRIP);
    w.setBackgroundColor_(makeClearColor());
    w.setClipsToBounds_(false);
    whenGone(w, "setHidden:", 1);

    const pill = cls("UIView").alloc().initWithFrame_([
      (STRIP_W - PILL_W) / 2,
      (STRIP_H - PILL_H) / 2,
      PILL_W,
      PILL_H
    ]);
    pill.setUserInteractionEnabled_(false);
    pill.layer().setCornerRadius_(PILL_W / 2);
    pill.layer().setBorderWidth_(1.0);
    pill.setClipsToBounds_(true);
    w.addSubview_(pill);

    const touch = makeTouchReceiver(TAG_STRIP_TOUCH, [0, 0, STRIP_W, STRIP_H]);
    w.addSubview_(touch);

    stripWin = w;
    stripPill = pill;
    stripTouch = touch;

    layoutStripWindow(cfg);
  }

  function layoutStripWindow(cfg) {
    if (!stripWin || !stripPill || !stripTouch) return;
    const size = getScreenSize(currentScene);
    currentScreenW = size[0];
    currentScreenH = size[1];
    currentOrient = getOrientation();

    const isLeft = cfg.edgeSide === "Left";
    const x = isLeft ? 0 : Math.max(0, currentScreenW - STRIP_W);
    const centerY = currentScreenH * (cfg.yPct / 100.0);
    const y = Math.max(48, Math.min(currentScreenH - STRIP_H - 48, centerY - STRIP_H / 2));

    const winFrame = fixedRect([x, y, STRIP_W, STRIP_H], currentScreenW, currentScreenH, currentOrient);
    stripWin.setFrame_(winFrame);

    const side = currentOrient >= 3;
    const localBounds = [0, 0, STRIP_W, STRIP_H];
    const center = side ? [STRIP_H / 2, STRIP_W / 2] : [STRIP_W / 2, STRIP_H / 2];
    const rot = makeRotationTransform(orientAngle(currentOrient));

    stripTouch.setTransform_([1, 0, 0, 1, 0, 0]);
    stripTouch.setBounds_(localBounds);
    stripTouch.setCenter_(center);
    stripTouch.setTransform_(rot);

    stripPill.setTransform_([1, 0, 0, 1, 0, 0]);
    stripPill.setBounds_([0, 0, PILL_W, PILL_H]);
    const pillOffset = isLeft ? -3 : 3;
    stripPill.setCenter_([
      center[0] + (side ? 0 : pillOffset),
      center[1] + (side ? (currentOrient === 3 ? pillOffset : -pillOffset) : 0)
    ]);
    stripPill.setTransform_(rot);
    stripPill.setBackgroundColor_(makeAccentColor(cfg.accent, 0.52));
    try {
      stripPill.layer().setBorderColor_(makeWhiteColor(0.65).CGColor());
    } catch (_) {}

    stripWin.setHidden_(!cfg.enabled);
  }

  // =========================================================================
  // 4. Radial Pie Renderer
  // =========================================================================

  function computePieGeometry(sw, sh) {
    pieOuterR = Math.min(140, Math.floor(Math.min(sw, sh) * 0.36));
    pieHubR = Math.max(36, Math.round(pieOuterR * 0.30));
    pieDeadzoneR = Math.max(30, Math.round(pieOuterR * 0.257));
    pieIconR = Math.round(pieOuterR * 0.67);
  }

  function buildPieWindow(scene) {
    const size = getScreenSize(scene);
    currentScreenW = size[0];
    currentScreenH = size[1];
    currentOrient = getOrientation();
    computePieGeometry(currentScreenW, currentScreenH);

    const w = scene
      ? cls("UIWindow").alloc().initWithWindowScene_(scene)
      : cls("UIWindow").alloc().initWithFrame_([0, 0, currentScreenW, currentScreenH]);
    w.setTag_(TAG_PIE_WIN);
    w.setWindowLevel_(WIN_LEVEL_PIE_DRAG);
    w.setBackgroundColor_(makeClearColor());
    w.setHidden_(true);
    whenGone(w, "setHidden:", 1);

    const stage = cls("UIView").alloc().initWithFrame_([0, 0, currentScreenW, currentScreenH]);
    stage.setBackgroundColor_(makeColor(0.0, 0.0, 0.0, 0.18));
    stage.setUserInteractionEnabled_(true);
    w.addSubview_(stage);

    const touch = makeTouchReceiver(TAG_PIE_TOUCH, [0, 0, currentScreenW, currentScreenH]);
    touch.setUserInteractionEnabled_(false);
    stage.addSubview_(touch);

    const dim = pieOuterR * 2;
    const container = cls("UIView").alloc().initWithFrame_([0, 0, dim, dim]);
    container.setBackgroundColor_(makeClearColor());
    container.setUserInteractionEnabled_(false);
    container.setClipsToBounds_(false);
    stage.addSubview_(container);

    const backdrop = ensureBlurView([0, 0, dim, dim], pieOuterR);
    container.addSubview_(backdrop);

    const ringBorder = cls("UIView").alloc().initWithFrame_([0, 0, dim, dim]);
    ringBorder.setBackgroundColor_(makeDarkColor(0.28));
    ringBorder.setUserInteractionEnabled_(false);
    ringBorder.layer().setCornerRadius_(pieOuterR);
    ringBorder.layer().setBorderWidth_(1.5);
    try {
      ringBorder.layer().setBorderColor_(makeWhiteColor(0.24).CGColor());
    } catch (_) {}
    container.addSubview_(ringBorder);

    // Optional CAShapeLayer wedge highlight & radial dividers (safe fallback if CGPath fails).
    let wedgeLayer = null;
    let dividerLayer = null;
    try {
      const CAShapeLayer = cls("CAShapeLayer");
      if (CAShapeLayer) {
        wedgeLayer = CAShapeLayer.layer();
        wedgeLayer.setFrame_([0, 0, dim, dim]);
        container.layer().addSublayer_(wedgeLayer);

        dividerLayer = CAShapeLayer.layer();
        dividerLayer.setFrame_([0, 0, dim, dim]);
        dividerLayer.setLineWidth_(1.0);
        try {
          dividerLayer.setStrokeColor_(makeWhiteColor(0.14).CGColor());
          dividerLayer.setFillColor_(makeClearColor().CGColor());
        } catch (_) {}
        container.layer().addSublayer_(dividerLayer);
      }
    } catch (e) {
      safeLog("CAShapeLayer unavailable, using radial node highlight:", e);
      wedgeSupported = false;
      wedgeLayer = null;
      dividerLayer = null;
    }

    // Build 8 reusable slice nodes.
    const nodeSize = 54;
    const nodes = [];
    for (let i = 0; i < MAX_SLICES; i++) {
      const holder = cls("UIView").alloc().initWithFrame_([0, 0, nodeSize, nodeSize]);
      holder.setBackgroundColor_(makeClearColor());
      holder.setUserInteractionEnabled_(false);
      container.addSubview_(holder);

      const tile = cls("UIView").alloc().initWithFrame_([3, 3, 48, 48]);
      tile.setBackgroundColor_(makeColor(0.14, 0.18, 0.28, 0.90));
      tile.layer().setCornerRadius_(13);
      tile.layer().setBorderWidth_(1.5);
      tile.setClipsToBounds_(true);
      try {
        tile.layer().setBorderColor_(makeWhiteColor(0.22).CGColor());
      } catch (_) {}
      holder.addSubview_(tile);

      const iconView = cls("UIImageView").alloc().initWithFrame_([2, 2, 44, 44]);
      iconView.setContentMode_(2);
      iconView.layer().setCornerRadius_(10);
      iconView.setClipsToBounds_(true);
      iconView.setHidden_(true);
      tile.addSubview_(iconView);

      const glyphLabel = makeLabel([0, 0, 48, 48], "?", 18, true, makeWhiteColor(0.96), 1);
      tile.addSubview_(glyphLabel);

      const subBadge = makeLabel([33, 33, 18, 18], "+", 12, true, makeWhiteColor(1.0), 1);
      subBadge.setBackgroundColor_(makeColor(0.13, 0.83, 0.93, 0.95));
      subBadge.layer().setCornerRadius_(9);
      subBadge.setClipsToBounds_(true);
      subBadge.setHidden_(true);
      holder.addSubview_(subBadge);

      nodes.push({ holder, tile, iconView, glyphLabel, subBadge });
    }

    // Center hub.
    const hubDim = pieHubR * 2;
    const hub = cls("UIView").alloc().initWithFrame_([
      pieOuterR - pieHubR,
      pieOuterR - pieHubR,
      hubDim,
      hubDim
    ]);
    hub.setBackgroundColor_(makeDarkColor(0.92));
    hub.layer().setCornerRadius_(pieHubR);
    hub.layer().setBorderWidth_(2.0);
    hub.setUserInteractionEnabled_(false);
    hub.setClipsToBounds_(true);
    container.addSubview_(hub);

    const hubTitle = makeLabel([6, pieHubR - 17, hubDim - 12, 20], "JinPie", 13, true, makeWhiteColor(0.98), 1);
    hub.addSubview_(hubTitle);

    const hubSub = makeLabel([6, pieHubR + 2, hubDim - 12, 15], "Slide", 10, false, makeWhiteColor(0.68), 1);
    hub.addSubview_(hubSub);

    pieWin = w;
    pieStage = stage;
    pieTouch = touch;
    pieContainer = container;
    pieBackdrop = backdrop;
    pieRingBorder = ringBorder;
    pieWedgeLayer = wedgeLayer;
    pieDividerLayer = dividerLayer;
    pieHub = hub;
    pieHubTitle = hubTitle;
    pieHubSub = hubSub;
    pieNodes = nodes;
  }

  function ensurePieWindow() {
    if (pieWin && pieStage && pieContainer) return true;
    const scene = currentScene || findActiveWindowScene();
    if (!scene) return false;
    currentScene = scene;
    buildPieWindow(scene);
    layoutPieStage();
    safeLog("step: pie window ready");
    return !!(pieWin && pieStage && pieContainer);
  }

  function ensurePickerCard() {
    if (!ensurePieWindow()) return false;
    if (pickerCard) return true;
    buildPickerCard(pieStage);
    safeLog("step: picker ready");
    return !!pickerCard;
  }

  function layoutPieStage() {
    if (!pieWin || !pieStage || !pieTouch) return;
    const size = getScreenSize(currentScene);
    currentScreenW = size[0];
    currentScreenH = size[1];
    currentOrient = getOrientation();
    computePieGeometry(currentScreenW, currentScreenH);

    const winFrame = fixedRect([0, 0, currentScreenW, currentScreenH], currentScreenW, currentScreenH, currentOrient);
    pieWin.setFrame_(winFrame);

    const side = currentOrient >= 3;
    const center = side ? [currentScreenH / 2, currentScreenW / 2] : [currentScreenW / 2, currentScreenH / 2];
    const rot = makeRotationTransform(orientAngle(currentOrient));

    pieStage.setTransform_([1, 0, 0, 1, 0, 0]);
    pieStage.setBounds_([0, 0, currentScreenW, currentScreenH]);
    pieStage.setCenter_(center);
    pieStage.setTransform_(rot);

    pieTouch.setFrame_([0, 0, currentScreenW, currentScreenH]);

    const dim = pieOuterR * 2;
    const hubDim = pieHubR * 2;
    pieContainer.setBounds_([0, 0, dim, dim]);
    pieBackdrop.setFrame_([0, 0, dim, dim]);
    pieBackdrop.layer().setCornerRadius_(pieOuterR);
    pieRingBorder.setFrame_([0, 0, dim, dim]);
    pieRingBorder.layer().setCornerRadius_(pieOuterR);
    if (pieWedgeLayer) pieWedgeLayer.setFrame_([0, 0, dim, dim]);
    if (pieDividerLayer) pieDividerLayer.setFrame_([0, 0, dim, dim]);
    pieHub.setFrame_([pieOuterR - pieHubR, pieOuterR - pieHubR, hubDim, hubDim]);
    pieHub.layer().setCornerRadius_(pieHubR);
    pieHubTitle.setFrame_([6, pieHubR - 17, hubDim - 12, 20]);
    pieHubSub.setFrame_([6, pieHubR + 2, hubDim - 12, 15]);

    if (pickerCard) {
      pickerCard.setCenter_([currentScreenW / 2, currentScreenH / 2]);
    }
  }

  function animateContainerEntry() {
    try {
      const CA = cls("CABasicAnimation");
      if (!CA || !pieContainer) return;
      const anim = CA.animationWithKeyPath_("transform.scale");
      anim.setFromValue_(0.86);
      anim.setToValue_(1.0);
      anim.setDuration_(0.14);
      try {
        anim.setTimingFunction_(cls("CAMediaTimingFunction").functionWithName_("easeOut"));
      } catch (_) {}
      pieContainer.layer().addAnimation_forKey_(anim, "jinpie.pop");
    } catch (_) {}
  }

  function updateDividers(count) {
    if (!wedgeSupported || !pieDividerLayer) return;
    try {
      const BP = cls("UIBezierPath");
      if (!BP) return;
      const path = BP.bezierPath();
      const step = (2 * Math.PI) / count;
      const cx = pieOuterR;
      const cy = pieOuterR;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 - step / 2 + i * step;
        const x1 = cx + Math.cos(a) * (pieHubR + 2);
        const y1 = cy + Math.sin(a) * (pieHubR + 2);
        const x2 = cx + Math.cos(a) * (pieOuterR - 2);
        const y2 = cy + Math.sin(a) * (pieOuterR - 2);
        path.moveToPoint_([x1, y1]);
        path.addLineToPoint_([x2, y2]);
      }
      pieDividerLayer.setPath_(path.CGPath());
    } catch (e) {
      safeLog("divider path fallback:", e);
      wedgeSupported = false;
    }
  }

  function updateWedgeHighlight(idx, count, accent) {
    if (!wedgeSupported || !pieWedgeLayer) return;
    try {
      if (idx < 0 || idx >= count) {
        pieWedgeLayer.setPath_(null);
        return;
      }
      const BP = cls("UIBezierPath");
      if (!BP) return;
      const step = (2 * Math.PI) / count;
      const startA = -Math.PI / 2 - step / 2 + idx * step;
      const endA = startA + step;
      const cx = pieOuterR;
      const cy = pieOuterR;
      const path = BP.bezierPath();
      path.addArcWithCenter_radius_startAngle_endAngle_clockwise_([cx, cy], pieOuterR - 2, startA, endA, true);
      path.addArcWithCenter_radius_startAngle_endAngle_clockwise_([cx, cy], pieHubR + 2, endA, startA, false);
      path.closePath();
      pieWedgeLayer.setPath_(path.CGPath());
      pieWedgeLayer.setFillColor_(makeAccentColor(accent, accent.softA).CGColor());
      pieWedgeLayer.setStrokeColor_(makeAccentColor(accent, 0.72).CGColor());
      pieWedgeLayer.setLineWidth_(1.5);
    } catch (e) {
      safeLog("wedge path fallback:", e);
      wedgeSupported = false;
      try {
        pieWedgeLayer.setPath_(null);
      } catch (_) {}
    }
  }

  function populatePieSlices(items, cfg) {
    const count = items.length;
    const step = (2 * Math.PI) / count;

    for (let i = 0; i < MAX_SLICES; i++) {
      const node = pieNodes[i];
      if (i >= count) {
        node.holder.setHidden_(true);
        continue;
      }
      const info = resolveAppInfo(items[i]);
      const angle = -Math.PI / 2 + i * step;
      const nx = pieOuterR + Math.cos(angle) * pieIconR;
      const ny = pieOuterR + Math.sin(angle) * pieIconR;

      node.holder.setHidden_(false);
      node.holder.setCenter_([nx, ny]);
      node.holder.setTransform_(makeScaleTransform(1.0, 1.0));

      if (info.icon) {
        node.iconView.setImage_(info.icon);
        node.iconView.setHidden_(false);
        node.glyphLabel.setHidden_(true);
        node.tile.setBackgroundColor_(makeDarkColor(0.65));
      } else {
        node.iconView.setHidden_(true);
        node.glyphLabel.setHidden_(false);
        node.glyphLabel.setText_(info.glyph);
        node.tile.setBackgroundColor_(makeColor(info.rgb[0], info.rgb[1], info.rgb[2], 0.90));
      }

      try {
        node.tile.layer().setBorderColor_(makeWhiteColor(0.24).CGColor());
      } catch (_) {}
      node.tile.layer().setBorderWidth_(1.5);

      if (info.isSub) {
        node.subBadge.setHidden_(false);
        node.subBadge.setBackgroundColor_(makeAccentColor(cfg.accent, 0.95));
      } else {
        node.subBadge.setHidden_(true);
      }
    }

    updateDividers(count);
    updateWedgeHighlight(-1, count, cfg.accent);
    try {
      pieHub.layer().setBorderColor_(makeAccentColor(cfg.accent, 0.85).CGColor());
    } catch (_) {}
    updateHubText(-1, cfg);
  }

  function updateHubText(idx, cfg) {
    if (!pieHubTitle || !pieHubSub) return;
    if (idx >= 0 && idx < currentItems.length) {
      const info = resolveAppInfo(currentItems[idx]);
      pieHubTitle.setText_(info.name);
      pieHubSub.setText_(info.isSub ? "Open Pie" : info.isAction ? "Action" : "Release");
      pieHubTitle.setTextColor_(makeAccentColor(cfg.accent, 1.0));
    } else if (currentSubKey) {
      const sub = SUB_PIES[currentSubKey];
      pieHubTitle.setText_(sub ? sub.title : "Sub-Pie");
      pieHubSub.setText_("Back");
      pieHubTitle.setTextColor_(makeWhiteColor(0.96));
    } else {
      pieHubTitle.setText_("JinPie");
      pieHubSub.setText_(mode === "sub" ? "Cancel" : "Slide");
      pieHubTitle.setTextColor_(makeWhiteColor(0.96));
    }
  }

  function setActiveSlice(nextIdx, cfg) {
    if (nextIdx === activeSliceIdx) return;
    const prevIdx = activeSliceIdx;
    activeSliceIdx = nextIdx;

    if (prevIdx >= 0 && prevIdx < pieNodes.length) {
      const prev = pieNodes[prevIdx];
      prev.holder.setTransform_(makeScaleTransform(1.0, 1.0));
      prev.tile.layer().setBorderWidth_(1.5);
      try {
        prev.tile.layer().setBorderColor_(makeWhiteColor(0.24).CGColor());
      } catch (_) {}
    }

    if (nextIdx >= 0 && nextIdx < pieNodes.length) {
      const cur = pieNodes[nextIdx];
      cur.holder.setTransform_(makeScaleTransform(1.18, 1.18));
      cur.tile.layer().setBorderWidth_(2.5);
      try {
        cur.tile.layer().setBorderColor_(makeAccentColor(cfg.accent, cfg.accent.borderA).CGColor());
      } catch (_) {}
      triggerSelectionHaptic();
    }

    updateWedgeHighlight(nextIdx, currentItems.length, cfg.accent);
    updateHubText(nextIdx, cfg);
  }

  function sliceIndexForPoint(px, py) {
    const dx = px - pieCenterX;
    const dy = py - pieCenterY;
    const dist = Math.hypot(dx, dy);
    if (dist < pieDeadzoneR) return -1;
    const count = currentItems.length;
    if (count <= 0) return -1;
    const step = (2 * Math.PI) / count;
    const angle = Math.atan2(dy, dx);
    let shifted = (angle + Math.PI / 2 + step / 2) % (2 * Math.PI);
    if (shifted < 0) shifted += 2 * Math.PI;
    return Math.floor(shifted / step) % count;
  }

  function openPie(subKey, anchorX, anchorY, interactive) {
    if (!ensurePieWindow()) return;
    const cfg = getConfig();
    layoutPieStage();

    currentSubKey = subKey || null;
    if (subKey && SUB_PIES[subKey]) {
      currentItems = SUB_PIES[subKey].items.slice(0, MAX_SLICES);
    } else {
      currentItems = cfg.slices.slice(0, MAX_SLICES);
    }

    const margin = pieOuterR + 14;
    if (anchorX === null || anchorY === null) {
      const isLeft = cfg.edgeSide === "Left";
      const startX = isLeft ? 16 : currentScreenW - 16;
      const startY = currentScreenH * (cfg.yPct / 100.0);
      anchorX = isLeft ? startX + 120 : startX - 120;
      anchorY = startY;
    }

    pieCenterX = Math.max(margin, Math.min(currentScreenW - margin, anchorX));
    pieCenterY = Math.max(margin + 24, Math.min(currentScreenH - margin - 24, anchorY));

    pieContainer.setCenter_([pieCenterX, pieCenterY]);
    pieContainer.setHidden_(false);
    if (pickerCard) pickerCard.setHidden_(true);

    activeSliceIdx = -1;
    mode = interactive ? "sub" : "drag";
    pieWin.setWindowLevel_(interactive ? WIN_LEVEL_PIE_INTERACTIVE : WIN_LEVEL_PIE_DRAG);
    pieTouch.setUserInteractionEnabled_(!!interactive);

    populatePieSlices(currentItems, cfg);
    pieWin.setHidden_(false);
    animateContainerEntry();
  }

  function closePie() {
    mode = "idle";
    currentSubKey = null;
    activeSliceIdx = -1;
    if (pieTouch) pieTouch.setUserInteractionEnabled_(false);
    if (pickerCard) pickerCard.setHidden_(true);
    if (pieContainer) pieContainer.setHidden_(false);
    if (pieWin) {
      pieWin.setWindowLevel_(WIN_LEVEL_PIE_DRAG);
      pieWin.setHidden_(true);
    }
  }

  // =========================================================================
  // 5. Quick App Picker Overlay (Long-Press on Edge Pill)
  // =========================================================================

  function pointInRect(px, py, r) {
    return px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3];
  }

  function buildPickerCard(stage) {
    const cw = 300;
    const ch = 420;
    const card = ensureBlurView([0, 0, cw, ch], 24);
    const cardBody = getBlurContentView(card);
    card.setCenter_([currentScreenW / 2, currentScreenH / 2]);
    card.setHidden_(true);
    card.layer().setBorderWidth_(1.5);
    try {
      card.layer().setBorderColor_(makeWhiteColor(0.22).CGColor());
    } catch (_) {}
    stage.addSubview_(card);

    const tint = cls("UIView").alloc().initWithFrame_([0, 0, cw, ch]);
    tint.setBackgroundColor_(makeDarkColor(0.55));
    tint.setUserInteractionEnabled_(false);
    cardBody.addSubview_(tint);

    pickerTitleLabel = makeLabel([18, 14, 180, 26], "Quick App Picker", 17, true, makeWhiteColor(0.98), 0);
    cardBody.addSubview_(pickerTitleLabel);

    pickerCloseRect = [cw - 48, 12, 34, 30];
    const closeBtn = makeLabel(pickerCloseRect, "✕", 16, true, makeWhiteColor(0.9), 1);
    closeBtn.setBackgroundColor_(makeWhiteColor(0.14));
    closeBtn.layer().setCornerRadius_(15);
    closeBtn.setClipsToBounds_(true);
    cardBody.addSubview_(closeBtn);

    // Mode toggle + Target slice pill.
    pickerModeRect = [16, 48, 134, 30];
    pickerModeLabel = makeLabel(pickerModeRect, "Mode: Launch", 12, true, makeWhiteColor(0.98), 1);
    pickerModeLabel.setBackgroundColor_(makeColor(0.13, 0.83, 0.93, 0.42));
    pickerModeLabel.layer().setCornerRadius_(10);
    pickerModeLabel.setClipsToBounds_(true);
    cardBody.addSubview_(pickerModeLabel);

    pickerSlotRect = [158, 48, 126, 30];
    pickerSlotLabel = makeLabel(pickerSlotRect, "Slice: #1", 12, true, makeWhiteColor(0.95), 1);
    pickerSlotLabel.setBackgroundColor_(makeWhiteColor(0.12));
    pickerSlotLabel.layer().setCornerRadius_(10);
    pickerSlotLabel.setClipsToBounds_(true);
    cardBody.addSubview_(pickerSlotLabel);

    // 3 x 4 app grid (12 per page).
    pickerTiles = [];
    pickerTileRects = [];
    const cols = 3;
    const rows = 4;
    const tileW = 84;
    const tileH = 66;
    const gapX = 8;
    const gapY = 8;
    const startX = (cw - (cols * tileW + (cols - 1) * gapX)) / 2;
    const startY = 92;

    for (let i = 0; i < cols * rows; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const rx = startX + col * (tileW + gapX);
      const ry = startY + row * (tileH + gapY);
      const r = [rx, ry, tileW, tileH];
      pickerTileRects.push(r);

      const tile = cls("UIView").alloc().initWithFrame_(r);
      tile.setBackgroundColor_(makeWhiteColor(0.08));
      tile.layer().setCornerRadius_(12);
      tile.setClipsToBounds_(true);
      tile.setUserInteractionEnabled_(false);
      cardBody.addSubview_(tile);

      const iconV = cls("UIImageView").alloc().initWithFrame_([(tileW - 34) / 2, 6, 34, 34]);
      iconV.setContentMode_(2);
      iconV.layer().setCornerRadius_(8);
      iconV.setClipsToBounds_(true);
      iconV.setHidden_(true);
      tile.addSubview_(iconV);

      const glyphL = makeLabel([(tileW - 34) / 2, 6, 34, 34], "?", 14, true, makeWhiteColor(0.96), 1);
      glyphL.layer().setCornerRadius_(8);
      glyphL.setClipsToBounds_(true);
      tile.addSubview_(glyphL);

      const nameL = makeLabel([4, 44, tileW - 8, 18], "", 10, false, makeWhiteColor(0.92), 1);
      tile.addSubview_(nameL);

      pickerTiles.push({ tile, iconV, glyphL, nameL, bundleId: "" });
    }

    // Pagination footer.
    pickerPrevRect = [16, ch - 42, 72, 30];
    const prevBtn = makeLabel(pickerPrevRect, "‹ Prev", 12, true, makeWhiteColor(0.95), 1);
    prevBtn.setBackgroundColor_(makeWhiteColor(0.12));
    prevBtn.layer().setCornerRadius_(10);
    prevBtn.setClipsToBounds_(true);
    cardBody.addSubview_(prevBtn);

    pickerPageLabel = makeLabel([96, ch - 42, 108, 30], "1 / 1", 12, false, makeWhiteColor(0.75), 1);
    cardBody.addSubview_(pickerPageLabel);

    pickerNextRect = [cw - 88, ch - 42, 72, 30];
    const nextBtn = makeLabel(pickerNextRect, "Next ›", 12, true, makeWhiteColor(0.95), 1);
    nextBtn.setBackgroundColor_(makeWhiteColor(0.12));
    nextBtn.layer().setCornerRadius_(10);
    nextBtn.setClipsToBounds_(true);
    cardBody.addSubview_(nextBtn);

    pickerCard = card;
  }

  function renderPickerPage() {
    const cfg = getConfig();
    const apps = loadAllInstalledApps();
    const perPage = pickerTiles.length;
    const totalPages = Math.max(1, Math.ceil(apps.length / perPage));
    pickerPage = Math.max(0, Math.min(totalPages - 1, pickerPage));
    pickerTargetSlot = pickerTargetSlot % cfg.count;

    pickerPageLabel.setText_((pickerPage + 1) + " / " + totalPages);
    pickerModeLabel.setText_(pickerAssignMode ? "Mode: Assign" : "Mode: Launch");
    pickerModeLabel.setBackgroundColor_(
      pickerAssignMode ? makeAccentColor(cfg.accent, 0.55) : makeWhiteColor(0.14)
    );
    pickerSlotLabel.setText_("Slice: #" + (pickerTargetSlot + 1));

    const startIdx = pickerPage * perPage;
    for (let i = 0; i < perPage; i++) {
      const slot = pickerTiles[i];
      const idx = startIdx + i;
      if (idx >= apps.length) {
        slot.tile.setHidden_(true);
        slot.bundleId = "";
        continue;
      }
      const app = apps[idx];
      slot.tile.setHidden_(false);
      slot.bundleId = app.bundleId;
      slot.nameL.setText_(app.name);
      const icon = getAppIcon(app.bundleId);
      if (icon) {
        slot.iconV.setImage_(icon);
        slot.iconV.setHidden_(false);
        slot.glyphL.setHidden_(true);
      } else {
        const rgb = hashColor(app.bundleId);
        slot.iconV.setHidden_(true);
        slot.glyphL.setHidden_(false);
        slot.glyphL.setText_(glyphFromName(app.name));
        slot.glyphL.setBackgroundColor_(makeColor(rgb[0], rgb[1], rgb[2], 0.9));
      }
    }
  }

  function openPicker() {
    if (!ensurePickerCard()) return;
    layoutPieStage();
    mode = "picker";
    currentSubKey = null;
    activeSliceIdx = -1;
    pieContainer.setHidden_(true);
    pickerCard.setHidden_(false);
    pieWin.setWindowLevel_(WIN_LEVEL_PIE_INTERACTIVE);
    pieTouch.setUserInteractionEnabled_(true);
    renderPickerPage();
    pieWin.setHidden_(false);
    triggerImpactHaptic();
  }

  function handlePickerTap(sx, sy) {
    if (!pickerCard) {
      closePie();
      return;
    }
    const cf = pickerCard.frame();
    const lx = sx - cf[0];
    const ly = sy - cf[1];

    // Tap outside card closes picker.
    if (lx < 0 || ly < 0 || lx > cf[2] || ly > cf[3]) {
      closePie();
      return;
    }
    if (pointInRect(lx, ly, pickerCloseRect)) {
      closePie();
      return;
    }
    if (pointInRect(lx, ly, pickerModeRect)) {
      pickerAssignMode = !pickerAssignMode;
      renderPickerPage();
      triggerSelectionHaptic();
      return;
    }
    if (pointInRect(lx, ly, pickerSlotRect)) {
      const cfg = getConfig();
      pickerTargetSlot = (pickerTargetSlot + 1) % cfg.count;
      renderPickerPage();
      triggerSelectionHaptic();
      return;
    }
    if (pointInRect(lx, ly, pickerPrevRect)) {
      pickerPage = Math.max(0, pickerPage - 1);
      renderPickerPage();
      triggerSelectionHaptic();
      return;
    }
    if (pointInRect(lx, ly, pickerNextRect)) {
      const apps = loadAllInstalledApps();
      const totalPages = Math.max(1, Math.ceil(apps.length / pickerTiles.length));
      pickerPage = Math.min(totalPages - 1, pickerPage + 1);
      renderPickerPage();
      triggerSelectionHaptic();
      return;
    }
    for (let i = 0; i < pickerTileRects.length; i++) {
      if (pointInRect(lx, ly, pickerTileRects[i])) {
        const slot = pickerTiles[i];
        if (!slot.bundleId) return;
        if (pickerAssignMode) {
          const key = "slice" + (pickerTargetSlot + 1);
          sessionOverrides[key] = slot.bundleId;
          delete appInfoCache[slot.bundleId];
          pickerTitleLabel.setText_("Assigned #" + (pickerTargetSlot + 1));
          triggerImpactHaptic();
          after(0.75, function () {
            try {
              if (pickerTitleLabel) pickerTitleLabel.setText_("Quick App Picker");
            } catch (_) {}
          });
        } else {
          const target = slot.bundleId;
          closePie();
          triggerImpactHaptic();
          launchTarget(target);
        }
        return;
      }
    }
  }

  // =========================================================================
  // 6. Touch / Gesture State Machine & Bootstrap
  // =========================================================================

  function getTouchInStage(event) {
    try {
      const touches = event ? event.allTouches() : null;
      const touch = touches ? touches.anyObject() : null;
      if (!touch || !pieStage) return null;
      const pt = touch.locationInView_(pieStage);
      if (!pt || pt.length < 2) return null;
      return [Number(pt[0]), Number(pt[1])];
    } catch (_) {
      return null;
    }
  }

  function handleTouchBegan(tag, event) {
    const cfg = getConfig();
    if (!cfg.enabled) return;

    if (tag === TAG_STRIP_TOUCH) {
      ensurePieWindow();
      const pt = getTouchInStage(event);
      const isLeft = cfg.edgeSide === "Left";
      const sx = pt ? pt[0] : (isLeft ? 16 : currentScreenW - 16);
      const sy = pt ? pt[1] : currentScreenH * (cfg.yPct / 100.0);

      touchStartX = sx;
      touchStartY = sy;
      dragMovedPastLimit = false;
      pressToken += 1;
      const myToken = pressToken;

      const anchorX = isLeft ? sx + 120 : sx - 120;
      openPie(null, anchorX, sy, false);
      triggerSelectionHaptic();

      after(LONG_PRESS_SEC, function () {
        try {
          if (pressToken === myToken && mode === "drag" && !dragMovedPastLimit) {
            openPicker();
          }
        } catch (e) {
          safeLog("long press error:", e);
        }
      });
    } else if (tag === TAG_PIE_TOUCH) {
      const pt = getTouchInStage(event);
      if (!pt) return;
      if (mode === "sub") {
        const idx = sliceIndexForPoint(pt[0], pt[1]);
        setActiveSlice(idx, cfg);
      }
    }
  }

  function handleTouchMoved(tag, event) {
    if (mode !== "drag" && mode !== "sub") return;
    const pt = getTouchInStage(event);
    if (!pt) return;

    if (tag === TAG_STRIP_TOUCH && !dragMovedPastLimit) {
      const moved = Math.hypot(pt[0] - touchStartX, pt[1] - touchStartY);
      if (moved > LONG_PRESS_MOVE_LIMIT) {
        dragMovedPastLimit = true;
      }
    }

    const idx = sliceIndexForPoint(pt[0], pt[1]);
    setActiveSlice(idx, getConfig());
  }

  function handleTouchEnded(tag, event) {
    pressToken += 1;
    const pt = getTouchInStage(event);

    if (mode === "picker") {
      if (tag === TAG_PIE_TOUCH && pt) {
        handlePickerTap(pt[0], pt[1]);
      }
      return;
    }

    if (mode === "drag" || mode === "sub") {
      let idx = activeSliceIdx;
      if (pt) {
        const computed = sliceIndexForPoint(pt[0], pt[1]);
        if (computed !== -1 || mode === "sub") idx = computed;
      }

      if (idx >= 0 && idx < currentItems.length) {
        const target = currentItems[idx];
        triggerImpactHaptic();
        if (target && target.indexOf("sub:") === 0 && SUB_PIES[target]) {
          // Enter level-2 interactive sub-pie at the same center.
          openPie(target, pieCenterX, pieCenterY, true);
        } else {
          closePie();
          launchTarget(target);
        }
        return;
      }

      // Deadzone or outside release.
      if (mode === "sub" && pt) {
        const dist = Math.hypot(pt[0] - pieCenterX, pt[1] - pieCenterY);
        if (dist < pieDeadzoneR && currentSubKey) {
          // Tap center hub returns to parent pie.
          triggerSelectionHaptic();
          openPie(null, pieCenterX, pieCenterY, true);
          return;
        }
      }
      closePie();
    }
  }

  function handleTouchCancelled() {
    pressToken += 1;
    if (mode === "drag") {
      closePie();
    }
  }

  function installTouchHooks() {
    if (hooksInstalled) return;
    hooksInstalled = true;

    hook("UIProgressView", "touchesBegan:withEvent:", function (self, orig, touches, event) {
      let tag = 0;
      try {
        tag = Number(self.tag());
      } catch (_) {}
      if (tag === TAG_STRIP_TOUCH || tag === TAG_PIE_TOUCH) {
        try {
          handleTouchBegan(tag, event);
        } catch (e) {
          safeLog("touchesBegan error:", e);
        }
        return;
      }
      orig(touches, event);
    });

    hook("UIProgressView", "touchesMoved:withEvent:", function (self, orig, touches, event) {
      let tag = 0;
      try {
        tag = Number(self.tag());
      } catch (_) {}
      if (tag === TAG_STRIP_TOUCH || tag === TAG_PIE_TOUCH) {
        try {
          handleTouchMoved(tag, event);
        } catch (e) {
          safeLog("touchesMoved error:", e);
        }
        return;
      }
      orig(touches, event);
    });

    hook("UIProgressView", "touchesEnded:withEvent:", function (self, orig, touches, event) {
      let tag = 0;
      try {
        tag = Number(self.tag());
      } catch (_) {}
      if (tag === TAG_STRIP_TOUCH || tag === TAG_PIE_TOUCH) {
        try {
          handleTouchEnded(tag, event);
        } catch (e) {
          safeLog("touchesEnded error:", e);
        }
        return;
      }
      orig(touches, event);
    });

    hook("UIProgressView", "touchesCancelled:withEvent:", function (self, orig, touches, event) {
      let tag = 0;
      try {
        tag = Number(self.tag());
      } catch (_) {}
      if (tag === TAG_STRIP_TOUCH || tag === TAG_PIE_TOUCH) {
        try {
          handleTouchCancelled();
        } catch (e) {
          safeLog("touchesCancelled error:", e);
        }
        return;
      }
      orig(touches, event);
    });
  }

  function refreshOverlay(reason) {
    try {
      const cfg = getConfig();
      const scene = findActiveWindowScene();
      if (!scene) {
        if (reason === "boot") safeLog("waiting for active SpringBoard windowScene");
        return;
      }
      if (!stripWin) {
        buildStripWindow(scene);
        safeLog("step: strip ready");
      } else if (currentScene !== scene) {
        try {
          stripWin.setWindowScene_(scene);
          if (pieWin) pieWin.setWindowScene_(scene);
          currentScene = scene;
        } catch (_) {}
      }
      layoutStripWindow(cfg);
      if (mode !== "idle" && !cfg.enabled) {
        closePie();
      } else if (mode === "sub" || mode === "picker") {
        layoutPieStage();
      }
    } catch (e) {
      safeLog("refreshOverlay error:", e);
    }
  }

  function bootstrap() {
    try {
      safeLog("JinPie v1.0.1 loading on", device.model, "iOS", device.system);
      cleanupExistingWindows();
      safeLog("step: cleanup done");
      installTouchHooks();
      safeLog("step: hooks ready");
      refreshOverlay("boot");

      onPrefs(function () {
        try {
          const keys = Object.keys(sessionOverrides);
          for (let i = 0; i < keys.length; i++) {
            delete sessionOverrides[keys[i]];
          }
          refreshOverlay("prefs");
        } catch (e) {
          safeLog("onPrefs error:", e);
        }
      });

      onSwitch(function (on) {
        try {
          isActive = !!on;
          if (!isActive) closePie();
          refreshOverlay("switch");
        } catch (e) {
          safeLog("onSwitch error:", e);
        }
      });

      // Lightweight orientation / display scene watchdog (no layoutSubviews hook).
      stopWatchdog = every(8, function () {
        try {
          refreshOverlay("watchdog");
        } catch (_) {}
      });

      after(1.5, function () {
        try {
          refreshOverlay("delayed");
        } catch (_) {}
      });

      safeLog("JinPie v1.0.1 ready");
    } catch (e) {
      safeLog("bootstrap error:", e);
    }
  }

  try {
    bootstrap();
  } catch (e) {
    safeLog("fatal top-level error:", e);
  }
})();
