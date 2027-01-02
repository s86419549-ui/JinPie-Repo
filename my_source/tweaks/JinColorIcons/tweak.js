// JinColorIcons v1.3.2 - Full-Color Video via Real SBIconView Movement & Dual-Icon Translucent Blending.
// Strict visual rule: ZERO solid-color layers, ZERO color overlays, ZERO tint filters.
// Every single frame is composed exclusively from real app icons (SBIconView) and their snapshot clones,
// matched by representative RGB color + analytical optimal alpha blending of a second different app icon.

(function () {
  "use strict";

  const VERSION = "1.3.2";
  const TAG_STAGE = 4990301;
  const TAG_HUD = 4990302;
  const TAG_PICKER_WIN = 4990303;
  const TAG_CTRL_WIN = 4990310;
  const TAG_BTN_PICK = 4990311;
  const TAG_BTN_ANALYZE = 4990312;
  const TAG_BTN_PLAY = 4990313;
  const TAG_BTN_MIN = 4990314;
  const TAG_BTN_EXPAND = 4990315;
  const TAG_STAGE_WIN = 4990304;
  const WIN_LEVEL_PICKER = 10000065.0;
  const WIN_LEVEL_CTRL = 10000045.0;
  const WIN_LEVEL_STAGE = 10000030.0;
  const retainedColors = {};
  function setLayerCGColor(key, layer, setter, r, g, b, a) {
    try {
      const UIColor = getCls("UIColor");
      if (!UIColor || !layer || !layer[setter]) return;
      const col = UIColor.colorWithRed_green_blue_alpha_(r, g, b, a);
      retainedColors[key] = col;
      const cg = col.CGColor();
      if (cg) layer[setter](cg);
    } catch (_) {}
  }
  const VIDEO_EXT_RE = /\.(mp4|mov|m4v|qt)$/i;

  const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const B64_LUT = new Int16Array(128);
  B64_LUT.fill(-1);
  for (let i = 0; i < B64_CHARS.length; i++) B64_LUT[B64_CHARS.charCodeAt(i)] = i;

  const C = {};
  function getCls(name) {
    if (!Object.prototype.hasOwnProperty.call(C, name) || !C[name]) {
      try { C[name] = cls(name) || null; } catch (_) { C[name] = null; }
    }
    return C[name];
  }

  let cachedApp = null;
  let cachedFM = null;
  let cachedDir = null;
  let avLoaded = false;
  let docPickerLoaded = false;

  function safeLog() {
    try {
      const a = [];
      for (let i = 0; i < arguments.length; i++) a.push(String(arguments[i]));
      log("[JinColorIcons] " + a.join(" "));
    } catch (_) {}
  }

  function loadFrameworks(paths) {
    try {
      const NSBundle = getCls("NSBundle");
      if (!NSBundle) return;
      for (let i = 0; i < paths.length; i++) {
        try {
          const b = NSBundle.bundleWithPath_(paths[i]);
          if (b && (!b.isLoaded || !b.isLoaded())) b.load();
        } catch (_) {}
      }
    } catch (_) {}
  }

  function ensureAVLoaded() {
    if (avLoaded && getCls("AVURLAsset") && getCls("AVAssetImageGenerator")) return true;
    loadFrameworks([
      "/System/Library/Frameworks/CoreMedia.framework",
      "/System/Library/Frameworks/CoreGraphics.framework",
      "/System/Library/Frameworks/AVFoundation.framework",
      "/System/Library/PrivateFrameworks/AVFCore.framework",
      "/System/Library/Frameworks/AVFAudio.framework",
      "/System/Library/PrivateFrameworks/AVFAudio.framework"
    ]);
    delete C.AVURLAsset;
    delete C.AVAssetImageGenerator;
    delete C.AVPlayer;
    delete C.AVAudioSession;
    avLoaded = !!(getCls("AVURLAsset") && getCls("AVAssetImageGenerator"));
    return avLoaded;
  }

  function ensureDocPickerLoaded() {
    if (docPickerLoaded && getCls("UIDocumentPickerViewController")) return true;
    loadFrameworks([
      "/System/Library/Frameworks/UniformTypeIdentifiers.framework"
    ]);
    delete C.UTType;
    delete C.UIDocumentPickerViewController;
    docPickerLoaded = !!getCls("UIDocumentPickerViewController");
    return docPickerLoaded;
  }

  function getApp() {
    if (!cachedApp) {
      try { const A = getCls("UIApplication"); if (A) cachedApp = A.sharedApplication(); } catch (_) {}
    }
    return cachedApp;
  }

  function getFM() {
    if (!cachedFM) {
      try { const FM = getCls("NSFileManager"); if (FM) cachedFM = FM.defaultManager(); } catch (_) {}
    }
    return cachedFM;
  }

  function getPref(k, fb) {
    try { const v = pref(k); return (v === null || v === undefined || v === "") ? fb : v; } catch (_) { return fb; }
  }

  function parseBool(v, fb) {
    if (v === true || v === 1 || v === "1" || v === "true" || v === "TRUE") return true;
    if (v === false || v === 0 || v === "0" || v === "false" || v === "FALSE") return false;
    return !!fb;
  }

  function parseNum(v, fb, lo, hi) {
    let n = Number(v);
    if (!isFinite(n)) n = fb;
    return Math.max(lo, Math.min(hi, n));
  }

  function decodeBase64ToBytes(b64) {
    const len = b64.length;
    let outLen = (len >> 2) * 3;
    if (len >= 1 && b64.charCodeAt(len - 1) === 61) outLen--;
    if (len >= 2 && b64.charCodeAt(len - 2) === 61) outLen--;
    const out = new Uint8Array(outLen);
    let o = 0, acc = 0, bits = 0;
    for (let i = 0; i < len; i++) {
      const code = b64.charCodeAt(i);
      if (code >= 128) continue;
      const val = B64_LUT[code];
      if (val < 0) continue;
      acc = (acc << 6) | val;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        if (o < outLen) out[o++] = (acc >> bits) & 255;
      }
    }
    return out;
  }

  // =========================================================================
  // 1. Config & Directory Discovery
  // =========================================================================

  let isActive = true;
  let isAnalyzing = false;
  let cfg = null;
  let lastPlayToggle = false;
  let lastPickToggle = false;
  let lastAnalyzeToggle = false;
  let lastClearCacheToggle = false;

  function reloadConfig() {
    cfg = {
      enabled: isActive,
      playToggle: parseBool(getPref("playToggle", false), false),
      pickVideo: parseBool(getPref("pickVideo", false), false),
      analyzeNow: parseBool(getPref("analyzeNow", false), false),
      showControlBar: parseBool(getPref("showControlBar", true), true),
      autoPlayAfterPick: parseBool(getPref("autoPlayAfterPick", true), true),
      portraitMode: String(getPref("portraitMode", "中央クロップ（正立・縦全画面）")),
      videoFile: String(getPref("videoFile", "video.mp4")).trim(),
      gridCols: Math.round(parseNum(getPref("gridCols", 10), 10, 6, 16)),
      gridRows: Math.round(parseNum(getPref("gridRows", 15), 15, 8, 24)),
      clonePadding: parseBool(getPref("clonePadding", true), true),
      dualBlend: parseBool(getPref("dualBlend", true), true),
      analysisFps: Math.round(parseNum(getPref("analysisFps", 10), 10, 6, 20)),
      enableRotation: parseBool(getPref("enableRotation", true), true),
      audioEnabled: parseBool(getPref("audioEnabled", true), true),
      audioVolume: parseNum(getPref("audioVolume", 0.85), 0.85, 0.0, 1.0),
      clearCache: parseBool(getPref("clearCache", false), false)
    };
    return cfg;
  }

  function discoverDir() {
    if (cachedDir) return cachedDir;
    try {
      const d = getPref("_documents", "");
      if (d && String(d).indexOf("/") === 0) cachedDir = String(d).replace(/\/$/, "") + "/JinColorIcons";
    } catch (_) {}
    if (!cachedDir) {
      try {
        const WS = getCls("LSApplicationWorkspace");
        const ws = WS ? WS.defaultWorkspace() : null;
        const apps = ws ? ws.allInstalledApplications() : null;
        if (apps && apps.length) {
          for (let i = 0; i < apps.length; i++) {
            const a = apps[i];
            if (!a) continue;
            const bid = String(a.applicationIdentifier ? a.applicationIdentifier() : "").toLowerCase();
            const nm = String(a.localizedName ? a.localizedName() : "").toLowerCase();
            if (bid.indexOf("jinsb") !== -1 || nm === "jinsb") {
              const u = a.dataContainerURL ? a.dataContainerURL() : null;
              const p = u ? String(u.path()) : "";
              if (p && p.indexOf("/") === 0) {
                cachedDir = p.replace(/\/$/, "") + "/Documents/JinColorIcons";
                break;
              }
            }
          }
        }
      } catch (_) {}
    }
    if (cachedDir) {
      try {
        const fm = getFM();
        if (fm) fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(cachedDir + "/cache", true, null, null);
      } catch (_) {}
    }
    return cachedDir || "/var/mobile/Media/JinColorIcons";
  }

  function resolveVideoPath() {
    const raw = String((cfg && cfg.videoFile) || "video.mp4").trim();
    const fm = getFM();
    const dir = discoverDir();
    if (raw.indexOf("/") === 0 && fm && fm.fileExistsAtPath_(raw)) return raw;
    const exact = dir + "/" + raw;
    if (fm && fm.fileExistsAtPath_(exact)) return exact;

    try {
      const items = fm ? fm.contentsOfDirectoryAtPath_error_(dir, null) : null;
      if (items) {
        const n = Number(items.count ? items.count() : (items.length || 0));
        const rawLower = raw.toLowerCase();
        const rawStem = rawLower.replace(VIDEO_EXT_RE, "");
        let firstVideo = null;
        for (let i = 0; i < n; i++) {
          const fn = String(items.objectAtIndex_ ? items.objectAtIndex_(i) : items[i]);
          if (!VIDEO_EXT_RE.test(fn)) continue;
          const full = dir + "/" + fn;
          if (!firstVideo) firstVideo = full;
          if (fn.toLowerCase() === rawLower || fn.toLowerCase().replace(VIDEO_EXT_RE, "") === rawStem) return full;
        }
        if (firstVideo) return firstVideo;
      }
    } catch (_) {}
    return null;
  }

  function writeTextFile(path, str) {
    try {
      const NSString = getCls("NSString");
      if (!NSString) return false;
      const ns = NSString.stringWithString_(str);
      return !!(ns && ns.writeToFile_atomically_encoding_error_(path, true, 4, null));
    } catch (_) { return false; }
  }

  function readTextFile(path) {
    try {
      const fm = getFM();
      if (!fm || !fm.fileExistsAtPath_(path)) return null;
      const NSString = getCls("NSString");
      if (!NSString) return null;
      const ns = NSString.stringWithContentsOfFile_encoding_error_(path, 4, null);
      return ns ? String(ns) : null;
    } catch (_) { return null; }
  }

  function clearAllCaches() {
    try {
      const fm = getFM();
      const cdir = discoverDir() + "/cache";
      const items = fm ? fm.contentsOfDirectoryAtPath_error_(cdir, null) : null;
      if (items) {
        const n = Number(items.count ? items.count() : (items.length || 0));
        for (let i = 0; i < n; i++) {
          const fn = String(items.objectAtIndex_ ? items.objectAtIndex_(i) : items[i]);
          try { fm.removeItemAtPath_error_(cdir + "/" + fn, null); } catch (_) {}
        }
      }
      safeLog("cache cleared");
    } catch (_) {}
  }

  // =========================================================================
  // 2. Native UIDocumentPickerViewController & Progress HUD
  // =========================================================================

  let pickerWin = null;
  let pickerDelegate = null;
  let pickerDelegateCls = null;
  let pickerOpen = false;
  let activeBlocks = [];
  let hudWin = null;
  let hudLabel = null;

  function findActiveScene() {
    try {
      const app = getApp();
      const mgr = app ? app.windowSceneManager() : null;
      if (mgr) { const s = mgr.activeDisplayWindowScene(); if (s) return s; }
    } catch (_) {}
    try {
      const roots = views("SBRootFolderView");
      for (let i = 0; i < roots.length; i++) {
        const w = roots[i].window();
        if (w && w.windowScene) { const s = w.windowScene(); if (s) return s; }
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

  function getSafeTop() {
    try {
      const wins = views("SBHomeScreenWindow");
      if (wins && wins.length > 0 && wins[0].safeAreaInsets) {
        const ins = wins[0].safeAreaInsets();
        if (ins && Number(ins[0]) > 20) return Number(ins[0]);
      }
    } catch (_) {}
    return 47;
  }

  function showHud(text) {
    try {
      const UIWindow = getCls("UIWindow");
      const UILabel = getCls("UILabel");
      const UIColor = getCls("UIColor");
      const UIFont = getCls("UIFont");
      if (!UIWindow || !UILabel) return;
      const scene = findActiveScene();
      const b = getScreenBounds(scene);
      const topY = getSafeTop() + 48;
      if (!hudWin) {
        hudWin = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_([0, topY, b[2], 40]);
        hudWin.setTag_(TAG_HUD);
        hudWin.setWindowLevel_(WIN_LEVEL_PICKER - 10);
        hudWin.setUserInteractionEnabled_(false);
        hudWin.setBackgroundColor_(UIColor.clearColor());
        whenGone(hudWin, "setHidden:", 1);

        hudLabel = UILabel.alloc().initWithFrame_([16, 2, b[2] - 32, 34]);
        hudLabel.setTextAlignment_(1);
        hudLabel.setTextColor_(UIColor.whiteColor());
        hudLabel.setBackgroundColor_(UIColor.colorWithWhite_alpha_(0.05, 0.84));
        hudLabel.setFont_(UIFont.boldSystemFontOfSize_(12.5));
        hudLabel.setClipsToBounds_(true);
        hudLabel.layer().setCornerRadius_(12);
        hudLabel.layer().setBorderWidth_(0.8);
        setLayerCGColor("hud_border", hudLabel.layer(), "setBorderColor_", 1, 1, 1, 0.25);
        hudWin.addSubview_(hudLabel);
      }
      hudWin.setFrame_([0, topY, b[2], 40]);
      hudLabel.setFrame_([16, 2, b[2] - 32, 34]);
      hudLabel.setText_(String(text));
      hudWin.setHidden_(false);
    } catch (_) {}
  }

  function hideHud() {
    try { if (hudWin) hudWin.setHidden_(true); } catch (_) {}
  }

  // Floating Home Screen Control Bar (📁 動画 / 🔍 解析 / ▶ 再生・⏹ 停止 / ━ 折りたたみ)
  let ctrlWin = null;
  let ctrlBarView = null;
  let ctrlExpandBtn = null;
  let ctrlPlayLabel = null;
  let ctrlPlayBtn = null;
  let ctrlAnalyzeLabel = null;
  let ctrlCollapsed = false;
  let ctrlTouchHooked = false;

  function makePillButton(tag, frame, title, bgR, bgG, bgB, bgA) {
    const UIView = getCls("UIView");
    const UILabel = getCls("UILabel");
    const UIColor = getCls("UIColor");
    const UIFont = getCls("UIFont");
    const btn = UIView.alloc().initWithFrame_(frame);
    btn.setTag_(tag);
    btn.setUserInteractionEnabled_(true);
    btn.setBackgroundColor_(UIColor.colorWithRed_green_blue_alpha_(bgR, bgG, bgB, bgA));
    btn.setClipsToBounds_(true);
    btn.layer().setCornerRadius_(13);

    const lbl = UILabel.alloc().initWithFrame_([0, 0, frame[2], frame[3]]);
    lbl.setText_(title);
    lbl.setTextAlignment_(1);
    lbl.setTextColor_(UIColor.whiteColor());
    lbl.setFont_(UIFont.boldSystemFontOfSize_(12));
    lbl.setUserInteractionEnabled_(false);
    btn.addSubview_(lbl);
    return { view: btn, label: lbl };
  }

  function updateControlBarState() {
    try {
      const UIColor = getCls("UIColor");
      if (ctrlPlayLabel && ctrlPlayBtn && UIColor) {
        if (isPlayingShow) {
          ctrlPlayLabel.setText_("⏹ 停止");
          ctrlPlayBtn.setBackgroundColor_(UIColor.colorWithRed_green_blue_alpha_(0.88, 0.22, 0.26, 0.92));
        } else {
          ctrlPlayLabel.setText_("▶ 再生");
          ctrlPlayBtn.setBackgroundColor_(UIColor.colorWithRed_green_blue_alpha_(0.16, 0.66, 0.42, 0.92));
        }
      }
      if (ctrlAnalyzeLabel) {
        ctrlAnalyzeLabel.setText_(isAnalyzing ? "⏳ 解析中" : "🔍 解析");
      }
      if (ctrlWin) {
        ctrlWin.setHidden_(!isActive || !cfg.showControlBar);
      }
    } catch (_) {}
  }

  function layoutControlBar() {
    if (!ctrlWin) return;
    const scene = findActiveScene();
    const b = getScreenBounds(scene);
    const sw = b[2];
    const topY = getSafeTop() + 4;
    if (ctrlCollapsed) {
      ctrlWin.setFrame_([sw - 50, topY, 38, 38]);
      if (ctrlBarView) ctrlBarView.setHidden_(true);
      if (ctrlExpandBtn) ctrlExpandBtn.setHidden_(false);
    } else {
      const barW = Math.min(350, sw - 20);
      const barX = Math.round((sw - barW) * 0.5);
      ctrlWin.setFrame_([barX, topY, barW, 38]);
      if (ctrlBarView) {
        ctrlBarView.setFrame_([0, 0, barW, 38]);
        ctrlBarView.setHidden_(false);
      }
      if (ctrlExpandBtn) ctrlExpandBtn.setHidden_(true);
    }
  }

  function installControlBarTouchHook() {
    if (ctrlTouchHooked || typeof hook !== "function") return;
    ctrlTouchHooked = true;
    try {
      hook("UIView", "touchesEnded:withEvent:", function (self, orig, touches, event) {
        let handled = false;
        try {
          const t = self && self.tag ? Number(self.tag()) : 0;
          if (t === TAG_BTN_PICK) {
            handled = true;
            openDocumentPicker();
          } else if (t === TAG_BTN_ANALYZE) {
            handled = true;
            startAnalyzeOnly();
          } else if (t === TAG_BTN_PLAY) {
            handled = true;
            if (isPlayingShow) stopShow(true);
            else startShow();
          } else if (t === TAG_BTN_MIN) {
            handled = true;
            ctrlCollapsed = true;
            layoutControlBar();
          } else if (t === TAG_BTN_EXPAND) {
            handled = true;
            ctrlCollapsed = false;
            layoutControlBar();
          }
        } catch (e) {
          safeLog("controlBar tap error:", e);
        }
        if (!handled) return orig(touches, event);
      });
    } catch (e) {
      safeLog("controlBar hook error:", e);
    }
  }

  function ensureControlBar() {
    if (!cfg.showControlBar || !isActive) {
      try { if (ctrlWin) ctrlWin.setHidden_(true); } catch (_) {}
      return;
    }
    installControlBarTouchHook();
    if (ctrlWin) {
      layoutControlBar();
      updateControlBarState();
      return;
    }
    try {
      const UIWindow = getCls("UIWindow");
      const UIView = getCls("UIView");
      const UIColor = getCls("UIColor");
      if (!UIWindow || !UIView || !UIColor) return;
      const scene = findActiveScene();
      const b = getScreenBounds(scene);
      const sw = b[2];
      const barW = Math.min(350, sw - 20);
      const barX = Math.round((sw - barW) * 0.5);
      const topY = getSafeTop() + 4;

      ctrlWin = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_([barX, topY, barW, 38]);
      ctrlWin.setTag_(TAG_CTRL_WIN);
      ctrlWin.setWindowLevel_(WIN_LEVEL_CTRL);
      ctrlWin.setUserInteractionEnabled_(true);
      ctrlWin.setBackgroundColor_(UIColor.clearColor());
      whenGone(ctrlWin, "setHidden:", 1);

      ctrlBarView = UIView.alloc().initWithFrame_([0, 0, barW, 38]);
      ctrlBarView.setBackgroundColor_(UIColor.colorWithWhite_alpha_(0.08, 0.84));
      ctrlBarView.setClipsToBounds_(true);
      ctrlBarView.layer().setCornerRadius_(19);
      ctrlBarView.layer().setBorderWidth_(1.0);
      setLayerCGColor("ctrl_border", ctrlBarView.layer(), "setBorderColor_", 1, 1, 1, 0.24);
      ctrlWin.addSubview_(ctrlBarView);

      const gap = 6;
      const minW = 34;
      const btnW = Math.floor((barW - 12 - minW - gap * 3) / 3);
      const y = 5, h = 28;
      let x = 6;

      const bPick = makePillButton(TAG_BTN_PICK, [x, y, btnW, h], "📁 動画", 0.22, 0.48, 0.88, 0.90);
      ctrlBarView.addSubview_(bPick.view);
      x += btnW + gap;

      const bAnalyze = makePillButton(TAG_BTN_ANALYZE, [x, y, btnW, h], "🔍 解析", 0.48, 0.34, 0.84, 0.90);
      ctrlAnalyzeLabel = bAnalyze.label;
      ctrlBarView.addSubview_(bAnalyze.view);
      x += btnW + gap;

      const bPlay = makePillButton(TAG_BTN_PLAY, [x, y, btnW, h], "▶ 再生", 0.16, 0.66, 0.42, 0.92);
      ctrlPlayBtn = bPlay.view;
      ctrlPlayLabel = bPlay.label;
      ctrlBarView.addSubview_(bPlay.view);
      x += btnW + gap;

      const bMin = makePillButton(TAG_BTN_MIN, [x, y, minW, h], "━", 0.32, 0.34, 0.38, 0.85);
      ctrlBarView.addSubview_(bMin.view);

      const bExp = makePillButton(TAG_BTN_EXPAND, [0, 0, 38, 38], "🎨", 0.10, 0.12, 0.18, 0.88);
      bExp.view.layer().setCornerRadius_(19);
      bExp.view.layer().setBorderWidth_(1.0);
      setLayerCGColor("ctrl_exp_border", bExp.view.layer(), "setBorderColor_", 1, 1, 1, 0.28);
      bExp.view.setHidden_(true);
      ctrlExpandBtn = bExp.view;
      ctrlWin.addSubview_(ctrlExpandBtn);

      layoutControlBar();
      updateControlBarState();
    } catch (e) {
      safeLog("controlBar init error:", e);
    }
  }

  let pickerHostVC = null;
  let activePickerVC = null;

  function savePickedVideo(srcPath) {
    const fm = getFM();
    const dir = discoverDir();
    if (!fm || !srcPath || !dir) return false;
    try { fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(dir, true, null, null); } catch (_) {}
    const m = String(srcPath).match(VIDEO_EXT_RE);
    const ext = m ? ("." + m[1].toLowerCase()) : ".mp4";
    const dest = dir + "/video" + ext;
    const olds = [".mp4", ".mov", ".m4v", ".qt", ".MP4", ".MOV", ".M4V"];
    for (let i = 0; i < olds.length; i++) {
      const op = dir + "/video" + olds[i];
      try { if (fm.fileExistsAtPath_(op)) fm.removeItemAtPath_error_(op, null); } catch (_) {}
    }
    let ok = false;
    try {
      ok = !!fm.copyItemAtPath_toPath_error_(srcPath, dest, null);
    } catch (e) {
      safeLog("copyItemAtPath error:", e);
    }
    if (!ok) {
      try {
        const NSData = getCls("NSData");
        const data = NSData ? NSData.dataWithContentsOfFile_(srcPath) : null;
        if (data && data.writeToFile_atomically_) {
          ok = !!data.writeToFile_atomically_(dest, true);
        }
      } catch (e) {
        safeLog("NSData fallback copy error:", e);
      }
    }
    if (ok) {
      clearAllCaches();
      safeLog("picked video saved:", dest);
      try {
        if (cfg.autoPlayAfterPick) {
          showHud("動画を設定しました → 自動で縦変換＆解析を開始します...");
          after(0.45, function () { startShow(); });
        } else {
          showHud("動画を設定しました！「🔍 解析」または「▶ 再生」を押してください");
          after(3.0, hideHud);
        }
      } catch (_) {}
    }
    return ok;
  }

  function handlePickedDocURL(url) {
    if (!url) return false;
    let accessed = false;
    try {
      if (url.startAccessingSecurityScopedResource) {
        accessed = !!url.startAccessingSecurityScopedResource();
      }
      const p = url.path ? String(url.path()) : "";
      if (p && p.indexOf("/") === 0) {
        return savePickedVideo(p);
      }
    } catch (e) {
      safeLog("handlePickedDocURL error:", e);
    } finally {
      if (accessed) {
        try { url.stopAccessingSecurityScopedResource(); } catch (_) {}
      }
    }
    return false;
  }

  function closePicker() {
    pickerOpen = false;
    try {
      if (pickerHostVC && pickerHostVC.dismissViewControllerAnimated_completion_) {
        pickerHostVC.dismissViewControllerAnimated_completion_(true, null);
      }
    } catch (_) {}
    after(0.28, function () {
      try {
        if (pickerWin) {
          pickerWin.setHidden_(true);
          pickerWin.setUserInteractionEnabled_(false);
          try { pickerWin.setRootViewController_(null); } catch (_) {}
        }
        pickerHostVC = null;
      } catch (_) {}
    });
  }

  function createVideoDocumentPicker(delegate) {
    const UIDocumentPickerViewController = getCls("UIDocumentPickerViewController");
    const UTType = getCls("UTType");
    if (!UIDocumentPickerViewController) return null;

    const utiIds = ["public.movie", "public.mpeg-4", "com.apple.quicktime-movie", "public.video", "public.audiovisual-content"];
    let dp = null;

    // In jinsb resident.js, ObjC arrays are bridged as plain JS Arrays; pass plain JS Arrays directly.
    if (UTType) {
      try {
        const types = [];
        if (UTType.typeWithIdentifier_) {
          for (let i = 0; i < utiIds.length; i++) {
            try {
              const t = UTType.typeWithIdentifier_(utiIds[i]);
              if (t) types.push(t);
            } catch (_) {}
          }
        }
        if (types.length === 0) {
          const props = ["movie", "mpeg4Movie", "quickTimeMovie", "video", "audiovisualContent"];
          for (let i = 0; i < props.length; i++) {
            try {
              if (typeof UTType[props[i]] === "function") {
                const t = UTType[props[i]]();
                if (t) types.push(t);
              }
            } catch (_) {}
          }
        }
        if (types.length > 0) {
          try {
            dp = UIDocumentPickerViewController.alloc().initForOpeningContentTypes_asCopy_(types, true);
          } catch (_) {}
          if (!dp) {
            try {
              dp = UIDocumentPickerViewController.alloc().initForOpeningContentTypes_(types);
            } catch (_) {}
          }
        }
      } catch (e) {
        safeLog("UTType docPicker init fallback:", e);
      }
    }

    if (!dp) {
      try {
        dp = UIDocumentPickerViewController.alloc().initWithDocumentTypes_inMode_(utiIds.slice(), 0);
      } catch (e) {
        safeLog("legacy docPicker init error:", e);
      }
    }

    if (dp) {
      if (delegate) {
        try { dp.setDelegate_(delegate); } catch (_) {}
        try {
          if (dp.presentationController) {
            const pc = dp.presentationController();
            if (pc && pc.setDelegate_) pc.setDelegate_(delegate);
          }
        } catch (_) {}
      }
      try { if (dp.setAllowsMultipleSelection_) dp.setAllowsMultipleSelection_(false); } catch (_) {}
      try { if (dp.setModalPresentationStyle_) dp.setModalPresentationStyle_(0); } catch (_) {}
    }
    return dp;
  }

  let pickerHooksInstalled = false;

  function handleDocPickerURLsList(urls) {
    try {
      const count = urls ? Number(urls.count ? urls.count() : (urls.length || 0)) : 0;
      if (count > 0) {
        const u = urls.objectAtIndex_ ? urls.objectAtIndex_(0) : urls[0];
        handlePickedDocURL(u);
      }
    } catch (e) {
      safeLog("docPicker finish error:", e);
    }
    closePicker();
  }

  function ensureDocPickerCallbacks() {
    if (typeof newClass === "function") {
      if (!pickerDelegateCls) {
        pickerDelegateCls = newClass("JinColorIconsDocPickerDelegate", "NSObject", {
          "documentPicker:didPickDocumentsAtURLs:": ["v@:@@", function (self, orig, controller, urls) {
            handleDocPickerURLsList(urls);
          }],
          "documentPicker:didPickDocumentAtURL:": ["v@:@@", function (self, orig, controller, url) {
            try { handlePickedDocURL(url); } catch (e) { safeLog("docPicker single finish error:", e); }
            closePicker();
          }],
          "presentationControllerDidDismiss:": ["v@:@", function (self, orig, pc) {
            safeLog("docPicker dismissed via gesture");
            closePicker();
          }],
          "documentPickerWasCancelled:": ["v@:@", function (self, orig, controller) {
            safeLog("docPicker cancelled");
            closePicker();
          }]
        });
      }
      if (!pickerDelegate && pickerDelegateCls) pickerDelegate = pickerDelegateCls.alloc().init();
      return pickerDelegate;
    }
    // Normal JinSB mode (Script.m without newClass): hook UIDocumentPickerViewController directly
    if (!pickerHooksInstalled && typeof hook === "function") {
      pickerHooksInstalled = true;
      try {
        hook("UIDocumentPickerViewController", "_callDelegateWithSelectedURLsAndDismiss:", function (self, orig, urls) {
          if (pickerOpen) handleDocPickerURLsList(urls);
          return orig(urls);
        });
      } catch (_) {}
      try {
        hook("UIDocumentPickerViewController", "_didTapCancel", function (self, orig) {
          if (pickerOpen) { safeLog("docPicker cancelled (hook)"); closePicker(); }
          return orig();
        });
      } catch (_) {}
      try {
        hook("UIDocumentPickerViewController", "viewDidDisappear:", function (self, orig, animated) {
          const r = orig(animated);
          if (pickerOpen) after(0.2, function () { if (pickerOpen) closePicker(); });
          return r;
        });
      } catch (_) {}
      safeLog("installed Script.m hook fallback for UIDocumentPickerViewController");
    }
    return null;
  }

  function openDocumentPicker() {
    if (pickerOpen) {
      try {
        if (!pickerHostVC || (pickerHostVC.presentedViewController && !pickerHostVC.presentedViewController())) {
          pickerOpen = false;
          activePickerVC = null;
        } else {
          return;
        }
      } catch (_) {
        pickerOpen = false;
        activePickerVC = null;
      }
    }
    stopShow(false);
    const delegateObj = ensureDocPickerCallbacks();

    try {
      if (!ensureDocPickerLoaded()) return;
      const UIWindow = getCls("UIWindow");
      const UIViewController = getCls("UIViewController");
      const UIColor = getCls("UIColor");
      if (!UIWindow || !UIViewController) return;

      const scene = findActiveScene();
      const b = getScreenBounds(scene);
      if (!pickerWin) {
        pickerWin = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_(b);
        pickerWin.setTag_(TAG_PICKER_WIN);
        pickerWin.setWindowLevel_(WIN_LEVEL_PICKER);
        pickerWin.setBackgroundColor_(UIColor.clearColor());
        whenGone(pickerWin, "setHidden:", 1);
      }
      pickerWin.setFrame_(b);

      const dp = createVideoDocumentPicker(delegateObj);
      if (!dp) {
        safeLog("UIDocumentPickerViewController creation failed");
        return;
      }

      pickerHostVC = UIViewController.alloc().init();
      try { pickerHostVC.view().setBackgroundColor_(UIColor.clearColor()); } catch (_) {}

      pickerOpen = true;
      pickerWin.setRootViewController_(pickerHostVC);
      pickerWin.setUserInteractionEnabled_(true);
      pickerWin.setHidden_(false);
      try { pickerWin.makeKeyAndVisible(); } catch (_) {}

      after(0.05, function () {
        try {
          if (pickerHostVC && pickerOpen) {
            activePickerVC = dp;
            pickerHostVC.presentViewController_animated_completion_(dp, true, null);
            safeLog("presented UIDocumentPickerViewController");
          }
        } catch (e) {
          safeLog("docPicker present error:", e);
          closePicker();
        }
      });
    } catch (e) {
      safeLog("docPicker open error:", e);
      closePicker();
    }
  }

  // =========================================================================
  // 3. Representative RGB Extraction from Real SBIconView Images
  // =========================================================================

  // Convert resident.js pointer representations (Number < 2^53, Pointer{p:BigInt}, BigInt, or wrapped ObjC object) to BigInt for tools.C().
  function toRawPtr(ref, tools) {
    if (ref === null || ref === undefined || ref === 0 || ref === 0n) return 0n;
    if (typeof ref === "bigint") return ref;
    if (typeof ref === "number") return (isFinite(ref) && ref > 0) ? BigInt(Math.trunc(ref)) : 0n;
    if (typeof ref === "object") {
      if (typeof ref.p === "bigint") return ref.p;
      if (typeof ref.p === "number" && ref.p > 0) return BigInt(Math.trunc(ref.p));
      if (tools && typeof tools.keep === "function" && typeof tools.unwrap === "function") {
        try {
          const k = tools.keep(tools.unwrap(ref));
          if (k && typeof k.p === "bigint" && k.p !== 0n) return k.p;
        } catch (_) {}
      }
    }
    return 0n;
  }

  let cachedRGBColorSpace = 0n;
  function getDeviceRGBColorSpace(tools) {
    if (cachedRGBColorSpace) return cachedRGBColorSpace;
    try {
      cachedRGBColorSpace = tools.C("CGColorSpaceCreateDeviceRGB");
    } catch (_) {}
    return cachedRGBColorSpace;
  }

  // Rasterize ANY CGImageRef (including iOS IOSurface-backed AVAssetImageGenerator frames & icon snapshots)
  // into a compact RGBA8 byte buffer via CGBitmapContext + UIGraphicsPushContext + UIImage.drawInRect:.
  // Note: UIImage.drawInRect: in an unflipped CGBitmapContext writes row 0 at bottom, so flippedY=true.
  function rasterizeCGImageToRGBA(cgImgRef, targetW, targetH) {
    const tools = typeof globalThis !== "undefined" && globalThis.__jinsb && globalThis.__jinsb.tools;
    if (!tools || typeof tools.C !== "function" || !cgImgRef) return null;
    const cgPtr = toRawPtr(cgImgRef, tools);
    if (!cgPtr) return null;

    let srcW = 0, srcH = 0;
    try {
      srcW = Number(tools.C("CGImageGetWidth", cgPtr));
      srcH = Number(tools.C("CGImageGetHeight", cgPtr));
    } catch (_) {}
    if (srcW <= 0 || srcH <= 0) return null;

    const w = Math.max(1, targetW || srcW);
    const h = Math.max(1, targetH || srcH);
    const bpr = w * 4;

    let ctxPtr = 0n;
    let pushed = false;
    try {
      const NSMutableData = getCls("NSMutableData");
      const UIImage = getCls("UIImage");
      const csPtr = getDeviceRGBColorSpace(tools);
      if (NSMutableData && UIImage && csPtr) {
        const bufData = NSMutableData.dataWithLength_(bpr * h);
        const rawBufPtr = bufData ? toRawPtr(bufData.mutableBytes(), tools) : 0n;
        if (rawBufPtr) {
          // kCGImageAlphaPremultipliedLast (1) | kCGBitmapByteOrder32Big (0x4000) => guaranteed [R, G, B, A]
          const binfo = BigInt(1 | 0x4000);
          ctxPtr = tools.C("CGBitmapContextCreate", rawBufPtr, BigInt(w), BigInt(h), 8n, BigInt(bpr), csPtr, binfo);
          if (ctxPtr) {
            // Pass original cgImgRef (Number or Pointer) to ObjC UIImage.imageWithCGImage_!
            const uiImg = UIImage.imageWithCGImage_(cgImgRef);
            if (uiImg && uiImg.drawInRect_) {
              tools.C("UIGraphicsPushContext", ctxPtr);
              pushed = true;
              uiImg.drawInRect_([0, 0, w, h]);
              tools.C("UIGraphicsPopContext");
              pushed = false;
              const bytes = decodeBase64ToBytes(String(bufData.base64EncodedStringWithOptions_(0)));
              if (bytes && bytes.length >= bpr * h) {
                return { bytes: bytes, w: w, h: h, bpr: bpr, bpp: 4, isBGRA: false, flippedY: true, srcW: srcW, srcH: srcH };
              }
            }
          }
        }
      }
    } catch (e) {
      safeLog("rasterize error:", e);
    } finally {
      if (pushed) { try { tools.C("UIGraphicsPopContext"); } catch (_) {} }
      if (ctxPtr) { try { tools.C("CGContextRelease", ctxPtr); } catch (_) {} }
    }

    // Fallback: direct CGDataProviderCopyData (for non-IOSurface CGImages)
    let cfDataPtr = 0n;
    try {
      const sbpr = Number(tools.C("CGImageGetBytesPerRow", cgPtr));
      const sbpp = Math.max(1, Number(tools.C("CGImageGetBitsPerPixel", cgPtr)) >> 3);
      if (sbpr <= 0) return null;
      let isBGRA = false;
      try {
        const binfo = Number(tools.C("CGImageGetBitmapInfo", cgPtr));
        if ((binfo & 0x7000) === 0x2000 && [2, 4, 6].indexOf(binfo & 0x1F) !== -1) isBGRA = true;
      } catch (_) {}
      const prov = tools.C("CGImageGetDataProvider", cgPtr);
      if (!prov) return null;
      cfDataPtr = tools.C("CGDataProviderCopyData", prov);
      if (!cfDataPtr) return null;
      const nsData = tools.wrap(tools.nativeAt(cfDataPtr));
      const bytes = decodeBase64ToBytes(String(nsData.base64EncodedStringWithOptions_(0)));
      return { bytes: bytes, w: srcW, h: srcH, bpr: sbpr, bpp: sbpp, isBGRA: isBGRA, flippedY: false, srcW: srcW, srcH: srcH };
    } catch (_) {
      return null;
    } finally {
      try { if (cfDataPtr) tools.C("CFRelease", cfDataPtr); } catch (_) {}
    }
  }

  function averageRGBFromCGImage(cgImgRef) {
    try {
      const img = rasterizeCGImageToRGBA(cgImgRef, 16, 16);
      if (!img || !img.bytes) return null;
      const w = img.w, h = img.h, bpr = img.bpr, bpp = img.bpp, bytes = img.bytes, isBGRA = img.isBGRA;
      // Sample center 70% of icon (ignoring transparent rounded corners).
      const x0 = Math.floor(w * 0.15), x1 = Math.ceil(w * 0.85);
      const y0 = Math.floor(h * 0.15), y1 = Math.ceil(h * 0.85);
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 8));

      let sr = 0, sg = 0, sb = 0, cnt = 0;
      for (let y = y0; y < y1; y += stepY) {
        const rowOff = y * bpr;
        for (let x = x0; x < x1; x += stepX) {
          const idx = rowOff + x * bpp;
          if (idx + 2 >= bytes.length) continue;
          const a = bpp >= 4 ? bytes[idx + 3] : 255;
          if (a < 32) continue;
          if (isBGRA) {
            sb += bytes[idx]; sg += bytes[idx + 1]; sr += bytes[idx + 2];
          } else {
            sr += bytes[idx]; sg += bytes[idx + 1]; sb += bytes[idx + 2];
          }
          cnt++;
        }
      }
      if (cnt === 0) return null;
      return [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
    } catch (_) {
      return null;
    }
  }

  function extractIconRepresentativeRGB(iconView, fallbackIndex) {
    try {
      // Try real SBIconView image accessors first (iconImageSnapshot / _iconImageView.image).
      let uiImg = null;
      if (iconView.iconImageSnapshot) {
        try { uiImg = iconView.iconImageSnapshot(); } catch (_) {}
      }
      if (!uiImg && iconView._iconImageView) {
        try {
          const imgView = iconView._iconImageView();
          if (imgView && imgView.contentsImage) uiImg = imgView.contentsImage();
          if (!uiImg && imgView && imgView.image) uiImg = imgView.image();
        } catch (_) {}
      }
      if (uiImg && uiImg.CGImage) {
        const rgb = averageRGBFromCGImage(uiImg.CGImage());
        if (rgb) return rgb;
      }
    } catch (_) {}

    // Deterministic spread fallback only if CGImage couldn't be read directly.
    const h = (fallbackIndex * 137.508) % 360;
    const rad = h * Math.PI / 180;
    return [
      Math.round(128 + 115 * Math.cos(rad)),
      Math.round(128 + 115 * Math.cos(rad - 2.094)),
      Math.round(128 + 115 * Math.cos(rad + 2.094))
    ];
  }

  // =========================================================================
  // 4. Dual-Icon Translucent Blend Color Solver (ZERO solid color overlays!)
  // =========================================================================

  // Given target color (tr, tg, tb) and palette of real icon RGBs:
  // Finds best base icon A and best translucent overlay icon B with optimal alpha in [0, 0.75]
  // minimizing || target - ((1 - alpha) * C_A + alpha * C_B) ||^2.
  function solveBestDualIcon(tr, tg, tb, palette, allowDual) {
    const P = palette.length;
    if (P === 0) return [0, -1, 0];

    // Step 1: Pick top 3 closest single icons as base candidates for O(P) fast exact dual search.
    let bestA = 0, bestErr = 1e12;
    const top = [];
    for (let i = 0; i < P; i++) {
      const c = palette[i];
      const dr = tr - c[0], dg = tg - c[1], db = tb - c[2];
      const err = dr * dr + dg * dg + db * db;
      if (err < bestErr) { bestErr = err; bestA = i; }
      if (top.length < 3) {
        top.push({ idx: i, err: err });
        top.sort(function (a, b) { return a.err - b.err; });
      } else if (err < top[2].err) {
        top[2] = { idx: i, err: err };
        top.sort(function (a, b) { return a.err - b.err; });
      }
    }

    if (!allowDual || P < 2 || bestErr < 180) {
      return [bestA, -1, 0];
    }

    let finalA = bestA;
    let finalB = -1;
    let finalAlpha100 = 0;
    let finalErr = bestErr;

    for (let ti = 0; ti < top.length; ti++) {
      const aIdx = top[ti].idx;
      const ca = palette[aIdx];
      const tx = tr - ca[0], ty = tg - ca[1], tz = tb - ca[2];

      for (let bIdx = 0; bIdx < P; bIdx++) {
        if (bIdx === aIdx) continue;
        const cb = palette[bIdx];
        const dx = cb[0] - ca[0], dy = cb[1] - ca[1], dz = cb[2] - ca[2];
        const denom = dx * dx + dy * dy + dz * dz;
        if (denom < 64) continue;

        let alpha = (tx * dx + ty * dy + tz * dz) / denom;
        if (alpha <= 0.08) continue;
        if (alpha > 0.75) alpha = 0.75;

        const er = tx - alpha * dx;
        const eg = ty - alpha * dy;
        const eb = tz - alpha * dz;
        const err = er * er + eg * eg + eb * eb;
        if (err < finalErr * 0.88) {
          finalErr = err;
          finalA = aIdx;
          finalB = bIdx;
          finalAlpha100 = Math.round(alpha * 100);
        }
      }
    }

    return [finalA, finalB, finalAlpha100];
  }

  function detectVideoOrientation(asset) {
    let dispW = 0, dispH = 0;
    try {
      const tracks = asset.tracksWithMediaType_ ? asset.tracksWithMediaType_("vide") : null;
      const cnt = tracks ? Number(tracks.count ? tracks.count() : (tracks.length || 0)) : 0;
      if (cnt > 0) {
        const tr = tracks.objectAtIndex_ ? tracks.objectAtIndex_(0) : tracks[0];
        if (tr) {
          const sz = tr.naturalSize ? tr.naturalSize() : null;
          const nw = sz ? Number(sz[0]) : 0;
          const nh = sz ? Number(sz[1]) : 0;
          let a = 1, b = 0, c = 0, d = 1;
          try {
            const tf = tr.preferredTransform ? tr.preferredTransform() : null;
            if (tf && tf.length >= 4) {
              a = Number(tf[0]); b = Number(tf[1]); c = Number(tf[2]); d = Number(tf[3]);
            }
          } catch (_) {}
          dispW = Math.round(Math.abs(nw * a + nh * c));
          dispH = Math.round(Math.abs(nw * b + nh * d));
        }
      }
    } catch (_) {}
    return {
      width: dispW,
      height: dispH,
      isLandscape: dispW > 0 && dispH > 0 && dispW > dispH * 1.05
    };
  }

  function getPortraitModeTag() {
    const m = String(cfg.portraitMode || "");
    if (m.indexOf("90度回転") !== -1) return "PR";
    if (m.indexOf("変換しない") !== -1) return "ORIG";
    return "PC"; // 中央クロップ（正立・縦全画面）
  }

  // Sample a video frame CGImage into a cols x rows grid of (baseIdx, overlayIdx, alpha100) triples.
  // Automatically converts landscape frames (w > h) into portrait via center-crop or 90-deg rotation,
  // and handles iOS ARM64 BGRA vs RGBA pixel byte order accurately.
  function analyzeFrameCGImage(cgImgRef, cols, rows, palette, allowDual, portraitTag) {
    const tools = typeof globalThis !== "undefined" && globalThis.__jinsb && globalThis.__jinsb.tools;
    if (!tools || typeof tools.C !== "function" || !cgImgRef) return null;
    const cgPtr = toRawPtr(cgImgRef, tools);
    if (!cgPtr) return null;

    try {
      // Rasterize directly to a compact 2x-grid buffer (works on IOSurface-backed video frames!).
      const sampleW = Math.max(24, cols * 2);
      const sampleH = Math.max(24, rows * 2);
      const img = rasterizeCGImageToRGBA(cgImgRef, sampleW, sampleH);
      if (!img || !img.bytes) return null;

      const w = img.w, h = img.h, bpr = img.bpr, bpp = img.bpp, bytes = img.bytes;
      const isBGRA = img.isBGRA, flippedY = img.flippedY;
      const frameIsLandscape = img.srcW > img.srcH * 1.05;
      const useRotate = frameIsLandscape && portraitTag === "PR";
      const useCenterCrop = frameIsLandscape && portraitTag === "PC";

      let cropX0 = 0, cropW = w;
      if (useCenterCrop) {
        const srcAspect = img.srcW / Math.max(1, img.srcH);
        const targetAspect = cols / Math.max(1, rows);
        const frac = Math.max(0.15, Math.min(1.0, targetAspect / srcAspect));
        cropW = Math.max(1, Math.min(w, Math.round(w * frac)));
        cropX0 = Math.floor((w - cropW) * 0.5);
      }

      const out = new Array(cols * rows * 3);
      let k = 0;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          let px, py;
          if (useRotate) {
            px = Math.min(w - 1, Math.max(0, Math.floor((gy + 0.5) * w / rows)));
            py = Math.min(h - 1, Math.max(0, Math.floor((cols - 1 - gx + 0.5) * h / cols)));
          } else if (useCenterCrop) {
            px = Math.min(w - 1, Math.max(0, cropX0 + Math.floor((gx + 0.5) * cropW / cols)));
            py = Math.min(h - 1, Math.max(0, Math.floor((gy + 0.5) * h / rows)));
          } else {
            px = Math.min(w - 1, Math.max(0, Math.floor((gx + 0.5) * w / cols)));
            py = Math.min(h - 1, Math.max(0, Math.floor((gy + 0.5) * h / rows)));
          }

          let sr = 0, sg = 0, sb = 0, cnt = 0;
          for (let oy = 0; oy <= 1; oy++) {
            const logicalY = Math.min(h - 1, py + oy);
            const sy = flippedY ? (h - 1 - logicalY) : logicalY;
            const rowOff = sy * bpr;
            for (let ox = 0; ox <= 1; ox++) {
              const sx = Math.min(w - 1, px + ox);
              const idx = rowOff + sx * bpp;
              if (idx + 2 >= bytes.length) continue;
              if (isBGRA) {
                sb += bytes[idx]; sg += bytes[idx + 1]; sr += bytes[idx + 2];
              } else {
                sr += bytes[idx]; sg += bytes[idx + 1]; sb += bytes[idx + 2];
              }
              cnt++;
            }
          }
          const r = cnt > 0 ? Math.round(sr / cnt) : 0;
          const g = cnt > 0 ? Math.round(sg / cnt) : 0;
          const b = cnt > 0 ? Math.round(sb / cnt) : 0;

          const solved = solveBestDualIcon(r, g, b, palette, allowDual);
          out[k++] = solved[0];
          out[k++] = solved[1];
          out[k++] = solved[2];
        }
      }
      return out;
    } catch (e) {
      safeLog("frame analyze error:", e);
      return null;
    } finally {
      try { tools.C("CGImageRelease", cgPtr); } catch (_) {}
    }
  }

  // =========================================================================
  // 5. Real SBIconView Palette & Mosaic Canvas + Audio-Synced Display Loop
  // =========================================================================

  let analysisToken = 0;
  let isPlayingShow = false;
  let stageWin = null;
  let stageView = null;
  let realIconRecords = []; // { view, origParent, origCenter, origTransform, origAlpha, rgb }
  let tilePools = [];       // per palette index: array of reusable { view, isReal, curX, curY, curRot, used }
  let overlayPools = [];    // per palette index: array of reusable translucent clone { view, used }
  let audioPlayer = null;
  let displayTimerStop = null;
  let currentData = null;
  let showBounds = [0, 0, 393, 852];
  let showStartWallMs = 0;
  let lastRenderedFrameIdx = -1;
  let firstFrameLogged = false;

  function findVisibleOnScreenIcons(bounds) {
    const sw = (bounds && bounds[2]) || 428;
    const sh = (bounds && bounds[3]) || 926;
    const iconViews = views("SBIconView") || [];
    const visible = [];
    const seen = new Set();

    for (let i = 0; i < iconViews.length; i++) {
      const iv = iconViews[i];
      if (!iv || seen.has(iv)) continue;
      seen.add(iv);
      try {
        if (iv.window && !iv.window()) continue;
        if (iv.isHidden && iv.isHidden()) continue;
        if (iv.alpha && Number(iv.alpha()) < 0.05) continue;
        const sup = iv.superview ? iv.superview() : null;
        if (!sup) continue;
        const b = iv.bounds ? iv.bounds() : null;
        if (!b || b[2] < 36 || b[3] < 36 || b[2] > 140) continue;

        if (iv.convertPoint_toView_) {
          const pt = iv.convertPoint_toView_([Number(b[2]) * 0.5, Number(b[3]) * 0.5], null);
          if (pt) {
            const sx = Number(pt[0]), sy = Number(pt[1]);
            if (sx < -16 || sx > sw + 16 || sy < -16 || sy > sh + 16) continue;
          }
        }
        visible.push(iv);
      } catch (_) {}
    }
    return visible;
  }

  function extractPaletteInPlace(bounds) {
    const visible = findVisibleOnScreenIcons(bounds);
    const palette = [];
    for (let i = 0; i < visible.length; i++) {
      palette.push(extractIconRepresentativeRGB(visible[i], i));
    }
    return palette;
  }

  function ensureStageWindow(bounds) {
    const UIWindow = getCls("UIWindow");
    const UIView = getCls("UIView");
    const UIColor = getCls("UIColor");
    const scene = findActiveScene();
    const b = (bounds && bounds[2] > 0 && bounds[3] > 0) ? bounds : getScreenBounds(scene);
    if (!stageWin && UIWindow) {
      stageWin = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_(b);
      stageWin.setTag_(TAG_STAGE_WIN);
      stageWin.setWindowLevel_(WIN_LEVEL_STAGE);
      stageWin.setBackgroundColor_(UIColor.clearColor());
      stageWin.setUserInteractionEnabled_(false);
      whenGone(stageWin, "setHidden:", 1);
    }
    if (stageWin) {
      stageWin.setFrame_(b);
      stageWin.setHidden_(false);
    }
    const stage = UIView.alloc().initWithFrame_([0, 0, b[2], b[3]]);
    stage.setTag_(TAG_STAGE);
    stage.setUserInteractionEnabled_(false);
    stage.setClipsToBounds_(true);
    stage.setBackgroundColor_(UIColor.clearColor());
    if (stageWin) {
      stageWin.addSubview_(stage);
    }
    return stage;
  }

  function collectRealIconsAndPalette(hostView, bounds) {
    const stage = ensureStageWindow(bounds);
    if (!stageWin && hostView) {
      hostView.addSubview_(stage);
    }

    const visibleIcons = findVisibleOnScreenIcons(bounds);
    const records = [];

    for (let i = 0; i < visibleIcons.length; i++) {
      const iv = visibleIcons[i];
      try {
        const sup = iv.superview ? iv.superview() : null;
        if (!sup) continue;
        const b = iv.bounds ? iv.bounds() : null;
        const origCenter = iv.center();
        const origTransform = iv.transform ? iv.transform() : [1, 0, 0, 1, 0, 0];
        const origAlpha = iv.alpha ? Number(iv.alpha()) : 1.0;
        const rgb = extractIconRepresentativeRGB(iv, records.length);

        let stageCenter = origCenter;
        try {
          const bw = (b && Number(b[2])) || 60;
          const bh = (b && Number(b[3])) || 60;
          const winPt = iv.convertPoint_toView_ ? iv.convertPoint_toView_([bw * 0.5, bh * 0.5], null) : null;
          if (winPt && isFinite(Number(winPt[0])) && isFinite(Number(winPt[1]))) {
            stageCenter = [Number(winPt[0]), Number(winPt[1])];
          } else {
            stageCenter = sup.convertPoint_toView_(origCenter, stage);
          }
        } catch (_) {}

        iv.removeFromSuperview();
        stage.addSubview_(iv);
        iv.setCenter_(stageCenter);

        records.push({
          view: iv,
          origParent: sup,
          origCenter: origCenter,
          origTransform: origTransform,
          origAlpha: origAlpha,
          stageCenter: [Number(stageCenter[0]), Number(stageCenter[1])],
          rgb: rgb,
          iconWidth: (b && Number(b[2])) || 60
        });
      } catch (_) {}
    }

    stageView = stage;
    realIconRecords = records;
    tilePools = records.map(function (r) {
      return [{
        view: r.view,
        isReal: true,
        curX: r.stageCenter[0],
        curY: r.stageCenter[1],
        curRot: 0,
        used: false
      }];
    });
    overlayPools = records.map(function () { return []; });

    safeLog("collected visible real icons for color palette:", records.length);
    return records.length > 0;
  }

  function borrowTile(paletteIdx, isOverlay) {
    const pools = isOverlay ? overlayPools : tilePools;
    const pool = pools[paletteIdx];
    if (!pool) return null;

    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].used) {
        pool[i].used = true;
        return pool[i];
      }
    }

    if (!cfg.clonePadding && !isOverlay) return null;

    // Create a lightweight snapshot clone of this real app icon (ZERO solid-color views!).
    const rec = realIconRecords[paletteIdx];
    if (!rec || !stageView) return null;
    try {
      const snap = rec.view.snapshotViewAfterScreenUpdates_(false);
      if (!snap) return null;
      snap.setUserInteractionEnabled_(false);
      snap.setCenter_(rec.stageCenter);
      stageView.addSubview_(snap);
      const item = {
        view: snap,
        isReal: false,
        curX: rec.stageCenter[0],
        curY: rec.stageCenter[1],
        curRot: 0,
        used: true
      };
      pool.push(item);
      return item;
    } catch (_) {
      return null;
    }
  }

  function startSyncedAudio(videoPath) {
    if (!cfg.audioEnabled || cfg.audioVolume <= 0.01) return;
    try {
      const AVAudioSession = getCls("AVAudioSession");
      const s = AVAudioSession ? AVAudioSession.sharedInstance() : null;
      if (s) {
        s.setCategory_withOptions_error_("AVAudioSessionCategoryPlayback", 1, null);
        s.setActive_error_(true, null);
      }
      const NSURL = getCls("NSURL");
      const AVPlayer = getCls("AVPlayer");
      if (NSURL && AVPlayer) {
        audioPlayer = AVPlayer.playerWithURL_(NSURL.fileURLWithPath_(videoPath));
        audioPlayer.setVolume_(cfg.audioVolume);
        audioPlayer.setMuted_(false);
        audioPlayer.play();
      }
    } catch (_) {}
  }

  function stopSyncedAudio() {
    try {
      if (audioPlayer) {
        audioPlayer.setMuted_(true);
        audioPlayer.pause();
      }
    } catch (_) {}
    audioPlayer = null;
  }

  function getMasterPlaybackTimeSec() {
    try {
      if (audioPlayer && audioPlayer.currentTime) {
        const ct = audioPlayer.currentTime();
        if (ct && ct[1] > 0) {
          const sec = Number(ct[0]) / Number(ct[1]);
          if (isFinite(sec) && sec >= 0) return sec;
        }
      }
    } catch (_) {}
    return (Date.now() - showStartWallMs) / 1000.0;
  }

  function renderMosaicFrame() {
    if (!isPlayingShow || !currentData || realIconRecords.length === 0) return;
    try {
      const t = getMasterPlaybackTimeSec();
      if (t >= currentData.duration - 0.05) {
        stopShow(true);
        return;
      }

      const fIdx = Math.min(currentData.frames.length - 1, Math.max(0, Math.floor(t * currentData.fps)));
      if (fIdx === lastRenderedFrameIdx) return;
      lastRenderedFrameIdx = fIdx;

      const frame = currentData.frames[fIdx];
      const cols = currentData.cols;
      const rows = currentData.rows;
      const sw = showBounds[2];
      const sh = showBounds[3];
      const padX = 10, padTop = 86, padBot = 96;
      const cellW = (sw - padX * 2) / cols;
      const cellH = (sh - padTop - padBot) / rows;
      const baseIconW = realIconRecords[0].iconWidth || 60;
      const tileScale = Math.max(0.18, Math.min(1.0, (Math.min(cellW, cellH) * 1.06) / baseIconW));
      const doRot = cfg.enableRotation;

      const CATransaction = getCls("CATransaction");
      let inTx = false;
      try {
        if (CATransaction && CATransaction.begin) {
          CATransaction.begin();
          if (CATransaction.setDisableActions_) CATransaction.setDisableActions_(true);
          inTx = true;
        }
      } catch (_) {}
      let activeTiles = 0;
      const usedIconSet = !firstFrameLogged ? new Set() : null;

      // Reset usage flags on all pools.
      for (let p = 0; p < tilePools.length; p++) {
        const tp = tilePools[p];
        for (let i = 0; i < tp.length; i++) tp[i].used = false;
        const op = overlayPools[p];
        for (let i = 0; i < op.length; i++) op[i].used = false;
      }

      let k = 0;
      for (let gy = 0; gy < rows; gy++) {
        const cy = padTop + (gy + 0.5) * cellH;
        for (let gx = 0; gx < cols; gx++) {
          const cx = padX + (gx + 0.5) * cellW;
          const aIdx = frame[k++];
          const bIdx = frame[k++];
          const a100 = frame[k++];

          const baseTile = borrowTile(aIdx, false);
          if (baseTile) {
            const dx = cx - baseTile.curX;
            baseTile.curX = cx;
            baseTile.curY = cy;
            const rot = doRot ? Math.max(-0.28, Math.min(0.28, dx * 0.004)) : 0;
            const c = Math.cos(rot) * tileScale;
            const s = Math.sin(rot) * tileScale;
            baseTile.view.setHidden_(false);
            baseTile.view.setCenter_([cx, cy]);
            baseTile.view.setTransform_([c, s, -s, c, 0, 0]);
            baseTile.view.setAlpha_(1.0);
            activeTiles++;
            if (usedIconSet) usedIconSet.add(aIdx);
          }

          if (bIdx >= 0 && a100 > 5 && cfg.dualBlend) {
            const ovTile = borrowTile(bIdx, true);
            if (ovTile) {
              ovTile.curX = cx;
              ovTile.curY = cy;
              ovTile.view.setHidden_(false);
              ovTile.view.setCenter_([cx, cy]);
              ovTile.view.setTransform_([tileScale, 0, 0, tileScale, 0, 0]);
              ovTile.view.setAlpha_(a100 / 100.0);
              try { stageView.bringSubviewToFront_(ovTile.view); } catch (_) {}
            }
          }
        }
      }

      // Hide unused tiles cleanly.
      for (let p = 0; p < tilePools.length; p++) {
        const tp = tilePools[p];
        for (let i = 0; i < tp.length; i++) {
          if (!tp[i].used) {
            tp[i].view.setAlpha_(0.0);
            tp[i].view.setHidden_(true);
          }
        }
        const op = overlayPools[p];
        for (let i = 0; i < op.length; i++) {
          if (!op[i].used) {
            op[i].view.setAlpha_(0.0);
            op[i].view.setHidden_(true);
          }
        }
      }
      if (inTx) {
        try { CATransaction.commit(); } catch (_) {}
      }
      if (!firstFrameLogged) {
        firstFrameLogged = true;
        safeLog("first frame rendered OK: frame=" + fIdx + " activeTiles=" + activeTiles + " uniqueIcons=" + (usedIconSet ? usedIconSet.size : 0) + " stageWin=" + (!!stageWin));
      }
    } catch (e) {
      safeLog("render error:", e);
    }
  }

  function startDisplayLoop() {
    stopDisplayLoop();
    firstFrameLogged = false;
    // Use JinSB native every() timer directly (CADisplayLink selectors do not fire in jinsb resident.js).
    renderMosaicFrame();
    displayTimerStop = every(0.033, renderMosaicFrame);
  }

  function stopDisplayLoop() {
    try { if (typeof displayTimerStop === "function") displayTimerStop(); } catch (_) {}
    displayTimerStop = null;
  }

  function animateReturnToGrid(animate) {
    const recs = realIconRecords.slice();
    const tPools = tilePools.slice();
    const oPools = overlayPools.slice();
    const st = stageView;
    realIconRecords = [];
    tilePools = [];
    overlayPools = [];
    stageView = null;

    // Immediately remove all translucent overlay clones and duplicate snapshot clones.
    for (let p = 0; p < oPools.length; p++) {
      for (let i = 0; i < oPools[p].length; i++) {
        try { oPools[p][i].view.removeFromSuperview(); } catch (_) {}
      }
    }
    for (let p = 0; p < tPools.length; p++) {
      for (let i = 0; i < tPools[p].length; i++) {
        if (!tPools[p][i].isReal) {
          try { tPools[p][i].view.removeFromSuperview(); } catch (_) {}
        }
      }
    }

    function finalizeRestore() {
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        try {
          r.view.removeFromSuperview();
          r.view.setHidden_(false);
          r.view.setTransform_(r.origTransform);
          r.view.setCenter_(r.origCenter);
          r.view.setAlpha_(r.origAlpha);
          if (r.origParent) r.origParent.addSubview_(r.view);
        } catch (_) {}
      }
      try { if (st) st.removeFromSuperview(); } catch (_) {}
      try { if (stageWin) stageWin.setHidden_(true); } catch (_) {}
      safeLog("all real icons returned to original grid");
    }

    if (!animate || recs.length === 0) {
      finalizeRestore();
      return;
    }

    const starts = recs.map(function (r) {
      let cur = r.stageCenter;
      try { cur = r.view.center(); } catch (_) {}
      return { sx: Number(cur[0]), sy: Number(cur[1]), tx: r.stageCenter[0], ty: r.stageCenter[1] };
    });

    let step = 0;
    const total = 20;
    function animStep() {
      step++;
      const p = Math.min(1.0, step / total);
      const ease = 1 - Math.pow(1 - p, 3);
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        const s = starts[i];
        try {
          r.view.setHidden_(false);
          r.view.setAlpha_(r.origAlpha);
          r.view.setCenter_([s.sx + (s.tx - s.sx) * ease, s.sy + (s.ty - s.sy) * ease]);
          const sc = 0.5 + 0.5 * ease;
          r.view.setTransform_([sc, 0, 0, sc, 0, 0]);
        } catch (_) {}
      }
      if (step < total) after(0.033, animStep);
      else finalizeRestore();
    }
    animStep();
  }

  function stopShow(animateReturn) {
    analysisToken++;
    isAnalyzing = false;
    hideHud();
    if (!isPlayingShow && realIconRecords.length === 0) {
      updateControlBarState();
      return;
    }
    isPlayingShow = false;
    lastRenderedFrameIdx = -1;
    stopDisplayLoop();
    stopSyncedAudio();
    currentData = null;
    animateReturnToGrid(!!animateReturn);
    updateControlBarState();
  }

  function buildCachePath(videoPath, cols, rows, fps, paletteLen, dualBlend, portraitTag) {
    const baseName = String(videoPath).split("/").pop().replace(/[^A-Za-z0-9._-]/g, "_");
    return discoverDir() + "/cache/v132_" + baseName + "_" + cols + "x" + rows + "_" + fps + "_" + paletteLen + "_" + (dualBlend ? "D" : "S") + "_" + portraitTag + ".json";
  }

  function runVideoAnalysis(videoPath, palette, hostView, autoPlayAfter, forceReanalyze) {
    const cols = cfg.gridCols;
    const rows = cfg.gridRows;
    const fps = cfg.analysisFps;
    const portraitTag = getPortraitModeTag();
    const cachePath = buildCachePath(videoPath, cols, rows, fps, palette.length, cfg.dualBlend, portraitTag);

    function beginPlayback(data) {
      if (!isActive) { stopShow(false); return; }
      if (realIconRecords.length === 0) {
        if (!collectRealIconsAndPalette(hostView, showBounds)) {
          showHud("ホーム画面のアイコンを取得できませんでした");
          after(2.2, hideHud);
          return;
        }
      }
      currentData = data;
      isPlayingShow = true;
      lastRenderedFrameIdx = -1;
      showStartWallMs = Date.now();
      startSyncedAudio(videoPath);
      startDisplayLoop();
      updateControlBarState();
      safeLog("full-color icon playback started! frames=" + data.frames.length + " grid=" + cols + "x" + rows + " portrait=" + portraitTag);
    }

    if (!forceReanalyze) {
      const cached = readTextFile(cachePath);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (parsed && parsed.frames && parsed.frames.length > 0) {
            safeLog("cache hit:", parsed.frames.length, "frames");
            if (autoPlayAfter) {
              beginPlayback(parsed);
            } else {
              showHud("解析済みキャッシュがあります！▶ 再生 で即スタート");
              after(2.4, hideHud);
            }
            return;
          }
        } catch (_) {}
      }
    }

    if (!ensureAVLoaded()) {
      showHud("AVFoundation が利用できません");
      after(2.0, hideHud);
      return;
    }

    const token = ++analysisToken;
    isAnalyzing = true;
    updateControlBarState();
    try {
      const NSURL = getCls("NSURL");
      const AVURLAsset = getCls("AVURLAsset");
      const AVAssetImageGenerator = getCls("AVAssetImageGenerator");
      const asset = AVURLAsset.URLAssetWithURL_options_(NSURL.fileURLWithPath_(videoPath), null);
      const durStruct = asset.duration();
      const durationSec = (durStruct && durStruct[1] > 0) ? (Number(durStruct[0]) / Number(durStruct[1])) : 0;
      if (!isFinite(durationSec) || durationSec <= 0.1) {
        isAnalyzing = false;
        updateControlBarState();
        showHud("動画が読み込めませんでした（別の動画を選択してください）");
        after(2.5, hideHud);
        return;
      }

      const orient = detectVideoOrientation(asset);
      const willConvertPortrait = orient.isLandscape && portraitTag !== "ORIG";
      const totalFrames = Math.min(3600, Math.max(1, Math.floor(durationSec * fps)));
      const gen = AVAssetImageGenerator.assetImageGeneratorWithAsset_(asset);
      gen.setAppliesPreferredTrackTransform_(true);
      const maxDim = Math.max(cols, rows) * 6;
      gen.setMaximumSize_([maxDim, maxDim]);
      try {
        gen.setRequestedTimeToleranceBefore_([0, 1000, 1, 0]);
        gen.setRequestedTimeToleranceAfter_([0, 1000, 1, 0]);
      } catch (_) {}

      const prefix = willConvertPortrait
        ? ("横動画(" + orient.width + "x" + orient.height + ")→縦変換＆解析中 ")
        : "フルカラー解析中 ";
      if (willConvertPortrait) {
        safeLog("landscape video detected (" + orient.width + "x" + orient.height + "), auto-converting to portrait mode=" + portraitTag);
      }

      const frames = [];
      let idx = 0;
      showHud(prefix + "0% (0/" + totalFrames + ")");

      function stepChunk() {
        if (token !== analysisToken) {
          isAnalyzing = false;
          updateControlBarState();
          hideHud();
          return;
        }
        const end = Math.min(totalFrames, idx + 3);
        for (; idx < end; idx++) {
          const ms = Math.round((idx / fps) * 1000);
          let arr = null;
          try {
            let cgImg = gen.copyCGImageAtTime_actualTime_error_([ms, 1000, 1, 0], null, null);
            if (!cgImg) {
              try {
                gen.setRequestedTimeToleranceBefore_([200, 1000, 1, 0]);
                gen.setRequestedTimeToleranceAfter_([200, 1000, 1, 0]);
                cgImg = gen.copyCGImageAtTime_actualTime_error_([ms, 1000, 1, 0], null, null);
              } catch (_) {}
            }
            if (cgImg) arr = analyzeFrameCGImage(cgImg, cols, rows, palette, cfg.dualBlend, portraitTag);
            if (idx === 0) {
              const uniq = new Set();
              if (arr) { for (let u = 0; u < arr.length; u += 3) uniq.add(arr[u]); }
              safeLog("frame 0 analyzed: cg=" + (typeof cgImg) + " ok=" + (!!arr) + " uniqueIcons=" + uniq.size + " palette=" + palette.length);
            }
          } catch (fe) {
            if (idx === 0) safeLog("frame 0 decode error:", fe);
          }
          frames.push(arr || new Array(cols * rows * 3).fill(0));
        }
        const pct = Math.round((idx / totalFrames) * 100);
        showHud(prefix + pct + "% (" + idx + "/" + totalFrames + ")");
        if (idx < totalFrames) {
          after(0.015, stepChunk);
        } else {
          isAnalyzing = false;
          updateControlBarState();
          const data = {
            version: VERSION,
            fps: fps,
            duration: durationSec,
            cols: cols,
            rows: rows,
            portraitMode: portraitTag,
            landscapeConverted: willConvertPortrait,
            frames: frames
          };
          writeTextFile(cachePath, JSON.stringify(data));
          if (autoPlayAfter) {
            showHud(willConvertPortrait ? "縦変換＆解析完了！再生開始" : "解析完了！再生開始");
            after(0.8, hideHud);
            beginPlayback(data);
          } else {
            showHud(willConvertPortrait ? "縦変換＆解析完了！▶ 再生 でスタートできます" : "解析完了！▶ 再生 でスタートできます");
            after(2.8, hideHud);
          }
        }
      }
      after(0.05, stepChunk);
    } catch (e) {
      isAnalyzing = false;
      updateControlBarState();
      safeLog("analysis error:", e);
      showHud("解析エラーが発生しました");
      after(2.0, hideHud);
    }
  }

  function resolveHomeHost() {
    const hosts = views("SBHomeScreenWindow");
    return (hosts && hosts.length > 0) ? hosts[0] : (views("SBRootFolderView")[0] || null);
  }

  function startAnalyzeOnly() {
    if (isPlayingShow) stopShow(true);
    const videoPath = resolveVideoPath();
    if (!videoPath) {
      showHud("動画が未選択です！「📁 動画」から選んでください");
      after(2.8, hideHud);
      return;
    }
    const hostView = resolveHomeHost();
    showBounds = (hostView && hostView.bounds) ? hostView.bounds() : getScreenBounds(findActiveScene());
    const palette = extractPaletteInPlace(showBounds);
    if (palette.length === 0) {
      showHud("ホーム画面を表示してから「🔍 解析」を押してください");
      after(2.5, hideHud);
      return;
    }
    runVideoAnalysis(videoPath, palette, hostView, false, true);
  }

  function startShow() {
    if (isPlayingShow) return;
    const videoPath = resolveVideoPath();
    if (!videoPath) {
      showHud("動画が未選択です！「📁 動画」から選んでください");
      after(2.8, hideHud);
      return;
    }
    const hostView = resolveHomeHost();
    if (!hostView) {
      showHud("ホーム画面に戻ってから「▶ 再生」を押してください");
      after(2.5, hideHud);
      return;
    }
    showBounds = hostView.bounds ? hostView.bounds() : getScreenBounds(findActiveScene());
    const palette = extractPaletteInPlace(showBounds);
    if (palette.length === 0) {
      showHud("ホーム画面のアイコンが見つかりません");
      after(2.2, hideHud);
      return;
    }
    runVideoAnalysis(videoPath, palette, hostView, true, false);
  }

  // =========================================================================
  // 6. Bootstrap
  // =========================================================================

  function bootstrap() {
    try {
      safeLog("JinColorIcons v" + VERSION + " loading on", device.model, "iOS", device.system);
      ensureAVLoaded();
      reloadConfig();
      lastPlayToggle = cfg.playToggle;
      lastPickToggle = cfg.pickVideo;
      lastAnalyzeToggle = cfg.analyzeNow;
      lastClearCacheToggle = cfg.clearCache;
      safeLog("folder:", discoverDir());
      after(0.4, function () { ensureControlBar(); });

      onPrefs(function () {
        try {
          reloadConfig();
          ensureControlBar();
          if (cfg.clearCache !== lastClearCacheToggle) {
            lastClearCacheToggle = cfg.clearCache;
            clearAllCaches();
            showHud("解析キャッシュを削除しました");
            after(1.8, hideHud);
          }
          if (cfg.pickVideo !== lastPickToggle) {
            lastPickToggle = cfg.pickVideo;
            openDocumentPicker();
            return;
          }
          if (cfg.analyzeNow !== lastAnalyzeToggle) {
            lastAnalyzeToggle = cfg.analyzeNow;
            startAnalyzeOnly();
            return;
          }
          if (cfg.playToggle !== lastPlayToggle) {
            lastPlayToggle = cfg.playToggle;
            if (isPlayingShow) stopShow(true);
            else startShow();
          }
        } catch (e) {
          safeLog("onPrefs error:", e);
        }
      });

      onSwitch(function (on) {
        try {
          isActive = !!on;
          reloadConfig();
          if (!isActive) stopShow(true);
          ensureControlBar();
        } catch (_) {}
      });

      safeLog("JinColorIcons v" + VERSION + " ready");
    } catch (e) {
      safeLog("bootstrap error:", e);
    }
  }

  try { bootstrap(); } catch (e) { safeLog("fatal:", e); }
})();
