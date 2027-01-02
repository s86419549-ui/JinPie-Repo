// JinPie v1.1.0 - AutoHotPie-style radial pie launcher for iOS 27 JinSB.
// Built strictly against verified 34306/jinsb Script.m / Hook.m runtime APIs.
// Globals used: cls, hook, views, after, every, pref, onPrefs, onSwitch, whenGone, log, device.
// No Objective-C blocks (@?) are passed from JS.
// Invariants:
//   - Always add subviews to getBlurContentView(view) for UIVisualEffectView.
//   - Lazy-initialize pieWin and pickerCard on first use (boot creates only stripWin).

(function () {
  "use strict";

  // =========================================================================
  // 1. Constants, Config & Cached Palette
  // =========================================================================

  const VERSION = "1.3.0";

  const TAG_STRIP_WIN = 4870145;
  const TAG_PIE_WIN = 4870146;
  const TAG_STRIP_TOUCH = 4870161;
  const TAG_PIE_TOUCH = 4870162;

  const WIN_LEVEL_STRIP = 2050.0;
  const WIN_LEVEL_PIE_DRAG = 2049.0;
  const WIN_LEVEL_PIE_INTERACTIVE = 2051.0;

  // Dual trigger geometries.
  const FLOAT_WIN_W = 56;
  const FLOAT_WIN_H = 56;
  const FLOAT_BTN_SIZE = 44;
  const FLOAT_EDGE_INSET = 10;

  const WIDE_WIN_W = 44;
  const WIDE_WIN_H = 150;
  const WIDE_PILL_W = 10;
  const WIDE_PILL_H = 84;

  // Gesture timing & thresholds.
  const TAP_MAX_MS = 350;
  const LONG_PRESS_SEC = 0.65;
  const HOVER_SUB_SEC = 0.35;
  const DRAG_MOVE_LIMIT = 14;
  const MOVE_THROTTLE_MS = 50;
  const MAX_SLICES = 8;

  // Reusable CGAffineTransform arrays (zero per-move allocations).
  const IDENTITY_TRANSFORM = [1, 0, 0, 1, 0, 0];
  const ACTIVE_SCALE_TRANSFORM = [1.18, 0, 0, 1.18, 0, 0];

  const DEFAULT_SLICES = [
    "com.apple.mobilesafari",
    "sub:social",
    "com.apple.camera",
    "sub:tools",
    "sub:system",
    "sub:media",
    "com.apple.mobilephone",
    "com.apple.Maps"
  ];

  const ACCENTS = {
    Cyan: { r: 0.13, g: 0.83, b: 0.93 },
    Orange: { r: 0.98, g: 0.57, b: 0.24 },
    Purple: { r: 0.66, g: 0.45, b: 0.98 },
    Emerald: { r: 0.20, g: 0.84, b: 0.56 }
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
        "com.apple.weather",
        "com.apple.compass",
        "com.apple.shortcuts",
        "action:flashlight"
      ]
    },
    "sub:media": {
      title: "Media",
      glyph: "M",
      items: [
        "com.apple.mobileslideshow",
        "com.apple.Music",
        "com.google.ios.youtube",
        "com.apple.camera",
        "com.apple.VoiceMemos",
        "com.apple.AppStore"
      ]
    },
    "sub:social": {
      title: "Social",
      glyph: "S",
      items: [
        "com.apple.MobileSMS",
        "com.apple.mobilephone",
        "jp.naver.line",
        "com.atebits.Tweetie2",
        "com.burbn.instagram",
        "com.hammerandchisel.discord"
      ]
    },
    "sub:system": {
      title: "System",
      glyph: "Y",
      items: [
        "com.apple.Preferences",
        "action:screenshot",
        "action:flashlight",
        "action:lock",
        "com.apple.AppStore",
        "com.apple.shortcuts"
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
    "com.apple.shortcuts": { name: "Shortcuts", glyph: "SC", rgb: [0.22, 0.64, 0.88] },
    "com.apple.AppStore": { name: "App Store", glyph: "A", rgb: [0.10, 0.52, 0.98] },
    "com.apple.mobileslideshow": { name: "Photos", glyph: "P", rgb: [0.94, 0.44, 0.62] },
    "com.apple.Music": { name: "Music", glyph: "M", rgb: [0.98, 0.26, 0.38] },
    "com.google.ios.youtube": { name: "YouTube", glyph: "YT", rgb: [0.96, 0.18, 0.20] },
    "com.apple.podcasts": { name: "Podcasts", glyph: "P", rgb: [0.64, 0.34, 0.96] },
    "com.apple.tv": { name: "TV", glyph: "TV", rgb: [0.26, 0.28, 0.34] },
    "com.apple.VoiceMemos": { name: "Voice", glyph: "V", rgb: [0.94, 0.28, 0.30] },
    "jp.naver.line": { name: "LINE", glyph: "L", rgb: [0.02, 0.78, 0.34] },
    "com.atebits.Tweetie2": { name: "X", glyph: "X", rgb: [0.14, 0.16, 0.20] },
    "com.burbn.instagram": { name: "Instagram", glyph: "IG", rgb: [0.88, 0.24, 0.56] },
    "com.hammerandchisel.discord": { name: "Discord", glyph: "D", rgb: [0.35, 0.40, 0.95] },
    "action:flashlight": { name: "Flashlight", glyph: "FL", rgb: [0.98, 0.80, 0.26] },
    "action:screenshot": { name: "Screenshot", glyph: "SS", rgb: [0.46, 0.66, 0.98] },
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

  // Runtime caches.
  const sessionOverrides = {};
  const appInfoCache = {};
  const iconCache = {};

  let isActive = true;
  let cachedCfg = null;
  let cachedColors = null;

  // Trigger window references.
  let stripWin = null;
  let stripBtn = null;
  let stripBtnTint = null;
  let stripBtnGlyph = null;
  let stripPill = null;
  let stripTouch = null;

  // Pie window references (lazy).
  let pieWin = null;
  let pieStage = null;
  let pieTouch = null;
  let pieContainer = null;
  let pieBackdrop = null;
  let pieRingBorder = null;
  let pieDividerLayer = null;
  let pieHub = null;
  let pieHubTitle = null;
  let pieHubSub = null;
  let pieNodes = [];
  let dividersSupported = true;

  // Differential cache keys (avoid redundant RPCs).
  let lastLayoutKey = "";
  let lastRenderedKey = "";
  let lastDividerCount = -1;
  let lastHubTitle = "";
  let lastHubSub = "";
  let lastHubIsAccent = false;
  let lastPieInteractive = null;
  let pieStageLaidOut = false;
  let lastHapticTime = 0;
  let movedHookInstalled = false;
  let lastNodeCount = -1;

  // Quick App Picker UI references (lazy).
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
  // mode: "idle" | "drag" | "interactive" | "picker"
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
  let lastTouchX = 0;
  let lastTouchY = 0;
  let touchDownTime = 0;
  let lastMoveTime = 0;
  let dragMovedPastLimit = false;
  let pressToken = 0;
  let hoverToken = 0;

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

  function makeColor(r, g, b, a) {
    return cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a);
  }

  function safeCGColor(uiColor) {
    try {
      return uiColor ? uiColor.CGColor() : null;
    } catch (_) {
      return null;
    }
  }

  // Loads all prefs and pre-builds every UIColor / CGColor once.
  function reloadConfigAndPalette() {
    const enabled = isActive && !!getPref("enabled", true);
    const styleRaw = String(getPref("triggerStyle", "FloatingButton"));
    const triggerStyle = styleRaw === "WideEdge" ? "WideEdge" : "FloatingButton";

    let count = parseInt(String(getPref("sliceCount", "8")), 10);
    if (count !== 4 && count !== 6 && count !== 8) count = 8;

    const edgeRaw = String(getPref("edgeSide", "Right"));
    const edgeSide = edgeRaw.toLowerCase() === "left" ? "Left" : "Right";

    let yPct = Number(getPref("handleYPercent", 52));
    if (!isFinite(yPct)) yPct = 52;
    yPct = Math.max(20, Math.min(80, yPct));

    const accentName = String(getPref("accentColor", "Cyan"));
    const ac = ACCENTS[accentName] || ACCENTS.Cyan;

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

    cachedCfg = {
      enabled: enabled,
      triggerStyle: triggerStyle,
      count: count,
      edgeSide: edgeSide,
      yPct: yPct,
      accentName: accentName,
      accentRGB: ac,
      slices: slices,
      dragPreview: parseBoolPref(getPref("dragPreview", false), false)
    };

    try {
      const UIColor = cls("UIColor");
      const clear = UIColor.clearColor();
      const white98 = UIColor.colorWithWhite_alpha_(1.0, 0.98);
      const white95 = UIColor.colorWithWhite_alpha_(1.0, 0.95);
      const white92 = UIColor.colorWithWhite_alpha_(1.0, 0.92);
      const white90 = UIColor.colorWithWhite_alpha_(1.0, 0.90);
      const white75 = UIColor.colorWithWhite_alpha_(1.0, 0.75);
      const white68 = UIColor.colorWithWhite_alpha_(1.0, 0.68);
      const white65 = UIColor.colorWithWhite_alpha_(1.0, 0.65);
      const white24 = UIColor.colorWithWhite_alpha_(1.0, 0.24);
      const white22 = UIColor.colorWithWhite_alpha_(1.0, 0.22);
      const white14 = UIColor.colorWithWhite_alpha_(1.0, 0.14);
      const white12 = UIColor.colorWithWhite_alpha_(1.0, 0.12);
      const white08 = UIColor.colorWithWhite_alpha_(1.0, 0.08);

      const accentFull = makeColor(ac.r, ac.g, ac.b, 1.0);
      const accentPill = makeColor(ac.r, ac.g, ac.b, 0.62);
      const accentSoft = makeColor(ac.r, ac.g, ac.b, 0.34);
      const accentGlow = makeColor(ac.r, ac.g, ac.b, 0.92);
      const accentBadge = makeColor(ac.r, ac.g, ac.b, 0.95);
      const accentAssign = makeColor(ac.r, ac.g, ac.b, 0.55);

      cachedColors = {
        clear: clear,
        stageDim: makeColor(0.0, 0.0, 0.0, 0.20),
        dark92: makeColor(0.06, 0.08, 0.13, 0.92),
        dark84: makeColor(0.06, 0.08, 0.13, 0.84),
        dark65: makeColor(0.06, 0.08, 0.13, 0.65),
        dark55: makeColor(0.06, 0.08, 0.13, 0.55),
        dark28: makeColor(0.06, 0.08, 0.13, 0.28),
        tileBg: makeColor(0.14, 0.18, 0.28, 0.90),
        floatTint: makeColor(0.07, 0.10, 0.16, 0.56),
        white98: white98,
        white95: white95,
        white92: white92,
        white90: white90,
        white75: white75,
        white68: white68,
        white65: white65,
        white24: white24,
        white22: white22,
        white14: white14,
        white12: white12,
        white08: white08,
        accentFull: accentFull,
        accentPill: accentPill,
        accentSoft: accentSoft,
        accentGlow: accentGlow,
        accentBadge: accentBadge,
        accentAssign: accentAssign,
        cgClear: safeCGColor(clear),
        cgWhite65: safeCGColor(white65),
        cgWhite24: safeCGColor(white24),
        cgWhite22: safeCGColor(white22),
        cgDivider: safeCGColor(white14),
        cgAccentBorder: safeCGColor(accentGlow),
        cgAccentSubBorder: safeCGColor(accentFull),
        cgAccentHubBorder: safeCGColor(makeColor(ac.r, ac.g, ac.b, 0.85))
      };
    } catch (e) {
      safeLog("palette cache error:", e);
    }

    // Invalidate rendered pie cache so next open reflects new config/palette.
    lastRenderedKey = "";
    return cachedCfg;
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
        rgb: [0.16, 0.24, 0.38],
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
  // 3. Overlay Host & Dual Trigger (FloatingButton / WideEdge)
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

  function makeTouchReceiver(tag, frame) {
    // UIProgressView isolates our touch hooks without touching SpringBoard controls.
    const pv = cls("UIProgressView").alloc().initWithFrame_(frame);
    pv.setTag_(tag);
    pv.setBackgroundColor_(cachedColors.clear);
    pv.setProgressTintColor_(cachedColors.clear);
    pv.setTrackTintColor_(cachedColors.clear);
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
    fallback.setBackgroundColor_(cachedColors.dark84);
    fallback.setUserInteractionEnabled_(false);
    fallback.layer().setCornerRadius_(radius);
    fallback.setClipsToBounds_(true);
    return fallback;
  }

  // Always obtain contentView before adding subviews to UIVisualEffectView.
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
    const size = getScreenSize(scene);
    currentScreenW = size[0];
    currentScreenH = size[1];
    currentOrient = getOrientation();
    currentScene = scene;

    const w = scene
      ? cls("UIWindow").alloc().initWithWindowScene_(scene)
      : cls("UIWindow").alloc().initWithFrame_([0, 0, FLOAT_WIN_W, FLOAT_WIN_H]);
    w.setTag_(TAG_STRIP_WIN);
    w.setWindowLevel_(WIN_LEVEL_STRIP);
    w.setBackgroundColor_(cachedColors.clear);
    w.setClipsToBounds_(false);
    whenGone(w, "setHidden:", 1);

    // FloatingButton: lightweight translucent circle (zero 24/7 WindowServer backdrop blur overhead).
    const btn = cls("UIView").alloc().initWithFrame_([0, 0, FLOAT_BTN_SIZE, FLOAT_BTN_SIZE]);
    btn.setBackgroundColor_(cachedColors.dark92);
    btn.setUserInteractionEnabled_(false);
    btn.layer().setCornerRadius_(FLOAT_BTN_SIZE / 2);
    btn.layer().setBorderWidth_(1.5);
    btn.setClipsToBounds_(true);
    const btnBody = btn;

    const btnTint = cls("UIView").alloc().initWithFrame_([0, 0, FLOAT_BTN_SIZE, FLOAT_BTN_SIZE]);
    btnTint.setBackgroundColor_(cachedColors.floatTint);
    btnTint.setUserInteractionEnabled_(false);
    btnBody.addSubview_(btnTint);

    const btnGlyph = makeLabel([0, 0, FLOAT_BTN_SIZE, FLOAT_BTN_SIZE], "◈", 20, true, cachedColors.accentFull, 1);
    btnBody.addSubview_(btnGlyph);
    w.addSubview_(btn);

    // WideEdge: 10x84pt translucent pill inside 44x150pt touch area.
    const pill = cls("UIView").alloc().initWithFrame_([0, 0, WIDE_PILL_W, WIDE_PILL_H]);
    pill.setUserInteractionEnabled_(false);
    pill.layer().setCornerRadius_(WIDE_PILL_W / 2);
    pill.layer().setBorderWidth_(1.0);
    pill.setClipsToBounds_(true);
    w.addSubview_(pill);

    // Shared touch receiver covering full trigger window.
    const touch = makeTouchReceiver(TAG_STRIP_TOUCH, [0, 0, FLOAT_WIN_W, FLOAT_WIN_H]);
    w.addSubview_(touch);

    stripWin = w;
    stripBtn = btn;
    stripBtnTint = btnTint;
    stripBtnGlyph = btnGlyph;
    stripPill = pill;
    stripTouch = touch;

    layoutStripWindow(cachedCfg);
  }

  function layoutStripWindow(cfg) {
    if (!stripWin || !stripBtn || !stripPill || !stripTouch) return;
    const size = getScreenSize(currentScene);
    currentScreenW = size[0];
    currentScreenH = size[1];
    currentOrient = getOrientation();

    const isFloat = cfg.triggerStyle === "FloatingButton";
    const isLeft = cfg.edgeSide === "Left";
    const winW = isFloat ? FLOAT_WIN_W : WIDE_WIN_W;
    const winH = isFloat ? FLOAT_WIN_H : WIDE_WIN_H;

    const x = isFloat
      ? (isLeft ? FLOAT_EDGE_INSET : Math.max(0, currentScreenW - winW - FLOAT_EDGE_INSET))
      : (isLeft ? 0 : Math.max(0, currentScreenW - winW));
    const centerY = currentScreenH * (cfg.yPct / 100.0);
    const y = Math.max(48, Math.min(currentScreenH - winH - 48, centerY - winH / 2));

    const winFrame = fixedRect([x, y, winW, winH], currentScreenW, currentScreenH, currentOrient);
    stripWin.setFrame_(winFrame);

    const side = currentOrient >= 3;
    const center = side ? [winH / 2, winW / 2] : [winW / 2, winH / 2];
    const rot = makeRotationTransform(orientAngle(currentOrient));

    stripTouch.setTransform_(IDENTITY_TRANSFORM);
    stripTouch.setBounds_([0, 0, winW, winH]);
    stripTouch.setCenter_(center);
    stripTouch.setTransform_(rot);

    if (isFloat) {
      stripPill.setHidden_(true);
      stripBtn.setHidden_(false);
      stripBtn.setTransform_(IDENTITY_TRANSFORM);
      stripBtn.setBounds_([0, 0, FLOAT_BTN_SIZE, FLOAT_BTN_SIZE]);
      stripBtn.setCenter_(center);
      stripBtn.setTransform_(rot);
      if (cachedColors.cgAccentBorder) {
        try {
          stripBtn.layer().setBorderColor_(cachedColors.cgAccentBorder);
        } catch (_) {}
      }
      if (stripBtnTint) stripBtnTint.setBackgroundColor_(cachedColors.floatTint);
      if (stripBtnGlyph) stripBtnGlyph.setTextColor_(cachedColors.accentFull);
    } else {
      stripBtn.setHidden_(true);
      stripPill.setHidden_(false);
      stripPill.setTransform_(IDENTITY_TRANSFORM);
      stripPill.setBounds_([0, 0, WIDE_PILL_W, WIDE_PILL_H]);
      const pillOffset = isLeft ? -11 : 11;
      stripPill.setCenter_([
        center[0] + (side ? 0 : pillOffset),
        center[1] + (side ? (currentOrient === 3 ? pillOffset : -pillOffset) : 0)
      ]);
      stripPill.setTransform_(rot);
      stripPill.setBackgroundColor_(cachedColors.accentPill);
      if (cachedColors.cgWhite65) {
        try {
          stripPill.layer().setBorderColor_(cachedColors.cgWhite65);
        } catch (_) {}
      }
    }

    stripWin.setHidden_(!cfg.enabled);
  }

  // =========================================================================
  // 4. Radial Pie Renderer (Lazy + Differential Cache + Zero-Path Highlight)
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
    w.setBackgroundColor_(cachedColors.clear);
    w.setHidden_(true);
    whenGone(w, "setHidden:", 1);

    const stage = cls("UIView").alloc().initWithFrame_([0, 0, currentScreenW, currentScreenH]);
    stage.setBackgroundColor_(cachedColors.stageDim);
    stage.setUserInteractionEnabled_(true);
    w.addSubview_(stage);

    const touch = makeTouchReceiver(TAG_PIE_TOUCH, [0, 0, currentScreenW, currentScreenH]);
    touch.setUserInteractionEnabled_(false);
    stage.addSubview_(touch);

    const dim = pieOuterR * 2;
    const container = cls("UIView").alloc().initWithFrame_([0, 0, dim, dim]);
    container.setBackgroundColor_(cachedColors.clear);
    container.setUserInteractionEnabled_(false);
    container.setClipsToBounds_(false);
    stage.addSubview_(container);

    const backdrop = cls("UIView").alloc().initWithFrame_([0, 0, dim, dim]);
    backdrop.setBackgroundColor_(cachedColors.dark92);
    backdrop.setUserInteractionEnabled_(false);
    backdrop.layer().setCornerRadius_(pieOuterR);
    backdrop.setClipsToBounds_(true);
    container.addSubview_(backdrop);

    const ringBorder = cls("UIView").alloc().initWithFrame_([0, 0, dim, dim]);
    ringBorder.setBackgroundColor_(cachedColors.dark28);
    ringBorder.setUserInteractionEnabled_(false);
    ringBorder.layer().setCornerRadius_(pieOuterR);
    ringBorder.layer().setBorderWidth_(1.5);
    if (cachedColors.cgWhite24) {
      try {
        ringBorder.layer().setBorderColor_(cachedColors.cgWhite24);
      } catch (_) {}
    }
    container.addSubview_(ringBorder);

    // Static divider layer (updated ONLY when slice count changes, never on move).
    let dividerLayer = null;
    try {
      const CAShapeLayer = cls("CAShapeLayer");
      if (CAShapeLayer) {
        dividerLayer = CAShapeLayer.layer();
        dividerLayer.setFrame_([0, 0, dim, dim]);
        dividerLayer.setLineWidth_(1.0);
        if (cachedColors.cgDivider) {
          try {
            dividerLayer.setStrokeColor_(cachedColors.cgDivider);
          } catch (_) {}
        }
        if (cachedColors.cgClear) {
          try {
            dividerLayer.setFillColor_(cachedColors.cgClear);
          } catch (_) {}
        }
        container.layer().addSublayer_(dividerLayer);
      }
    } catch (_) {
      dividersSupported = false;
      dividerLayer = null;
    }

    // 8 reusable slice nodes with pre-built highlightBg view (no UIBezierPath on drag).
    const holderSize = 68;
    const tileSize = 48;
    const tileOffset = (holderSize - tileSize) / 2;
    const nodes = [];

    for (let i = 0; i < MAX_SLICES; i++) {
      const holder = cls("UIView").alloc().initWithFrame_([0, 0, holderSize, holderSize]);
      holder.setBackgroundColor_(cachedColors.clear);
      holder.setUserInteractionEnabled_(false);
      container.addSubview_(holder);

      const highlightBg = cls("UIView").alloc().initWithFrame_([0, 0, holderSize, holderSize]);
      highlightBg.setBackgroundColor_(cachedColors.accentSoft);
      highlightBg.layer().setCornerRadius_(holderSize / 2);
      highlightBg.layer().setBorderWidth_(2.0);
      if (cachedColors.cgAccentBorder) {
        try {
          highlightBg.layer().setBorderColor_(cachedColors.cgAccentBorder);
        } catch (_) {}
      }
      highlightBg.setAlpha_(0.0);
      highlightBg.setUserInteractionEnabled_(false);
      holder.addSubview_(highlightBg);

      const tile = cls("UIView").alloc().initWithFrame_([tileOffset, tileOffset, tileSize, tileSize]);
      tile.setBackgroundColor_(cachedColors.tileBg);
      tile.layer().setCornerRadius_(13);
      tile.layer().setBorderWidth_(1.5);
      tile.setClipsToBounds_(true);
      if (cachedColors.cgWhite22) {
        try {
          tile.layer().setBorderColor_(cachedColors.cgWhite22);
        } catch (_) {}
      }
      holder.addSubview_(tile);

      const iconView = cls("UIImageView").alloc().initWithFrame_([2, 2, tileSize - 4, tileSize - 4]);
      iconView.setContentMode_(2);
      iconView.layer().setCornerRadius_(10);
      iconView.setClipsToBounds_(true);
      iconView.setHidden_(true);
      tile.addSubview_(iconView);

      const glyphLabel = makeLabel([0, 0, tileSize, tileSize], "?", 18, true, cachedColors.white98, 1);
      tile.addSubview_(glyphLabel);

      const subBadge = makeLabel([holderSize - 22, holderSize - 22, 20, 20], "◈", 12, true, cachedColors.white98, 1);
      subBadge.setBackgroundColor_(cachedColors.accentBadge);
      subBadge.layer().setCornerRadius_(10);
      subBadge.setClipsToBounds_(true);
      subBadge.setHidden_(true);
      holder.addSubview_(subBadge);

      nodes.push({ holder, highlightBg, tile, iconView, glyphLabel, subBadge });
    }

    // Center hub.
    const hubDim = pieHubR * 2;
    const hub = cls("UIView").alloc().initWithFrame_([
      pieOuterR - pieHubR,
      pieOuterR - pieHubR,
      hubDim,
      hubDim
    ]);
    hub.setBackgroundColor_(cachedColors.dark92);
    hub.layer().setCornerRadius_(pieHubR);
    hub.layer().setBorderWidth_(2.0);
    hub.setUserInteractionEnabled_(false);
    hub.setClipsToBounds_(true);
    container.addSubview_(hub);

    const hubTitle = makeLabel([6, pieHubR - 17, hubDim - 12, 20], "JinPie", 13, true, cachedColors.white98, 1);
    hub.addSubview_(hubTitle);

    const hubSub = makeLabel([6, pieHubR + 2, hubDim - 12, 15], "Slide", 10, false, cachedColors.white68, 1);
    hub.addSubview_(hubSub);

    pieWin = w;
    pieStage = stage;
    pieTouch = touch;
    pieContainer = container;
    pieBackdrop = backdrop;
    pieRingBorder = ringBorder;
    pieDividerLayer = dividerLayer;
    pieHub = hub;
    pieHubTitle = hubTitle;
    pieHubSub = hubSub;
    pieNodes = nodes;

    lastLayoutKey = "";
    lastRenderedKey = "";
    lastDividerCount = -1;
    lastHubTitle = "JinPie";
    lastHubSub = "Slide";
    lastHubIsAccent = false;
    lastPieInteractive = false;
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

  function layoutPieStage(force) {
    if (!pieWin || !pieStage || !pieTouch) return;
    if (pieStageLaidOut && !force) return;
    pieStageLaidOut = true;
    const size = getScreenSize(currentScene);
    const sw = size[0];
    const sh = size[1];
    const orient = getOrientation();
    const layoutKey = sw + "x" + sh + "@" + orient;
    if (layoutKey === lastLayoutKey) return;

    currentScreenW = sw;
    currentScreenH = sh;
    currentOrient = orient;
    lastLayoutKey = layoutKey;
    computePieGeometry(sw, sh);

    const winFrame = fixedRect([0, 0, sw, sh], sw, sh, orient);
    pieWin.setFrame_(winFrame);

    const side = orient >= 3;
    const center = side ? [sh / 2, sw / 2] : [sw / 2, sh / 2];
    const rot = makeRotationTransform(orientAngle(orient));

    pieStage.setTransform_(IDENTITY_TRANSFORM);
    pieStage.setBounds_([0, 0, sw, sh]);
    pieStage.setCenter_(center);
    pieStage.setTransform_(rot);

    pieTouch.setFrame_([0, 0, sw, sh]);

    const dim = pieOuterR * 2;
    const hubDim = pieHubR * 2;
    pieContainer.setBounds_([0, 0, dim, dim]);
    pieBackdrop.setFrame_([0, 0, dim, dim]);
    pieBackdrop.layer().setCornerRadius_(pieOuterR);
    pieRingBorder.setFrame_([0, 0, dim, dim]);
    pieRingBorder.layer().setCornerRadius_(pieOuterR);
    if (pieDividerLayer) pieDividerLayer.setFrame_([0, 0, dim, dim]);
    pieHub.setFrame_([pieOuterR - pieHubR, pieOuterR - pieHubR, hubDim, hubDim]);
    pieHub.layer().setCornerRadius_(pieHubR);
    pieHubTitle.setFrame_([6, pieHubR - 17, hubDim - 12, 20]);
    pieHubSub.setFrame_([6, pieHubR + 2, hubDim - 12, 15]);

    if (pickerCard) {
      pickerCard.setCenter_([sw / 2, sh / 2]);
    }

    // Geometry may have changed, so invalidate slice positions.
    lastRenderedKey = "";
  }

  function animateContainerEntry() {
    try {
      const CA = cls("CABasicAnimation");
      if (!CA || !pieContainer) return;
      const anim = CA.animationWithKeyPath_("transform.scale");
      anim.setFromValue_(0.88);
      anim.setToValue_(1.0);
      anim.setDuration_(0.13);
      try {
        anim.setTimingFunction_(cls("CAMediaTimingFunction").functionWithName_("easeOut"));
      } catch (_) {}
      pieContainer.layer().addAnimation_forKey_(anim, "jinpie.pop");
    } catch (_) {}
  }

  function updateDividers(count) {
    if (!dividersSupported || !pieDividerLayer || count === lastDividerCount) return;
    lastDividerCount = count;
    try {
      const BP = cls("UIBezierPath");
      if (!BP) return;
      const path = BP.bezierPath();
      const step = (2 * Math.PI) / count;
      const cx = pieOuterR;
      const cy = pieOuterR;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 - step / 2 + i * step;
        path.moveToPoint_([cx + Math.cos(a) * (pieHubR + 2), cy + Math.sin(a) * (pieHubR + 2)]);
        path.addLineToPoint_([cx + Math.cos(a) * (pieOuterR - 2), cy + Math.sin(a) * (pieOuterR - 2)]);
      }
      pieDividerLayer.setPath_(path.CGPath());
    } catch (_) {
      dividersSupported = false;
    }
  }

  function populatePieSlices(items) {
    const count = items.length;
    const countChanged = (count !== lastNodeCount);
    const step = (2 * Math.PI) / count;

    for (let i = 0; i < MAX_SLICES; i++) {
      const node = pieNodes[i];
      if (i >= count) {
        if (countChanged) node.holder.setHidden_(true);
        continue;
      }
      const info = resolveAppInfo(items[i]);
      if (countChanged) {
        const angle = -Math.PI / 2 + i * step;
        const nx = pieOuterR + Math.cos(angle) * pieIconR;
        const ny = pieOuterR + Math.sin(angle) * pieIconR;
        node.holder.setHidden_(false);
        node.holder.setCenter_([nx, ny]);
      }

      if (info.icon) {
        node.iconView.setImage_(info.icon);
        node.iconView.setHidden_(false);
        node.glyphLabel.setHidden_(true);
      } else {
        node.iconView.setHidden_(true);
        node.glyphLabel.setHidden_(false);
        node.glyphLabel.setText_(info.glyph);
        node.tile.setBackgroundColor_(makeColor(info.rgb[0], info.rgb[1], info.rgb[2], 0.92));
      }

      if (info.isSub) {
        node.subBadge.setBackgroundColor_(cachedColors.accentBadge);
        node.subBadge.setHidden_(false);
      } else {
        node.subBadge.setHidden_(true);
      }
    }

    if (countChanged) {
      lastNodeCount = count;
      updateDividers(count);
      if (cachedColors.cgAccentHubBorder) {
        try {
          pieHub.layer().setBorderColor_(cachedColors.cgAccentHubBorder);
        } catch (_) {}
      }
    }
  }

  // Updates hub labels with differential guards (0 RPCs when unchanged).
  function setHubText(title, sub, useAccent) {
    if (!pieHubTitle || !pieHubSub) return;
    if (title !== lastHubTitle) {
      lastHubTitle = title;
      pieHubTitle.setText_(title);
    }
    if (sub !== lastHubSub) {
      lastHubSub = sub;
      pieHubSub.setText_(sub);
    }
    if (useAccent !== lastHubIsAccent) {
      lastHubIsAccent = useAccent;
      pieHubTitle.setTextColor_(useAccent ? cachedColors.accentFull : cachedColors.white98);
    }
  }

  function updateHubForSlice(idx) {
    if (idx >= 0 && idx < currentItems.length) {
      const info = resolveAppInfo(currentItems[idx]);
      setHubText(info.name, info.isSub ? "Hold / Open" : info.isAction ? "Action" : "Launch", true);
    } else if (currentSubKey) {
      const sub = SUB_PIES[currentSubKey];
      setHubText(sub ? sub.title : "Sub-Pie", "← Back", false);
    } else {
      setHubText("JinPie", mode === "interactive" ? "Tap / Close" : "Slide", false);
    }
  }

  function cancelHoverTimer() {
    hoverToken += 1;
  }

  function scheduleSubHoverIfNeeded(idx) {
    cancelHoverTimer();
    if (mode !== "drag" || idx < 0 || idx >= currentItems.length) return;
    const entry = currentItems[idx];
    if (!entry || entry.indexOf("sub:") !== 0 || !SUB_PIES[entry]) return;

    const myHover = hoverToken;
    after(HOVER_SUB_SEC, function () {
      try {
        if (hoverToken !== myHover || mode !== "drag" || activeSliceIdx !== idx) return;
        triggerImpactHaptic();
        openPie(entry, lastTouchX, lastTouchY, false);
      } catch (e) {
        safeLog("hover expand error:", e);
      }
    });
  }

  // Ultra-lightweight highlight switch: 2 RPCs per deselected/selected node, zero UIBezierPath.
  function setActiveSlice(nextIdx) {
    if (nextIdx === activeSliceIdx) return;
    const prevIdx = activeSliceIdx;
    activeSliceIdx = nextIdx;

    if (prevIdx >= 0 && prevIdx < pieNodes.length) {
      pieNodes[prevIdx].highlightBg.setAlpha_(0.0);
    }

    if (nextIdx >= 0 && nextIdx < pieNodes.length) {
      pieNodes[nextIdx].highlightBg.setAlpha_(1.0);
      const now = Date.now();
      if (now - lastHapticTime >= 90) {
        lastHapticTime = now;
        triggerSelectionHaptic();
      }
      if (pieHubTitle) {
        const info = resolveAppInfo(currentItems[nextIdx]);
        pieHubTitle.setText_(info.isSub ? (info.name + " >") : info.name);
      }
    } else if (pieHubTitle) {
      const sub = currentSubKey ? SUB_PIES[currentSubKey] : null;
      pieHubTitle.setText_(sub ? ("< " + sub.title) : "JinPie");
    }

    scheduleSubHoverIfNeeded(nextIdx);
  }

  function resetActiveHighlightFast() {
    if (activeSliceIdx >= 0 && activeSliceIdx < pieNodes.length) {
      pieNodes[activeSliceIdx].highlightBg.setAlpha_(0.0);
    }
    activeSliceIdx = -1;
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
    layoutPieStage();

    const nextSub = subKey || null;
    const nextItems = nextSub && SUB_PIES[nextSub]
      ? SUB_PIES[nextSub].items.slice(0, MAX_SLICES)
      : cachedCfg.slices.slice(0, MAX_SLICES);

    currentSubKey = nextSub;
    currentItems = nextItems;

    const margin = pieOuterR + 14;
    if (anchorX === null || anchorY === null) {
      const isLeft = cachedCfg.edgeSide === "Left";
      const startX = isLeft ? 16 : currentScreenW - 16;
      anchorX = isLeft ? startX + 120 : startX - 120;
      anchorY = currentScreenH * (cachedCfg.yPct / 100.0);
    }

    pieCenterX = Math.max(margin, Math.min(currentScreenW - margin, anchorX));
    pieCenterY = Math.max(margin + 24, Math.min(currentScreenH - margin - 24, anchorY));

    const nextMode = interactive ? "interactive" : "drag";
    const renderKey = (nextSub || "root") + "|" + nextItems.join(",") + "|" + cachedCfg.accentName + "|" + pieOuterR;

    // Fast path: reuse existing rendered nodes when content/accent/geometry match.
    if (renderKey !== lastRenderedKey) {
      lastRenderedKey = renderKey;
      populatePieSlices(nextItems);
      activeSliceIdx = -1;
    } else {
      resetActiveHighlightFast();
    }

    pieContainer.setCenter_([pieCenterX, pieCenterY]);
    pieContainer.setHidden_(false);
    if (pickerCard) pickerCard.setHidden_(true);

    mode = nextMode;
    if (lastPieInteractive !== !!interactive) {
      lastPieInteractive = !!interactive;
      pieWin.setWindowLevel_(interactive ? WIN_LEVEL_PIE_INTERACTIVE : WIN_LEVEL_PIE_DRAG);
      pieTouch.setUserInteractionEnabled_(!!interactive);
    }

    updateHubForSlice(-1);
    pieWin.setHidden_(false);
  }

  function closePie() {
    cancelHoverTimer();
    resetActiveHighlightFast();
    mode = "idle";
    currentSubKey = null;
    if (pieTouch && lastPieInteractive !== false) {
      lastPieInteractive = false;
      pieTouch.setUserInteractionEnabled_(false);
    }
    if (pickerCard) pickerCard.setHidden_(true);
    if (pieContainer) pieContainer.setHidden_(false);
    if (pieWin) {
      pieWin.setWindowLevel_(WIN_LEVEL_PIE_DRAG);
      pieWin.setHidden_(true);
    }
  }

  // =========================================================================
  // 5. Quick App Picker Overlay (Lazy, UIVisualEffectView.contentView Safe)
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
    if (cachedColors.cgWhite22) {
      try {
        card.layer().setBorderColor_(cachedColors.cgWhite22);
      } catch (_) {}
    }
    stage.addSubview_(card);

    const tint = cls("UIView").alloc().initWithFrame_([0, 0, cw, ch]);
    tint.setBackgroundColor_(cachedColors.dark55);
    tint.setUserInteractionEnabled_(false);
    cardBody.addSubview_(tint);

    pickerTitleLabel = makeLabel([18, 14, 180, 26], "Quick App Picker", 17, true, cachedColors.white98, 0);
    cardBody.addSubview_(pickerTitleLabel);

    pickerCloseRect = [cw - 48, 12, 34, 30];
    const closeBtn = makeLabel(pickerCloseRect, "✕", 16, true, cachedColors.white90, 1);
    closeBtn.setBackgroundColor_(cachedColors.white14);
    closeBtn.layer().setCornerRadius_(15);
    closeBtn.setClipsToBounds_(true);
    cardBody.addSubview_(closeBtn);

    pickerModeRect = [16, 48, 134, 30];
    pickerModeLabel = makeLabel(pickerModeRect, "Mode: Launch", 12, true, cachedColors.white98, 1);
    pickerModeLabel.setBackgroundColor_(cachedColors.white14);
    pickerModeLabel.layer().setCornerRadius_(10);
    pickerModeLabel.setClipsToBounds_(true);
    cardBody.addSubview_(pickerModeLabel);

    pickerSlotRect = [158, 48, 126, 30];
    pickerSlotLabel = makeLabel(pickerSlotRect, "Slice: #1", 12, true, cachedColors.white95, 1);
    pickerSlotLabel.setBackgroundColor_(cachedColors.white12);
    pickerSlotLabel.layer().setCornerRadius_(10);
    pickerSlotLabel.setClipsToBounds_(true);
    cardBody.addSubview_(pickerSlotLabel);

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
      tile.setBackgroundColor_(cachedColors.white08);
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

      const glyphL = makeLabel([(tileW - 34) / 2, 6, 34, 34], "?", 14, true, cachedColors.white98, 1);
      glyphL.layer().setCornerRadius_(8);
      glyphL.setClipsToBounds_(true);
      tile.addSubview_(glyphL);

      const nameL = makeLabel([4, 44, tileW - 8, 18], "", 10, false, cachedColors.white92, 1);
      tile.addSubview_(nameL);

      pickerTiles.push({ tile, iconV, glyphL, nameL, bundleId: "" });
    }

    pickerPrevRect = [16, ch - 42, 72, 30];
    const prevBtn = makeLabel(pickerPrevRect, "‹ Prev", 12, true, cachedColors.white95, 1);
    prevBtn.setBackgroundColor_(cachedColors.white12);
    prevBtn.layer().setCornerRadius_(10);
    prevBtn.setClipsToBounds_(true);
    cardBody.addSubview_(prevBtn);

    pickerPageLabel = makeLabel([96, ch - 42, 108, 30], "1 / 1", 12, false, cachedColors.white75, 1);
    cardBody.addSubview_(pickerPageLabel);

    pickerNextRect = [cw - 88, ch - 42, 72, 30];
    const nextBtn = makeLabel(pickerNextRect, "Next ›", 12, true, cachedColors.white95, 1);
    nextBtn.setBackgroundColor_(cachedColors.white12);
    nextBtn.layer().setCornerRadius_(10);
    nextBtn.setClipsToBounds_(true);
    cardBody.addSubview_(nextBtn);

    pickerCard = card;
  }

  function renderPickerPage() {
    const apps = loadAllInstalledApps();
    const perPage = pickerTiles.length;
    const totalPages = Math.max(1, Math.ceil(apps.length / perPage));
    pickerPage = Math.max(0, Math.min(totalPages - 1, pickerPage));
    pickerTargetSlot = pickerTargetSlot % cachedCfg.count;

    pickerPageLabel.setText_((pickerPage + 1) + " / " + totalPages);
    pickerModeLabel.setText_(pickerAssignMode ? "Mode: Assign" : "Mode: Launch");
    pickerModeLabel.setBackgroundColor_(
      pickerAssignMode ? cachedColors.accentAssign : cachedColors.white14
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
    cancelHoverTimer();
    layoutPieStage();
    mode = "picker";
    currentSubKey = null;
    resetActiveHighlightFast();
    pieContainer.setHidden_(true);
    pickerCard.setHidden_(false);
    lastPieInteractive = true;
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
      pickerTargetSlot = (pickerTargetSlot + 1) % cachedCfg.count;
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
          reloadConfigAndPalette();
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
  // 6. Hybrid Gesture State Machine & Bootstrap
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
    if (!cachedCfg || !cachedCfg.enabled) return;

    if (tag === TAG_STRIP_TOUCH) {
      ensurePieWindow();
      const pt = getTouchInStage(event);
      const isLeft = cachedCfg.edgeSide === "Left";
      const sx = pt ? pt[0] : (isLeft ? 28 : currentScreenW - 28);
      const sy = pt ? pt[1] : currentScreenH * (cachedCfg.yPct / 100.0);

      touchStartX = sx;
      touchStartY = sy;
      lastTouchX = sx;
      lastTouchY = sy;
      touchDownTime = Date.now();
      lastMoveTime = 0;
      dragMovedPastLimit = false;
      pressToken += 1;
      cancelHoverTimer();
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
      if (mode === "interactive") {
        lastTouchX = pt[0];
        lastTouchY = pt[1];
        const idx = sliceIndexForPoint(pt[0], pt[1]);
        setActiveSlice(idx);
      }
    }
  }

  function handleTouchMoved(tag, event) {
    if (mode !== "drag" && mode !== "interactive") return;


    const pt = getTouchInStage(event);
    if (!pt) return;
    lastTouchX = pt[0];
    lastTouchY = pt[1];

    if (tag === TAG_STRIP_TOUCH && !dragMovedPastLimit) {
      const moved = Math.hypot(pt[0] - touchStartX, pt[1] - touchStartY);
      if (moved >= DRAG_MOVE_LIMIT) {
        dragMovedPastLimit = true;
      }
    }

    const idx = sliceIndexForPoint(pt[0], pt[1]);
    setActiveSlice(idx);
  }

  function handleTouchEnded(tag, event) {
    pressToken += 1;
    cancelHoverTimer();
    const pt = getTouchInStage(event);

    if (mode === "picker") {
      if (tag === TAG_PIE_TOUCH && pt) {
        handlePickerTap(pt[0], pt[1]);
      }
      return;
    }

    if (mode === "drag" && tag === TAG_STRIP_TOUCH) {
      const elapsed = Date.now() - touchDownTime;
      const moved = pt ? Math.hypot(pt[0] - touchStartX, pt[1] - touchStartY) : 0;

      // Tap-to-Open: quick tap pins root pie open in interactive mode at center X.
      if (!dragMovedPastLimit && moved < DRAG_MOVE_LIMIT && elapsed < TAP_MAX_MS && !currentSubKey) {
        triggerSelectionHaptic();
        openPie(null, currentScreenW / 2, touchStartY, true);
        return;
      }

      let idx = activeSliceIdx;
      if (pt) {
        const computed = sliceIndexForPoint(pt[0], pt[1]);
        if (computed !== -1) idx = computed;
      }

      if (idx >= 0 && idx < currentItems.length) {
        const target = currentItems[idx];
        triggerImpactHaptic();
        if (target && target.indexOf("sub:") === 0 && SUB_PIES[target]) {
          openPie(target, pieCenterX, pieCenterY, true);
        } else {
          closePie();
          launchTarget(target);
        }
        return;
      }

      closePie();
      return;
    }

    if (mode === "interactive" && tag === TAG_PIE_TOUCH) {
      let idx = activeSliceIdx;
      let dist = 0;
      if (pt) {
        dist = Math.hypot(pt[0] - pieCenterX, pt[1] - pieCenterY);
        idx = sliceIndexForPoint(pt[0], pt[1]);
      }

      // Tap outside pie ring closes pie.
      if (pt && dist > pieOuterR + 28) {
        closePie();
        return;
      }

      if (idx >= 0 && idx < currentItems.length) {
        const target = currentItems[idx];
        triggerImpactHaptic();
        if (target && target.indexOf("sub:") === 0 && SUB_PIES[target]) {
          openPie(target, pieCenterX, pieCenterY, true);
        } else {
          closePie();
          launchTarget(target);
        }
        return;
      }

      // Center hub tap: back to parent if in sub-pie, else close.
      if (currentSubKey) {
        triggerSelectionHaptic();
        openPie(null, pieCenterX, pieCenterY, true);
      } else {
        closePie();
      }
    }
  }

  function handleTouchCancelled() {
    pressToken += 1;
    cancelHoverTimer();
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

    if (cachedCfg && cachedCfg.dragPreview && !movedHookInstalled) {
      movedHookInstalled = true;
      hook("UIProgressView", "touchesMoved:withEvent:", function (self, orig, touches, event) {
        if (mode !== "drag" && mode !== "interactive") {
          orig(touches, event);
          return;
        }
        const now = Date.now();
        if (now - lastMoveTime < MOVE_THROTTLE_MS) {
          return;
        }
        lastMoveTime = now;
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
    }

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
      if (!cachedCfg || !cachedColors) reloadConfigAndPalette();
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
          lastLayoutKey = "";
        } catch (_) {}
      }
      layoutStripWindow(cachedCfg);
      if (mode !== "idle" && !cachedCfg.enabled) {
        closePie();
      } else if (mode === "interactive" || mode === "picker") {
        layoutPieStage(true);
      }
    } catch (e) {
      safeLog("refreshOverlay error:", e);
    }
  }

  function bootstrap() {
    try {
      safeLog("JinPie v" + VERSION + " loading on", device.model, "iOS", device.system);
      reloadConfigAndPalette();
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
          reloadConfigAndPalette();
          refreshOverlay("prefs");
        } catch (e) {
          safeLog("onPrefs error:", e);
        }
      });

      onSwitch(function (on) {
        try {
          isActive = !!on;
          reloadConfigAndPalette();
          if (!isActive) closePie();
          refreshOverlay("switch");
        } catch (e) {
          safeLog("onSwitch error:", e);
        }
      });

      // Ultra-lightweight orientation watchdog: 1 RPC every 30s, zero relayout unless rotated.
      stopWatchdog = every(30, function () {
        try {
          if (!stripWin) {
            refreshOverlay("watchdog");
            return;
          }
          const nextOrient = getOrientation();
          if (nextOrient !== currentOrient) {
            refreshOverlay("watchdog");
          }
        } catch (_) {}
      });

      after(1.2, function () {
        try {
          refreshOverlay("delayed");
          if (ensurePieWindow()) {
            layoutPieStage(true);
            const items = cachedCfg.slices.slice(0, MAX_SLICES);
            lastRenderedKey = "root|" + items.join(",") + "|" + cachedCfg.accentName + "|" + pieOuterR;
            populatePieSlices(items);
            safeLog("step: pie pre-warmed");
          }
        } catch (_) {}
      });

      after(2.8, function () {
        try {
          const subKeys = Object.keys(SUB_PIES);
          for (let i = 0; i < subKeys.length; i++) {
            const list = SUB_PIES[subKeys[i]].items;
            for (let j = 0; j < list.length; j++) {
              resolveAppInfo(list[j]);
            }
          }
          safeLog("step: sub-pie icons cached");
        } catch (_) {}
      });

      safeLog("JinPie v" + VERSION + " ready");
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
