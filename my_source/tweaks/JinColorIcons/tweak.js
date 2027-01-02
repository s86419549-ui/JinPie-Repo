// JinColorIcons v1.0.0 - Full-Color Video via Real SBIconView Movement & Dual-Icon Translucent Blending.
// Strict visual rule: ZERO solid-color layers, ZERO color overlays, ZERO tint filters.
// Every single frame is composed exclusively from real app icons (SBIconView) and their snapshot clones,
// matched by representative RGB color + analytical optimal alpha blending of a second different app icon.

(function () {
  "use strict";

  const VERSION = "1.0.0";
  const TAG_STAGE = 4990301;
  const TAG_HUD = 4990302;
  const TAG_PICKER_WIN = 4990303;
  const WIN_LEVEL_PICKER = 10000065.0;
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
  let cfg = null;
  let lastPlayToggle = false;
  let lastPickToggle = false;
  let lastClearCacheToggle = false;

  function reloadConfig() {
    cfg = {
      enabled: isActive && parseBool(getPref("enabled", true), true),
      playToggle: parseBool(getPref("playToggle", false), false),
      pickVideo: parseBool(getPref("pickVideo", false), false),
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

  function showHud(text) {
    try {
      const UIWindow = getCls("UIWindow");
      const UILabel = getCls("UILabel");
      const UIColor = getCls("UIColor");
      const UIFont = getCls("UIFont");
      if (!UIWindow || !UILabel) return;
      const scene = findActiveScene();
      const b = getScreenBounds(scene);
      if (!hudWin) {
        hudWin = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_([0, 0, b[2], 96]);
        hudWin.setTag_(TAG_HUD);
        hudWin.setWindowLevel_(WIN_LEVEL_PICKER - 10);
        hudWin.setUserInteractionEnabled_(false);
        hudWin.setBackgroundColor_(UIColor.clearColor());
        whenGone(hudWin, "setHidden:", 1);

        hudLabel = UILabel.alloc().initWithFrame_([24, 54, b[2] - 48, 34]);
        hudLabel.setTextAlignment_(1);
        hudLabel.setTextColor_(UIColor.whiteColor());
        hudLabel.setBackgroundColor_(UIColor.colorWithWhite_alpha_(0.0, 0.78));
        hudLabel.setFont_(UIFont.boldSystemFontOfSize_(13));
        hudLabel.setClipsToBounds_(true);
        hudLabel.layer().setCornerRadius_(12);
        hudWin.addSubview_(hudLabel);
      }
      hudWin.setFrame_([0, 0, b[2], 100]);
      hudLabel.setText_(String(text));
      hudWin.setHidden_(false);
    } catch (_) {}
  }

  function hideHud() {
    try { if (hudWin) hudWin.setHidden_(true); } catch (_) {}
  }

  let pickerHostVC = null;
        activePickerVC = null;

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
        showHud("JinColorIcons: 動画を設定しました (video" + ext + ")");
        after(2.2, hideHud);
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

  let activePickerVC = null;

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

  function averageRGBFromCGImage(cgImgRef) {
    const tools = typeof globalThis !== "undefined" && globalThis.__jinsb && globalThis.__jinsb.tools;
    if (!tools || typeof tools.C !== "function" || !cgImgRef) return null;
    const cgPtr = (typeof cgImgRef === "bigint") ? cgImgRef : (tools.unwrap ? tools.unwrap(cgImgRef) : cgImgRef);
    if (!cgPtr) return null;

    let cfDataPtr = 0n;
    try {
      const w = Number(tools.C("CGImageGetWidth", cgPtr));
      const h = Number(tools.C("CGImageGetHeight", cgPtr));
      const bpr = Number(tools.C("CGImageGetBytesPerRow", cgPtr));
      const bpp = Math.max(1, Number(tools.C("CGImageGetBitsPerPixel", cgPtr)) >> 3);
      if (w <= 0 || h <= 0 || bpr <= 0) return null;

      const prov = tools.C("CGImageGetDataProvider", cgPtr);
      if (!prov) return null;
      cfDataPtr = tools.C("CGDataProviderCopyData", prov);
      if (!cfDataPtr) return null;

      const nsData = tools.wrap(tools.nativeAt(cfDataPtr));
      const bytes = decodeBase64ToBytes(String(nsData.base64EncodedStringWithOptions_(0)));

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
          sr += bytes[idx];
          sg += bytes[idx + 1];
          sb += bytes[idx + 2];
          cnt++;
        }
      }
      if (cnt === 0) return null;
      return [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
    } catch (_) {
      return null;
    } finally {
      try { if (cfDataPtr) tools.C("CFRelease", cfDataPtr); } catch (_) {}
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

  // Sample a video frame CGImage into a cols x rows grid of (baseIdx, overlayIdx, alpha100) triples.
  function analyzeFrameCGImage(cgImgRef, cols, rows, palette, allowDual) {
    const tools = typeof globalThis !== "undefined" && globalThis.__jinsb && globalThis.__jinsb.tools;
    if (!tools || typeof tools.C !== "function" || !cgImgRef) return null;
    const cgPtr = (typeof cgImgRef === "bigint") ? cgImgRef : (tools.unwrap ? tools.unwrap(cgImgRef) : cgImgRef);
    if (!cgPtr) return null;

    let cfDataPtr = 0n;
    try {
      const w = Number(tools.C("CGImageGetWidth", cgPtr));
      const h = Number(tools.C("CGImageGetHeight", cgPtr));
      const bpr = Number(tools.C("CGImageGetBytesPerRow", cgPtr));
      const bpp = Math.max(1, Number(tools.C("CGImageGetBitsPerPixel", cgPtr)) >> 3);
      if (w <= 0 || h <= 0 || bpr <= 0) return null;

      const prov = tools.C("CGImageGetDataProvider", cgPtr);
      if (!prov) return null;
      cfDataPtr = tools.C("CGDataProviderCopyData", prov);
      if (!cfDataPtr) return null;

      const nsData = tools.wrap(tools.nativeAt(cfDataPtr));
      const bytes = decodeBase64ToBytes(String(nsData.base64EncodedStringWithOptions_(0)));

      const out = new Array(cols * rows * 3);
      let k = 0;
      for (let gy = 0; gy < rows; gy++) {
        const py = Math.min(h - 1, Math.floor((gy + 0.5) * h / rows));
        const rowOff = py * bpr;
        for (let gx = 0; gx < cols; gx++) {
          const px = Math.min(w - 1, Math.floor((gx + 0.5) * w / cols));
          const idx = rowOff + px * bpp;
          const r = idx < bytes.length ? bytes[idx] : 0;
          const g = (idx + 1) < bytes.length ? bytes[idx + 1] : 0;
          const b = (idx + 2) < bytes.length ? bytes[idx + 2] : 0;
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
      try { if (cfDataPtr) tools.C("CFRelease", cfDataPtr); } catch (_) {}
      try { tools.C("CGImageRelease", cgPtr); } catch (_) {}
    }
  }

  // =========================================================================
  // 5. Real SBIconView Palette & Mosaic Canvas + Audio-Synced Display Loop
  // =========================================================================

  let analysisToken = 0;
  let isPlayingShow = false;
  let stageView = null;
  let realIconRecords = []; // { view, origParent, origCenter, origTransform, origAlpha, rgb }
  let tilePools = [];       // per palette index: array of reusable { view, isReal, curX, curY, curRot, inUse }
  let overlayPools = [];    // per palette index: array of reusable translucent clone { view, inUse }
  let audioPlayer = null;
  let displayLink = null;
  let displayLinkTarget = null;
  let displayLinkCls = null;
  let fallbackTimerStop = null;
  let currentData = null;
  let showBounds = [0, 0, 393, 852];
  let showStartWallMs = 0;
  let lastRenderedFrameIdx = -1;

  function collectRealIconsAndPalette(hostView, bounds) {
    const UIView = getCls("UIView");
    const UIColor = getCls("UIColor");
    const stage = UIView.alloc().initWithFrame_(bounds);
    stage.setTag_(TAG_STAGE);
    stage.setUserInteractionEnabled_(false);
    stage.setClipsToBounds_(true);
    stage.setBackgroundColor_(UIColor.clearColor());
    hostView.addSubview_(stage);
    whenGone(stage, "setHidden:", 1);

    const iconViews = views("SBIconView");
    const records = [];
    const seen = new Set();

    for (let i = 0; i < iconViews.length; i++) {
      const iv = iconViews[i];
      if (!iv || seen.has(iv)) continue;
      seen.add(iv);
      try {
        if (iv.isHidden && iv.isHidden()) continue;
        const sup = iv.superview ? iv.superview() : null;
        if (!sup) continue;
        const b = iv.bounds ? iv.bounds() : null;
        if (!b || b[2] < 36 || b[3] < 36 || b[2] > 140) continue;

        const origCenter = iv.center();
        const origTransform = iv.transform ? iv.transform() : [1, 0, 0, 1, 0, 0];
        const origAlpha = iv.alpha ? Number(iv.alpha()) : 1.0;
        const rgb = extractIconRepresentativeRGB(iv, records.length);

        let stageCenter = origCenter;
        try { stageCenter = sup.convertPoint_toView_(origCenter, stage); } catch (_) {}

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
          iconWidth: Number(b[2]) || 60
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

    safeLog("collected real icons for color palette:", records.length);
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
    } catch (e) {
      safeLog("render error:", e);
    }
  }

  function startDisplayLoop() {
    stopDisplayLoop();
    try {
      const CADisplayLink = getCls("CADisplayLink");
      const NSRunLoop = getCls("NSRunLoop");
      if (CADisplayLink && NSRunLoop && typeof newClass === "function") {
        if (!displayLinkCls) {
          displayLinkCls = newClass("JinColorIconsDisplayLink", "NSObject", {
            "onTick:": ["v@:@", function () { renderMosaicFrame(); }]
          });
        }
        if (!displayLinkTarget && displayLinkCls) displayLinkTarget = displayLinkCls.alloc().init();
        if (displayLinkTarget) {
          const dl = CADisplayLink.displayLinkWithTarget_selector_(displayLinkTarget, "onTick:");
          if (dl) {
            try { if (dl.setPreferredFramesPerSecond_) dl.setPreferredFramesPerSecond_(30); } catch (_) {}
            dl.addToRunLoop_forMode_(NSRunLoop.mainRunLoop(), "kCFRunLoopCommonModes");
            displayLink = dl;
            return;
          }
        }
      }
    } catch (_) {}
    fallbackTimerStop = every(0.033, renderMosaicFrame);
  }

  function stopDisplayLoop() {
    try { if (displayLink) displayLink.invalidate(); } catch (_) {}
    displayLink = null;
    try { if (typeof fallbackTimerStop === "function") fallbackTimerStop(); } catch (_) {}
    fallbackTimerStop = null;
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
    hideHud();
    if (!isPlayingShow && realIconRecords.length === 0) return;
    isPlayingShow = false;
    lastRenderedFrameIdx = -1;
    stopDisplayLoop();
    stopSyncedAudio();
    currentData = null;
    animateReturnToGrid(!!animateReturn);
  }

  function analyzeAndPlay(videoPath, hostView) {
    const palette = realIconRecords.map(function (r) { return r.rgb; });
    const cols = cfg.gridCols;
    const rows = cfg.gridRows;
    const fps = cfg.analysisFps;
    const baseName = String(videoPath).split("/").pop().replace(/[^A-Za-z0-9._-]/g, "_");
    const cachePath = discoverDir() + "/cache/" + baseName + "_" + cols + "x" + rows + "_" + fps + "_" + palette.length + "_" + (cfg.dualBlend ? "D" : "S") + ".json";

    function beginPlayback(data) {
      if (!cfg.enabled) { stopShow(false); return; }
      currentData = data;
      isPlayingShow = true;
      lastRenderedFrameIdx = -1;
      showStartWallMs = Date.now();
      startSyncedAudio(videoPath);
      startDisplayLoop();
      safeLog("full-color icon playback started! frames=" + data.frames.length + " grid=" + cols + "x" + rows);
    }

    const cached = readTextFile(cachePath);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.frames && parsed.frames.length > 0) {
          safeLog("cache hit:", parsed.frames.length, "frames");
          beginPlayback(parsed);
          return;
        }
      } catch (_) {}
    }

    if (!ensureAVLoaded()) {
      showHud("JinColorIcons: AVFoundation unavailable");
      after(2.0, hideHud);
      stopShow(false);
      return;
    }

    const token = ++analysisToken;
    try {
      const NSURL = getCls("NSURL");
      const AVURLAsset = getCls("AVURLAsset");
      const AVAssetImageGenerator = getCls("AVAssetImageGenerator");
      const asset = AVURLAsset.URLAssetWithURL_options_(NSURL.fileURLWithPath_(videoPath), null);
      const durStruct = asset.duration();
      const durationSec = (durStruct && durStruct[1] > 0) ? (Number(durStruct[0]) / Number(durStruct[1])) : 0;
      if (!isFinite(durationSec) || durationSec <= 0.1) {
        showHud("JinColorIcons: invalid video");
        after(2.0, hideHud);
        stopShow(false);
        return;
      }

      const totalFrames = Math.min(3600, Math.max(1, Math.floor(durationSec * fps)));
      const gen = AVAssetImageGenerator.assetImageGeneratorWithAsset_(asset);
      gen.setAppliesPreferredTrackTransform_(true);
      gen.setMaximumSize_([cols * 2, rows * 2]);
      try {
        gen.setRequestedTimeToleranceBefore_([0, 1000, 1, 0]);
        gen.setRequestedTimeToleranceAfter_([0, 1000, 1, 0]);
      } catch (_) {}

      const frames = [];
      let idx = 0;
      showHud("JinColorIcons: フルカラー解析中 0% (0/" + totalFrames + ")");

      function stepChunk() {
        if (token !== analysisToken) { hideHud(); return; }
        const end = Math.min(totalFrames, idx + 3);
        for (; idx < end; idx++) {
          const ms = Math.round((idx / fps) * 1000);
          let arr = null;
          try {
            const cgImg = gen.copyCGImageAtTime_actualTime_error_([ms, 1000, 1, 0], null, null);
            if (cgImg) arr = analyzeFrameCGImage(cgImg, cols, rows, palette, cfg.dualBlend);
          } catch (_) {}
          frames.push(arr || new Array(cols * rows * 3).fill(0));
        }
        const pct = Math.round((idx / totalFrames) * 100);
        showHud("JinColorIcons: フルカラー解析中 " + pct + "% (" + idx + "/" + totalFrames + ")");
        if (idx < totalFrames) {
          after(0.015, stepChunk);
        } else {
          const data = { version: VERSION, fps: fps, duration: durationSec, cols: cols, rows: rows, frames: frames };
          writeTextFile(cachePath, JSON.stringify(data));
          showHud("JinColorIcons: 解析完了！再生開始");
          after(0.5, hideHud);
          beginPlayback(data);
        }
      }
      after(0.05, stepChunk);
    } catch (e) {
      safeLog("analysis error:", e);
      stopShow(false);
    }
  }

  function startShow() {
    if (isPlayingShow) return;
    const videoPath = resolveVideoPath();
    if (!videoPath) {
      showHud("JinColorIcons: 動画が見つかりません（設定で選択してください）");
      after(2.5, hideHud);
      return;
    }
    const hosts = views("SBHomeScreenWindow");
    const hostView = (hosts && hosts.length > 0) ? hosts[0] : (views("SBRootFolderView")[0] || null);
    if (!hostView) {
      showHud("JinColorIcons: ホーム画面で再生してください");
      after(2.0, hideHud);
      return;
    }
    showBounds = hostView.bounds ? hostView.bounds() : getScreenBounds(findActiveScene());
    if (!collectRealIconsAndPalette(hostView, showBounds)) {
      showHud("JinColorIcons: アプリアイコンが見つかりません");
      after(2.0, hideHud);
      return;
    }
    analyzeAndPlay(videoPath, hostView);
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
      lastClearCacheToggle = cfg.clearCache;
      safeLog("folder:", discoverDir());

      onPrefs(function () {
        try {
          reloadConfig();
          if (cfg.clearCache !== lastClearCacheToggle) {
            lastClearCacheToggle = cfg.clearCache;
            clearAllCaches();
          }
          if (cfg.pickVideo !== lastPickToggle) {
            lastPickToggle = cfg.pickVideo;
            openDocumentPicker();
            return;
          }
          if (cfg.playToggle !== lastPlayToggle) {
            lastPlayToggle = cfg.playToggle;
            if (isPlayingShow) stopShow(true);
            else if (cfg.enabled) startShow();
          }
          if (!cfg.enabled && isPlayingShow) stopShow(true);
        } catch (e) {
          safeLog("onPrefs error:", e);
        }
      });

      onSwitch(function (on) {
        try {
          isActive = !!on;
          reloadConfig();
          if (!isActive) stopShow(true);
        } catch (_) {}
      });

      safeLog("JinColorIcons v" + VERSION + " ready");
    } catch (e) {
      safeLog("bootstrap error:", e);
    }
  }

  try { bootstrap(); } catch (e) { safeLog("fatal:", e); }
})();
