// JinBadApple v1.0.0 - Real SBIconView Physics Silhouette Engine for iOS 27 JinSB.
// - Collects real SpringBoard app icons (SBIconView) across pages + auto-clones lightweight snapshots for high density.
// - On-device video analysis via AVURLAsset + AVAssetImageGenerator + CoreGraphics (CGDataProviderCopyData),
//   with chunked non-blocking progress HUD and JSON frame cache under Documents/JinBadApple/cache/.
// - CADisplayLink (60Hz) + AVPlayer BGM master-clock synchronization with smooth frame interpolation & spin.
// - Smooth spring-like return-to-grid animation when playback finishes or is stopped.

(function () {
  "use strict";

  const VERSION = "1.0.0";
  const TAG_STAGE = 4980201;
  const TAG_HUD = 4980202;
  const TAG_PICKER_WIN = 4980203;
  const WIN_LEVEL_PICKER = 10000060.0;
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
      log("[JinBadApple] " + a.join(" "));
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
    let o = 0;
    let acc = 0;
    let bits = 0;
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
      videoFile: String(getPref("videoFile", "badapple.mp4")).trim(),
      iconCount: Math.round(parseNum(getPref("iconCount", 96), 96, 32, 180)),
      iconScale: parseNum(getPref("iconScale", 0.42), 0.42, 0.20, 0.85),
      analysisFps: Math.round(parseNum(getPref("analysisFps", 12), 12, 6, 24)),
      threshold: Math.round(parseNum(getPref("threshold", 128), 128, 32, 224)),
      invertSilhouette: parseBool(getPref("invertSilhouette", false), false),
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
      if (d && String(d).indexOf("/") === 0) cachedDir = String(d).replace(/\/$/, "") + "/JinBadApple";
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
                cachedDir = p.replace(/\/$/, "") + "/Documents/JinBadApple";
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
        if (fm) {
          fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(cachedDir + "/cache", true, null, null);
        }
      } catch (_) {}
    }
    return cachedDir || "/var/mobile/Media/JinBadApple";
  }

  function resolveVideoPath() {
    const raw = String((cfg && cfg.videoFile) || "badapple.mp4").trim();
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
          if (fn.toLowerCase() === rawLower || fn.toLowerCase().replace(VIDEO_EXT_RE, "") === rawStem) {
            return full;
          }
        }
        if (firstVideo) return firstVideo;
      }
    } catch (_) {}
    return null;
  }

  function cacheFilePathFor(videoPath) {
    const baseName = String(videoPath).split("/").pop().replace(/[^A-Za-z0-9._-]/g, "_");
    return discoverDir() + "/cache/" + baseName + "_" + cfg.iconCount + "_" + cfg.analysisFps + "_" + cfg.threshold + "_" + (cfg.invertSilhouette ? "W" : "B") + ".json";
  }

  function writeTextFile(path, str) {
    try {
      const NSString = getCls("NSString");
      if (!NSString) return false;
      const ns = NSString.stringWithString_(str);
      return !!(ns && ns.writeToFile_atomically_encoding_error_(path, true, 4, null));
    } catch (_) {
      return false;
    }
  }

  function readTextFile(path) {
    try {
      const fm = getFM();
      if (!fm || !fm.fileExistsAtPath_(path)) return null;
      const NSString = getCls("NSString");
      if (!NSString) return null;
      const ns = NSString.stringWithContentsOfFile_encoding_error_(path, 4, null);
      return ns ? String(ns) : null;
    } catch (_) {
      return null;
    }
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
  // 2. Native UIDocumentPickerViewController (Files App Video Selector)
  // =========================================================================

  let pickerWin = null;
  let pickerHostVC = null;
        activePickerVC = null;
  let pickerDelegate = null;
  let pickerDelegateCls = null;
  let pickerOpen = false;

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

  function savePickedVideo(srcPath) {
    const fm = getFM();
    const dir = discoverDir();
    if (!fm || !srcPath || !dir) return false;
    try { fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(dir, true, null, null); } catch (_) {}
    const m = String(srcPath).match(VIDEO_EXT_RE);
    const ext = m ? ("." + m[1].toLowerCase()) : ".mp4";
    const dest = dir + "/badapple" + ext;
    const olds = [".mp4", ".mov", ".m4v", ".qt", ".MP4", ".MOV", ".M4V"];
    for (let i = 0; i < olds.length; i++) {
      const op = dir + "/badapple" + olds[i];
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
        showHud("JinBadApple: 動画を設定しました (badapple" + ext + ")");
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
        pickerDelegateCls = newClass("JinBadAppleDocPickerDelegate", "NSObject", {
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
  // 3. Progress HUD (Shown during On-Device Video Analysis)
  // =========================================================================

  let hudWin = null;
  let hudLabel = null;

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

  // =========================================================================
  // 4. On-Device Video Analyzer (AVAssetImageGenerator + CoreGraphics)
  // =========================================================================

  let analysisToken = 0;

  function samplePointsFromCGImage(cgImgRef, targetCount, threshold, invert) {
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

      const provPtr = tools.C("CGImageGetDataProvider", cgPtr);
      if (!provPtr) return null;
      cfDataPtr = tools.C("CGDataProviderCopyData", provPtr);
      if (!cfDataPtr) return null;

      const nsData = tools.wrap(tools.nativeAt(cfDataPtr));
      const b64 = String(nsData.base64EncodedStringWithOptions_(0));
      const bytes = decodeBase64ToBytes(b64);

      const hits = [];
      for (let y = 0; y < h; y++) {
        const rowOff = y * bpr;
        for (let x = 0; x < w; x++) {
          const idx = rowOff + x * bpp;
          if (idx + 2 >= bytes.length) continue;
          const luma = (bytes[idx] * 77 + bytes[idx + 1] * 150 + bytes[idx + 2] * 29) >> 8;
          const isMatch = invert ? (luma >= threshold) : (luma <= threshold);
          if (isMatch) {
            hits.push([Math.round((x + 0.5) * 1000 / w), Math.round((y + 0.5) * 1000 / h)]);
          }
        }
      }

      if (hits.length === 0) return [];
      if (hits.length <= targetCount) return hits;

      // Stratified deterministic uniform sampling across silhouette pixels.
      const out = [];
      const step = hits.length / targetCount;
      for (let i = 0; i < targetCount; i++) {
        out.push(hits[Math.floor(i * step)]);
      }
      return out;
    } catch (e) {
      safeLog("CGImage sample error:", e);
      return null;
    } finally {
      try { if (cfDataPtr) tools.C("CFRelease", cfDataPtr); } catch (_) {}
      try { tools.C("CGImageRelease", cgPtr); } catch (_) {}
    }
  }

  // Reorder new frame points to minimize travel distance from previous frame (smooth icon trajectories).
  function matchPointsToPrev(prevPts, nextPts, count) {
    const out = new Array(count * 2);
    const activeCount = Math.min(count, nextPts.length);
    const used = new Uint8Array(activeCount);

    for (let i = 0; i < count; i++) {
      if (i >= activeCount) {
        // Park surplus icons neatly along bottom edge (flagged with -1).
        out[i * 2] = -1;
        out[i * 2 + 1] = -1;
        continue;
      }
      const px = prevPts ? prevPts[i * 2] : 500;
      const py = prevPts ? prevPts[i * 2 + 1] : 500;
      let bestJ = -1;
      let bestD = 1e12;
      for (let j = 0; j < activeCount; j++) {
        if (used[j]) continue;
        const dx = nextPts[j][0] - px;
        const dy = nextPts[j][1] - py;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          bestJ = j;
          if (d < 400) break;
        }
      }
      if (bestJ >= 0) {
        used[bestJ] = 1;
        out[i * 2] = nextPts[bestJ][0];
        out[i * 2 + 1] = nextPts[bestJ][1];
      } else {
        out[i * 2] = -1;
        out[i * 2 + 1] = -1;
      }
    }
    return out;
  }

  function analyzeOrLoadVideo(videoPath, onReady) {
    const cachePath = cacheFilePathFor(videoPath);
    const cachedText = readTextFile(cachePath);
    if (cachedText) {
      try {
        const parsed = JSON.parse(cachedText);
        if (parsed && parsed.frames && parsed.frames.length > 0) {
          safeLog("loaded cached frames:", parsed.frames.length, "fps:", parsed.fps);
          onReady(parsed);
          return;
        }
      } catch (_) {}
    }

    if (!ensureAVLoaded()) {
      showHud("JinBadApple: AVFoundation unavailable");
      after(2.0, hideHud);
      return;
    }

    const token = ++analysisToken;
    try {
      const NSURL = getCls("NSURL");
      const AVURLAsset = getCls("AVURLAsset");
      const AVAssetImageGenerator = getCls("AVAssetImageGenerator");
      const url = NSURL.fileURLWithPath_(videoPath);
      const asset = AVURLAsset.URLAssetWithURL_options_(url, null);
      const durStruct = asset.duration();
      const durationSec = (durStruct && durStruct[1] > 0) ? (Number(durStruct[0]) / Number(durStruct[1])) : 0;
      if (!isFinite(durationSec) || durationSec <= 0.1) {
        showHud("JinBadApple: invalid video duration");
        after(2.0, hideHud);
        return;
      }

      const fps = cfg.analysisFps;
      const totalFrames = Math.min(4800, Math.max(1, Math.floor(durationSec * fps)));
      const gen = AVAssetImageGenerator.assetImageGeneratorWithAsset_(asset);
      gen.setAppliesPreferredTrackTransform_(true);
      gen.setMaximumSize_([40, 40]);
      try {
        gen.setRequestedTimeToleranceBefore_([0, 1000, 1, 0]);
        gen.setRequestedTimeToleranceAfter_([0, 1000, 1, 0]);
      } catch (_) {}

      const frames = [];
      let prevFlat = null;
      let idx = 0;

      safeLog("analyzing on-device:", videoPath, "duration=" + durationSec.toFixed(1) + "s frames=" + totalFrames);
      showHud("JinBadApple: 解析中 0% (0/" + totalFrames + ")");

      function stepChunk() {
        if (token !== analysisToken) {
          hideHud();
          return;
        }
        const chunkEnd = Math.min(totalFrames, idx + 4);
        for (; idx < chunkEnd; idx++) {
          const ms = Math.round((idx / fps) * 1000);
          let pts = [];
          try {
            const cgImg = gen.copyCGImageAtTime_actualTime_error_([ms, 1000, 1, 0], null, null);
            if (cgImg) {
              const sampled = samplePointsFromCGImage(cgImg, cfg.iconCount, cfg.threshold, cfg.invertSilhouette);
              if (sampled) pts = sampled;
            }
          } catch (_) {}
          const flat = matchPointsToPrev(prevFlat, pts, cfg.iconCount);
          frames.push(flat);
          prevFlat = flat;
        }

        const pct = Math.round((idx / totalFrames) * 100);
        showHud("JinBadApple: 解析中 " + pct + "% (" + idx + "/" + totalFrames + ")");

        if (idx < totalFrames) {
          after(0.012, stepChunk);
        } else {
          const data = {
            version: VERSION,
            fps: fps,
            duration: durationSec,
            iconCount: cfg.iconCount,
            frames: frames
          };
          writeTextFile(cachePath, JSON.stringify(data));
          showHud("JinBadApple: 解析完了！再生開始");
          after(0.6, hideHud);
          onReady(data);
        }
      }

      after(0.05, stepChunk);
    } catch (e) {
      safeLog("analysis error:", e);
      showHud("JinBadApple: 解析エラー");
      after(2.0, hideHud);
    }
  }

  // =========================================================================
  // 5. Real SBIconView Collector, Snapshot Cloner & CADisplayLink Renderer
  // =========================================================================

  let isPlayingShow = false;
  let stageView = null;
  let stageHost = null;
  let actors = []; // { view, isReal, origParent, origCenter, origTransform, origAlpha, curX, curY, curScale, curRot }
  let audioPlayer = null;
  let displayLink = null;
  let displayLinkTarget = null;
  let displayLinkCls = null;
  let fallbackTimerStop = null;
  let currentData = null;
  let showBounds = [0, 0, 393, 852];
  let showStartWallMs = 0;

  function collectIconActors(hostView, bounds) {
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
    const reals = [];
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

        // Convert icon center into stage coordinate space so icons launch seamlessly from their grid spot!
        let stageCenter = origCenter;
        try {
          stageCenter = sup.convertPoint_toView_(origCenter, stage);
        } catch (_) {}

        iv.removeFromSuperview();
        stage.addSubview_(iv);
        iv.setCenter_(stageCenter);

        reals.push({
          view: iv,
          isReal: true,
          origParent: sup,
          origCenter: origCenter,
          origTransform: origTransform,
          origAlpha: origAlpha,
          curX: Number(stageCenter[0]),
          curY: Number(stageCenter[1]),
          curScale: 1.0,
          curRot: 0.0
        });
      } catch (_) {}
    }

    const list = reals.slice();
    const targetN = cfg.iconCount;

    // Clone lightweight snapshots from real SBIconViews when more density is requested.
    if (reals.length > 0 && list.length < targetN) {
      let rIdx = 0;
      while (list.length < targetN) {
        const src = reals[rIdx % reals.length];
        rIdx++;
        try {
          const snap = src.view.snapshotViewAfterScreenUpdates_(false);
          if (!snap) break;
          snap.setUserInteractionEnabled_(false);
          snap.setCenter_([src.curX, src.curY]);
          snap.setAlpha_(0.0);
          stage.addSubview_(snap);
          list.push({
            view: snap,
            isReal: false,
            origParent: null,
            origCenter: [src.curX, src.curY],
            origTransform: [1, 0, 0, 1, 0, 0],
            origAlpha: 1.0,
            curX: src.curX,
            curY: src.curY,
            curScale: 0.2,
            curRot: 0.0
          });
        } catch (_) {
          break;
        }
      }
    }

    stageView = stage;
    stageHost = hostView;
    actors = list;
    safeLog("collected actors: real=" + reals.length + " clones=" + (list.length - reals.length));
    return list.length > 0;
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
    } catch (e) {
      safeLog("audio start error:", e);
    }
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

  function renderFrameStep() {
    if (!isPlayingShow || !currentData || actors.length === 0) return;
    try {
      const t = getMasterPlaybackTimeSec();
      if (t >= currentData.duration - 0.05) {
        stopShow(true);
        return;
      }

      const fFloat = t * currentData.fps;
      const f0 = Math.min(currentData.frames.length - 1, Math.max(0, Math.floor(fFloat)));
      const f1 = Math.min(currentData.frames.length - 1, f0 + 1);
      const frac = fFloat - f0;

      const arr0 = currentData.frames[f0];
      const arr1 = currentData.frames[f1];

      const sw = showBounds[2];
      const sh = showBounds[3];
      // Fit video nicely in the center area of the Home Screen.
      const padX = 12;
      const padTop = 90;
      const padBot = 110;
      const drawW = sw - padX * 2;
      const drawH = sh - padTop - padBot;
      const targetScale = cfg.iconScale;
      const doRot = cfg.enableRotation;

      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const x0 = arr0[i * 2];
        const y0 = arr0[i * 2 + 1];
        const x1 = arr1[i * 2];
        const y1 = arr1[i * 2 + 1];

        let tx, ty, tScale, tAlpha;
        if (x0 >= 0 && x1 >= 0) {
          const nx = x0 + (x1 - x0) * frac;
          const ny = y0 + (y1 - y0) * frac;
          tx = padX + (nx / 1000.0) * drawW;
          ty = padTop + (ny / 1000.0) * drawH;
          tScale = targetScale;
          tAlpha = 1.0;
        } else if (x0 >= 0) {
          tx = padX + (x0 / 1000.0) * drawW;
          ty = padTop + (y0 / 1000.0) * drawH;
          tScale = targetScale;
          tAlpha = 1.0;
        } else {
          // Surplus icon smoothly parks near bottom border.
          tx = padX + ((i % 12) / 11.0) * drawW;
          ty = sh - 42;
          tScale = 0.14;
          tAlpha = a.isReal ? 0.25 : 0.0;
        }

        const dx = tx - a.curX;
        const dy = ty - a.curY;
        a.curX += dx * 0.42;
        a.curY += dy * 0.42;
        a.curScale += (tScale - a.curScale) * 0.35;

        const targetRot = doRot ? Math.max(-0.45, Math.min(0.45, dx * 0.012)) : 0;
        a.curRot += (targetRot - a.curRot) * 0.30;

        const c = Math.cos(a.curRot) * a.curScale;
        const s = Math.sin(a.curRot) * a.curScale;
        a.view.setCenter_([a.curX, a.curY]);
        a.view.setTransform_([c, s, -s, c, 0, 0]);
        a.view.setAlpha_(tAlpha);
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
          displayLinkCls = newClass("JinBadAppleDisplayLink", "NSObject", {
            "onTick:": ["v@:@", function () { renderFrameStep(); }]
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
    } catch (e) {
      safeLog("CADisplayLink fallback:", e);
    }
    fallbackTimerStop = every(0.033, renderFrameStep);
  }

  function stopDisplayLoop() {
    try { if (displayLink) displayLink.invalidate(); } catch (_) {}
    displayLink = null;
    try { if (typeof fallbackTimerStop === "function") fallbackTimerStop(); } catch (_) {}
    fallbackTimerStop = null;
  }

  // Smooth spring-like return-to-grid animation for real SBIconViews!
  function animateReturnToGrid(animate) {
    const list = actors.slice();
    actors = [];
    const st = stageView;
    stageView = null;
    stageHost = null;

    if (list.length === 0) {
      try { if (st) st.removeFromSuperview(); } catch (_) {}
      return;
    }

    function finalizeRestore() {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        try {
          a.view.removeFromSuperview();
          if (a.isReal && a.origParent) {
            a.view.setTransform_(a.origTransform);
            a.view.setCenter_(a.origCenter);
            a.view.setAlpha_(a.origAlpha);
            a.origParent.addSubview_(a.view);
          }
        } catch (_) {}
      }
      try { if (st) st.removeFromSuperview(); } catch (_) {}
      safeLog("icons restored to original grid");
    }

    if (!animate) {
      finalizeRestore();
      return;
    }

    let step = 0;
    const totalSteps = 22;
    const startStates = list.map(function (a) {
      let targetPt = a.origCenter;
      try {
        if (a.isReal && a.origParent && st) {
          targetPt = a.origParent.convertPoint_toView_(a.origCenter, st);
        }
      } catch (_) {}
      return {
        sx: a.curX, sy: a.curY, ss: a.curScale, sr: a.curRot,
        tx: Number(targetPt[0]), ty: Number(targetPt[1])
      };
    });

    function animStep() {
      step++;
      const p = Math.min(1.0, step / totalSteps);
      // Smooth cubic ease-out with gentle spring overshoot
      const ease = 1 - Math.pow(1 - p, 3);
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const stInfo = startStates[i];
        try {
          if (a.isReal) {
            const nx = stInfo.sx + (stInfo.tx - stInfo.sx) * ease;
            const ny = stInfo.sy + (stInfo.ty - stInfo.sy) * ease;
            const ns = stInfo.ss + (1.0 - stInfo.ss) * ease;
            const nr = stInfo.sr * (1.0 - ease);
            const c = Math.cos(nr) * ns;
            const s = Math.sin(nr) * ns;
            a.view.setCenter_([nx, ny]);
            a.view.setTransform_([c, s, -s, c, 0, 0]);
            a.view.setAlpha_(a.origAlpha);
          } else {
            a.view.setAlpha_(Math.max(0, 1.0 - p * 2.0));
          }
        } catch (_) {}
      }
      if (step < totalSteps) {
        after(0.033, animStep);
      } else {
        finalizeRestore();
      }
    }
    animStep();
  }

  function stopShow(animateReturn) {
    analysisToken++;
    hideHud();
    if (!isPlayingShow && actors.length === 0) return;
    isPlayingShow = false;
    stopDisplayLoop();
    stopSyncedAudio();
    currentData = null;
    animateReturnToGrid(!!animateReturn);
  }

  function startShow() {
    if (isPlayingShow) return;
    const videoPath = resolveVideoPath();
    if (!videoPath) {
      showHud("JinBadApple: 動画が見つかりません（設定で選択してください）");
      after(2.8, hideHud);
      safeLog("no video found in", discoverDir());
      return;
    }

    const hosts = views("SBHomeScreenWindow");
    const hostView = (hosts && hosts.length > 0) ? hosts[0] : (views("SBRootFolderView")[0] || null);
    if (!hostView) {
      showHud("JinBadApple: ホーム画面で再生してください");
      after(2.2, hideHud);
      return;
    }

    showBounds = hostView.bounds ? hostView.bounds() : getScreenBounds(findActiveScene());
    analyzeOrLoadVideo(videoPath, function (data) {
      if (!cfg.enabled) return;
      if (!collectIconActors(hostView, showBounds)) {
        showHud("JinBadApple: アプリアイコン(SBIconView)が見つかりません");
        after(2.2, hideHud);
        return;
      }
      currentData = data;
      isPlayingShow = true;
      showStartWallMs = Date.now();
      startSyncedAudio(videoPath);
      startDisplayLoop();
      safeLog("playback started! frames=" + data.frames.length + " actors=" + actors.length);
    });
  }

  // =========================================================================
  // 6. Bootstrap
  // =========================================================================

  function bootstrap() {
    try {
      safeLog("JinBadApple v" + VERSION + " loading on", device.model, "iOS", device.system);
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

      safeLog("JinBadApple v" + VERSION + " ready");
    } catch (e) {
      safeLog("bootstrap error:", e);
    }
  }

  try { bootstrap(); } catch (e) { safeLog("fatal:", e); }
})();
