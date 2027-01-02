// JinVideo v1.4.0 - High-Quality Hardware-Looping Live Video Wallpapers & Keyboard Videos with Audio for iOS 27 JinSB.
// Major Fixes & Quality Upgrades in v1.4.0:
//   - Strict multi-signal Home Screen vs App / Switcher / Control Center / Notification Center / Siri / Screen-Off
//     detection (unlockedEnvironmentMode, SBMainSwitcherControllerCoordinator, SBControlCenterController,
//     SBCoverSheetPresentationManager, SBHomeScreenWindow visibility, SBDeviceApplicationSceneView check)
//     so Home Screen video & audio NEVER keep playing outside the Home Screen.
//   - Clean AVAudioSession lifecycle: instant mute+volume=0 on pause, single-slot audio exclusivity,
//     auto-mute when music/video apps play audio (isOtherAudioPlaying), and NotifyOthersOnDeactivation when idle.
//   - Faster 0.25s responsive tick with dynamic bounds/rotation sync and subtle readability dim scrim on wallpapers.
//   - Per-slot native PHPickerViewController (+ UIImagePickerController fallback) triggered from JinSB Settings,
//     auto-pausing all audio while picking.

(function () {
  "use strict";

  const VERSION = "1.4.0";
  const TAG_HOME_VIEW = 4970101;
  const TAG_LOCK_VIEW = 4970102;
  const TAG_KB_WIN = 4970103;
  const TAG_PICKER_WIN = 4970104;
  const WIN_LEVEL_KB = 10000001.0;
  const WIN_LEVEL_PICKER = 10000050.0;
  const VIDEO_EXT_RE = /\.(mp4|mov|m4v|qt)$/i;

  const PICK_SWITCHES = [
    { key: "homePick", stem: "home", label: "Home Screen" },
    { key: "lockPick", stem: "lock", label: "Lock Screen" },
    { key: "kbRomajiPick", stem: "romaji", label: "Keyboard: 日本語ローマ字" },
    { key: "kbEnglishPick", stem: "english", label: "Keyboard: English(Japan)" },
    { key: "kbEmojiPick", stem: "emoji", label: "Keyboard: 絵文字" }
  ];

  // Cached ObjC classes & singletons.
  const C = {};
  function getCls(name) {
    if (!Object.prototype.hasOwnProperty.call(C, name) || !C[name]) {
      try {
        C[name] = cls(name) || null;
      } catch (_) {
        C[name] = null;
      }
    }
    return C[name];
  }

  let avFrameworksLoaded = false;
  let photosFrameworksLoaded = false;
  let cachedApp = null;
  let cachedFM = null;
  let cachedLockMgr = null;
  let cachedCoverSheetMgr = null;
  let cachedBacklight = null;
  let cachedControlCenter = null;
  let cachedSwitcherCoord = null;
  let cachedAssistantCtrl = null;
  let cachedPrefsDefaults = null;
  let cachedInputCtrl = null;
  let cachedDisplayId = null;
  let cachedJinsbVideoDir = null;

  function safeLog() {
    try {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
      log("[JinVideo] " + parts.join(" "));
    } catch (_) {}
  }

  function loadFrameworks(paths) {
    try {
      const NSBundle = getCls("NSBundle");
      if (!NSBundle) return;
      for (let i = 0; i < paths.length; i++) {
        try {
          const b = NSBundle.bundleWithPath_(paths[i]);
          if (b && (!b.isLoaded || !b.isLoaded())) {
            b.load();
          }
        } catch (_) {}
      }
    } catch (e) {
      safeLog("framework load error:", e);
    }
  }

  function ensureAVFrameworksLoaded() {
    if (avFrameworksLoaded && (getCls("AVQueuePlayer") || getCls("AVPlayer")) && getCls("AVPlayerLayer")) return true;
    loadFrameworks([
      "/System/Library/Frameworks/CoreMedia.framework",
      "/System/Library/Frameworks/AVFoundation.framework",
      "/System/Library/PrivateFrameworks/AVFCore.framework",
      "/System/Library/Frameworks/AVFAudio.framework",
      "/System/Library/PrivateFrameworks/AVFAudio.framework"
    ]);
    delete C.AVPlayer;
    delete C.AVQueuePlayer;
    delete C.AVPlayerItem;
    delete C.AVPlayerLooper;
    delete C.AVPlayerLayer;
    delete C.AVAudioSession;

    const ok = !!((getCls("AVQueuePlayer") || getCls("AVPlayer")) && getCls("AVPlayerLayer"));
    avFrameworksLoaded = ok;
    return ok;
  }

  function ensurePhotosFrameworksLoaded() {
    if (photosFrameworksLoaded && getCls("PHPickerViewController")) return true;
    loadFrameworks([
      "/System/Library/Frameworks/Photos.framework",
      "/System/Library/Frameworks/PhotosUI.framework",
      "/System/Library/Frameworks/UniformTypeIdentifiers.framework"
    ]);
    delete C.PHPhotoLibrary;
    delete C.PHAsset;
    delete C.PHAssetResource;
    delete C.PHPickerConfiguration;
    delete C.PHPickerFilter;
    delete C.PHPickerViewController;
    photosFrameworksLoaded = !!getCls("PHPickerViewController");
    return photosFrameworksLoaded;
  }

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
  // 1. Config & Smart Video Directory Discovery
  // =========================================================================

  let isActive = true;
  let cfg = null;
  let audioSessionActive = false;
  let lastAudioCategory = "";
  let cachedDirEntries = null;
  let cachedDirScanAt = 0;
  let loggedDirSnapshot = "";
  let loggedMissingMap = {};
  let lastStateLabel = "";
  let stateLogCount = 0;
  const lastPickSwitchStates = {};

  function reloadConfig() {
    const fitRaw = String(getPref("videoFit", "Fill")).trim();
    const gravity = fitRaw === "Fit"
      ? "AVLayerVideoGravityResizeAspect"
      : "AVLayerVideoGravityResizeAspectFill";

    cfg = {
      enabled: isActive && parseBool(getPref("enabled", true), true),
      videoGravity: gravity,
      playbackRate: parseNum(getPref("playbackRate", 1.0), 1.0, 0.5, 2.0),
      wallpaperDim: parseNum(getPref("wallpaperDim", 0.10), 0.10, 0.0, 0.60),
      muteWhenOtherAudio: parseBool(getPref("muteWhenOtherAudio", true), true),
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
      kbOpacity: parseNum(getPref("kbOpacity", 0.35), 0.35, 0.15, 0.85)
    };
    return cfg;
  }

  function snapshotPickSwitches() {
    for (let i = 0; i < PICK_SWITCHES.length; i++) {
      const k = PICK_SWITCHES[i].key;
      lastPickSwitchStates[k] = parseBool(getPref(k, false), false);
    }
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
        }
      } catch (_) {}
    }

    return cachedJinsbVideoDir;
  }

  function listSearchDirs() {
    const dirs = [];
    const primary = discoverJinsbVideoDir();
    if (primary) dirs.push(primary);
    dirs.push("/var/mobile/Media/JinVideo");
    return dirs;
  }

  function scanVideoDirs(force) {
    const now = Date.now();
    if (!force && cachedDirEntries && (now - cachedDirScanAt) < 2500) {
      return cachedDirEntries;
    }
    cachedDirScanAt = now;
    const fm = getFM();
    const out = [];
    if (!fm) {
      cachedDirEntries = out;
      return out;
    }

    const dirs = listSearchDirs();
    for (let d = 0; d < dirs.length; d++) {
      const dir = dirs[d];
      try {
        const items = fm.contentsOfDirectoryAtPath_error_(dir, null);
        if (!items) continue;
        const count = Number(items.count ? items.count() : (items.length || 0));
        for (let i = 0; i < count; i++) {
          let fname = "";
          try {
            fname = String(items.objectAtIndex_ ? items.objectAtIndex_(i) : items[i]);
          } catch (_) {}
          if (!fname || fname.indexOf(".") === 0) continue;
          const lower = fname.toLowerCase();
          const stem = lower.replace(VIDEO_EXT_RE, "");
          out.push({
            dir: dir,
            name: fname,
            lower: lower,
            stem: stem,
            isVideo: VIDEO_EXT_RE.test(fname),
            fullPath: dir + "/" + fname
          });
        }
      } catch (_) {}
    }

    cachedDirEntries = out;
    const snap = out.filter(function (e) { return e.isVideo; }).map(function (e) { return e.name; }).join(", ");
    if (snap !== loggedDirSnapshot) {
      loggedDirSnapshot = snap;
      safeLog("videos found:", snap || "(none in JinVideo folder)");
    }
    return out;
  }

  function resolveVideoURL(spec, slotName) {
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

    if (raw.indexOf("/") === 0) {
      try {
        if (!fm || fm.fileExistsAtPath_(raw)) {
          return { key: raw, url: NSURL.fileURLWithPath_(raw) };
        }
      } catch (_) {}
      return null;
    }

    const dirs = listSearchDirs();
    for (let i = 0; i < dirs.length; i++) {
      const p = dirs[i] + "/" + raw;
      try {
        if (fm && fm.fileExistsAtPath_(p)) {
          return { key: p, url: NSURL.fileURLWithPath_(p) };
        }
      } catch (_) {}
    }

    const entries = scanVideoDirs(false);
    const rawLower = raw.toLowerCase();
    const rawStem = rawLower.replace(VIDEO_EXT_RE, "");

    for (let i = 0; i < entries.length; i++) {
      if (entries[i].lower === rawLower) {
        return { key: entries[i].fullPath, url: NSURL.fileURLWithPath_(entries[i].fullPath) };
      }
    }
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].isVideo && entries[i].stem === rawStem) {
        return { key: entries[i].fullPath, url: NSURL.fileURLWithPath_(entries[i].fullPath) };
      }
    }

    const dcimPath = "/var/mobile/Media/DCIM/100APPLE/" + raw;
    try {
      if (fm && fm.fileExistsAtPath_(dcimPath)) {
        return { key: dcimPath, url: NSURL.fileURLWithPath_(dcimPath) };
      }
    } catch (_) {}

    if (slotName === "Home" && rawStem === "home") {
      const videos = entries.filter(function (e) { return e.isVideo; });
      const hasAnyNamed = videos.some(function (e) {
        return e.stem === "home" || e.stem === "lock" || e.stem === "romaji" || e.stem === "english" || e.stem === "emoji";
      });
      if (videos.length > 0 && !hasAnyNamed) {
        return { key: videos[0].fullPath, url: NSURL.fileURLWithPath_(videos[0].fullPath) };
      }
    }

    const missKey = slotName + ":" + raw;
    if (!loggedMissingMap[missKey]) {
      loggedMissingMap[missKey] = true;
      safeLog(slotName, "video not found for:", raw);
    }
    return null;
  }

  // =========================================================================
  // 2. Native iOS PHPickerViewController (+ UIImagePickerController Fallback)
  // =========================================================================

  let pickerWin = null;
  let pickerDelegate = null;
  let pickerDelegateCls = null;
  let pickerActiveStem = null;
  let pickerOpen = false;
  let activePickerBlocks = [];

  function installPickedVideoFile(srcPath, stem) {
    if (!srcPath || !stem) return false;
    const fm = getFM();
    const dir = discoverJinsbVideoDir() || "/var/mobile/Media/JinVideo";
    if (!fm || !dir) return false;

    try {
      fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(dir, true, null, null);
    } catch (_) {}

    const m = String(srcPath).match(VIDEO_EXT_RE);
    const ext = m ? ("." + m[1].toLowerCase()) : ".mov";
    const destPath = dir + "/" + stem + ext;

    const oldExts = [".mp4", ".mov", ".m4v", ".qt", ".MP4", ".MOV", ".M4V"];
    for (let i = 0; i < oldExts.length; i++) {
      const oldP = dir + "/" + stem + oldExts[i];
      try {
        if (fm.fileExistsAtPath_(oldP)) fm.removeItemAtPath_error_(oldP, null);
      } catch (_) {}
    }

    try {
      const ok = !!fm.copyItemAtPath_toPath_error_(srcPath, destPath, null);
      if (ok) {
        safeLog("PhotosPicker saved:", stem, "->", destPath);
        cachedDirEntries = null;
        loggedMissingMap = {};
        if (stem === "home") destroySlotPlayer(homeSlot);
        else if (stem === "lock") destroySlotPlayer(lockSlot);
        else if (stem === "romaji") destroySlotPlayer(kbSlots.Romaji);
        else if (stem === "english") destroySlotPlayer(kbSlots["English(Japan)"]);
        else if (stem === "emoji") destroySlotPlayer(kbSlots.Emoji);
        after(0.15, tick);
        return true;
      }
      safeLog("PhotosPicker copy failed:", srcPath, "->", destPath);
    } catch (e) {
      safeLog("PhotosPicker copy error:", e);
    }
    return false;
  }

  function closePickerWindow() {
    pickerOpen = false;
    after(0.12, function () {
      try {
        if (pickerWin) {
          pickerWin.setHidden_(true);
          pickerWin.setUserInteractionEnabled_(false);
          try { pickerWin.setRootViewController_(null); } catch (_) {}
        }
      } catch (_) {}
    });
  }

  function tryCopyViaPHAsset(res, stem) {
    try {
      const assetId = res && res.assetIdentifier ? res.assetIdentifier() : null;
      if (!assetId) return false;
      const PHAsset = getCls("PHAsset");
      const PHAssetResource = getCls("PHAssetResource");
      const NSArray = getCls("NSArray");
      if (!PHAsset || !PHAssetResource || !NSArray) return false;

      const ids = NSArray.arrayWithObject_(assetId);
      const fetch = PHAsset.fetchAssetsWithLocalIdentifiers_options_(ids, null);
      const asset = fetch ? fetch.firstObject() : null;
      if (!asset) return false;

      const resources = PHAssetResource.assetResourcesForAsset_(asset);
      if (!resources) return false;
      const count = Number(resources.count ? resources.count() : (resources.length || 0));
      for (let i = 0; i < count; i++) {
        const r = resources.objectAtIndex_ ? resources.objectAtIndex_(i) : resources[i];
        if (!r) continue;
        let url = null;
        try { url = r.valueForKey_("privateFileURL"); } catch (_) {}
        if (!url) {
          try { url = r.valueForKey_("fileURL"); } catch (_) {}
        }
        const p = url && url.path ? String(url.path()) : "";
        if (p && p.indexOf("/") === 0) {
          const fm = getFM();
          if (fm && fm.fileExistsAtPath_(p)) {
            if (installPickedVideoFile(p, stem)) return true;
          }
        }
      }
    } catch (e) {
      safeLog("PHAsset lookup fallback:", e);
    }
    return false;
  }

  function tryCopyViaItemProvider(res, stem) {
    try {
      const provider = res && res.itemProvider ? res.itemProvider() : null;
      if (!provider) return false;
      const tools = typeof globalThis !== "undefined" && globalThis.__jinsb && globalThis.__jinsb.tools;
      if (!tools || typeof tools.block !== "function") return false;

      let typeId = "public.movie";
      try {
        const types = provider.registeredTypeIdentifiers ? provider.registeredTypeIdentifiers() : null;
        if (types) {
          const n = Number(types.count ? types.count() : (types.length || 0));
          for (let i = 0; i < n; i++) {
            const t = String(types.objectAtIndex_ ? types.objectAtIndex_(i) : types[i]);
            if (t.indexOf("movie") !== -1 || t.indexOf("mpeg-4") !== -1 || t.indexOf("video") !== -1) {
              typeId = t;
              break;
            }
          }
        }
      } catch (_) {}

      const blk = tools.block(function (fileUrl, err) {
        try {
          if (fileUrl && fileUrl.path) {
            const p = String(fileUrl.path());
            if (p && p.indexOf("/") === 0) {
              installPickedVideoFile(p, stem);
              return;
            }
          }
          if (err) safeLog("PHPicker itemProvider error:", err);
        } catch (e) {
          safeLog("PHPicker completion error:", e);
        }
      }, "@@");

      activePickerBlocks.push(blk);
      if (activePickerBlocks.length > 8) activePickerBlocks.shift();

      const PointerCtor = typeof Pointer === "function" ? Pointer : null;
      const arg = PointerCtor ? new PointerCtor(blk.p) : blk.b;
      provider.loadFileRepresentationForTypeIdentifier_completionHandler_(typeId, arg);
      return true;
    } catch (e) {
      safeLog("PHPicker itemProvider launch error:", e);
      return false;
    }
  }

  function handlePHPickerDidFinish(self, orig, picker, results) {
    const stem = pickerActiveStem;
    pickerActiveStem = null;
    closePickerWindow();

    try {
      const count = results ? Number(results.count ? results.count() : (results.length || 0)) : 0;
      if (!stem || count <= 0) {
        safeLog("PHPicker cancelled");
        return;
      }
      const res = results.objectAtIndex_ ? results.objectAtIndex_(0) : results[0];
      if (!res) return;

      if (tryCopyViaPHAsset(res, stem)) return;
      if (tryCopyViaItemProvider(res, stem)) return;
      safeLog("PHPicker could not extract video URL for", stem);
    } catch (e) {
      safeLog("PHPicker finish error:", e);
    }
  }

  function handleUIImagePickerDidFinish(self, orig, picker, info) {
    const stem = pickerActiveStem;
    pickerActiveStem = null;
    closePickerWindow();
    try {
      if (!stem || !info) return;
      const url = info.objectForKey_("UIImagePickerControllerMediaURL");
      const p = url && url.path ? String(url.path()) : "";
      if (p && p.indexOf("/") === 0) installPickedVideoFile(p, stem);
    } catch (e) {
      safeLog("UIImagePicker finish error:", e);
    }
  }

  function handleUIImagePickerDidCancel(self, orig, picker) {
    pickerActiveStem = null;
    closePickerWindow();
    safeLog("UIImagePicker cancelled");
  }

  function ensurePickerDelegate() {
    if (pickerDelegate) return pickerDelegate;
    if (typeof newClass !== "function") return null;
    if (!pickerDelegateCls) {
      pickerDelegateCls = newClass("JinVideoPhotosPickerDelegate", "NSObject", {
        "picker:didFinishPicking:": ["v@:@@", handlePHPickerDidFinish],
        "imagePickerController:didFinishPickingMediaWithInfo:": ["v@:@@", handleUIImagePickerDidFinish],
        "imagePickerControllerDidCancel:": ["v@:@", handleUIImagePickerDidCancel]
      });
    }
    if (pickerDelegateCls) {
      pickerDelegate = pickerDelegateCls.alloc().init();
    }
    return pickerDelegate;
  }

  function openPhotosPickerForStem(stem, label) {
    if (pickerOpen) return;
    pauseAll();
    const delegate = ensurePickerDelegate();
    if (!delegate) {
      safeLog("PhotosPicker: delegate creation unavailable");
      return;
    }

    try {
      const UIWindow = getCls("UIWindow");
      if (!UIWindow) return;

      const scene = currentScene || findActiveScene();
      const b = getScreenBounds(scene);
      if (!pickerWin) {
        pickerWin = scene
          ? UIWindow.alloc().initWithWindowScene_(scene)
          : UIWindow.alloc().initWithFrame_(b);
        pickerWin.setTag_(TAG_PICKER_WIN);
        pickerWin.setWindowLevel_(WIN_LEVEL_PICKER);
        pickerWin.setBackgroundColor_(getCls("UIColor").clearColor());
        whenGone(pickerWin, "setHidden:", 1);
      }
      pickerWin.setFrame_(b);

      let pickerVC = null;
      let kindUsed = "PHPickerViewController";

      if (ensurePhotosFrameworksLoaded()) {
        try {
          const PHPickerConfiguration = getCls("PHPickerConfiguration");
          const PHPickerFilter = getCls("PHPickerFilter");
          const PHPickerViewController = getCls("PHPickerViewController");
          const PHPhotoLibrary = getCls("PHPhotoLibrary");
          if (PHPickerConfiguration && PHPickerViewController) {
            let pcfg = null;
            try {
              if (PHPhotoLibrary && PHPhotoLibrary.sharedPhotoLibrary) {
                pcfg = PHPickerConfiguration.alloc().initWithPhotoLibrary_(PHPhotoLibrary.sharedPhotoLibrary());
              }
            } catch (_) {}
            if (!pcfg) pcfg = PHPickerConfiguration.alloc().init();
            if (pcfg) {
              try { pcfg.setSelectionLimit_(1); } catch (_) {}
              try {
                if (PHPickerFilter && PHPickerFilter.videosFilter) {
                  pcfg.setFilter_(PHPickerFilter.videosFilter());
                }
              } catch (_) {}
              try {
                if (pcfg.setPreferredAssetRepresentationMode_) {
                  pcfg.setPreferredAssetRepresentationMode_(1);
                }
              } catch (_) {}
              const php = PHPickerViewController.alloc().initWithConfiguration_(pcfg);
              if (php) {
                php.setDelegate_(delegate);
                pickerVC = php;
              }
            }
          }
        } catch (e) {
          safeLog("PHPicker init fallback to UIImagePicker:", e);
        }
      }

      if (!pickerVC) {
        const UIImagePickerController = getCls("UIImagePickerController");
        const NSArray = getCls("NSArray");
        if (UIImagePickerController && NSArray) {
          const ip = UIImagePickerController.alloc().init();
          ip.setSourceType_(0);
          ip.setMediaTypes_(NSArray.arrayWithObject_("public.movie"));
          ip.setDelegate_(delegate);
          pickerVC = ip;
          kindUsed = "UIImagePickerController";
        }
      }

      if (!pickerVC) {
        safeLog("PhotosPicker: no picker controller available");
        return;
      }

      pickerActiveStem = stem;
      pickerOpen = true;
      pickerWin.setRootViewController_(pickerVC);
      pickerWin.setUserInteractionEnabled_(true);
      pickerWin.setHidden_(false);
      try { pickerWin.makeKeyAndVisible(); } catch (_) {}
      safeLog("opened", kindUsed, "for:", label, "(" + stem + ")");
    } catch (e) {
      safeLog("PhotosPicker open error:", e);
      closePickerWindow();
    }
  }

  // =========================================================================
  // 3. Clean Audio Session & Hardware-Looping Video Player Slot
  // =========================================================================

  function isOtherAudioPlayingNow() {
    try {
      const AVAudioSession = getCls("AVAudioSession");
      const s = AVAudioSession ? AVAudioSession.sharedInstance() : null;
      if (s && s.isOtherAudioPlaying) return !!s.isOtherAudioPlaying();
    } catch (_) {}
    return false;
  }

  function ensureAudioSession(wantAudio) {
    if (!wantAudio) return;
    const targetCat = cfg && cfg.respectSilentSwitch
      ? "AVAudioSessionCategoryAmbient"
      : "AVAudioSessionCategoryPlayback";
    if (audioSessionActive && lastAudioCategory === targetCat) return;
    lastAudioCategory = targetCat;
    try {
      const AVAudioSession = getCls("AVAudioSession");
      const s = AVAudioSession ? AVAudioSession.sharedInstance() : null;
      if (s) {
        // Option 1 = AVAudioSessionCategoryOptionMixWithOthers
        s.setCategory_withOptions_error_(targetCat, 1, null);
        s.setActive_error_(true, null);
        audioSessionActive = true;
      }
    } catch (e) {
      safeLog("audioSession error:", e);
    }
  }

  function releaseAudioSessionIfIdle() {
    if (!audioSessionActive) return;
    audioSessionActive = false;
    try {
      const AVAudioSession = getCls("AVAudioSession");
      const s = AVAudioSession ? AVAudioSession.sharedInstance() : null;
      if (s) {
        if (s.setActive_withOptions_error_) {
          s.setActive_withOptions_error_(false, 1, null); // NotifyOthersOnDeactivation
        } else if (s.setActive_error_) {
          s.setActive_error_(false, null);
        }
      }
    } catch (_) {}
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
      dimView: null,
      attachedParent: null,
      attachedClassName: "",
      isPlaying: false,
      isVisible: false,
      layerHidden: true,
      lastMuted: null,
      lastVol: -1,
      lastRate: -1,
      lastGravity: "",
      lastFrameKey: "",
      lastDim: -1,
      usesManualLoop: false
    };
  }

  function destroySlotPlayer(slot) {
    try {
      if (slot.player) {
        slot.player.setMuted_(true);
        slot.player.setVolume_(0);
        slot.player.pause();
      }
    } catch (_) {}
    try { if (slot.looper && slot.looper.disableLooping) slot.looper.disableLooping(); } catch (_) {}
    try { if (slot.layer) slot.layer.removeFromSuperlayer(); } catch (_) {}
    slot.player = null;
    slot.looper = null;
    slot.layer = null;
    slot.urlKey = null;
    slot.isPlaying = false;
    slot.layerHidden = true;
    slot.lastMuted = true;
    slot.lastVol = 0;
    slot.lastRate = -1;
    slot.lastGravity = "";
    slot.lastFrameKey = "";
    slot.usesManualLoop = false;
  }

  function ensureSlotLoaded(slot, spec, bounds, hostViewOverride, startHidden) {
    const host = hostViewOverride || slot.hostView;
    const resolved = resolveVideoURL(spec, slot.name);
    if (!resolved || !resolved.url) {
      if (slot.urlKey !== null) destroySlotPlayer(slot);
      return false;
    }

    if (!ensureAVFrameworksLoaded()) {
      safeLog(slot.name, "AVFoundation unavailable");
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
      const AVPlayer = getCls("AVPlayer");
      const AVPlayerLooper = getCls("AVPlayerLooper");
      const AVPlayerLayer = getCls("AVPlayerLayer");
      if (!AVPlayerLayer || (!AVQueuePlayer && !AVPlayer)) {
        safeLog(slot.name, "missing AV classes");
        return false;
      }

      let player = null;
      let looper = null;
      let usesManualLoop = false;

      if (AVQueuePlayer && AVPlayerLooper && AVPlayerItem) {
        try {
          const qp = AVQueuePlayer.alloc().init();
          const tpl = AVPlayerItem.playerItemWithURL_(resolved.url);
          if (qp && tpl) {
            const lp = AVPlayerLooper.playerLooperWithPlayer_templateItem_(qp, tpl);
            let lpOk = !!lp;
            try {
              if (lp && lp.status && Number(lp.status()) === 2) lpOk = false;
            } catch (_) {}
            if (lpOk) {
              player = qp;
              looper = lp;
            }
          }
        } catch (e) {
          safeLog(slot.name, "looper init fallback:", e);
        }
      }

      if (!player && AVPlayer) {
        player = AVPlayer.playerWithURL_(resolved.url);
        usesManualLoop = true;
      }
      if (!player) return false;

      try { player.setActionAtItemEnd_(usesManualLoop ? 2 : 0); } catch (_) {}
      try {
        if (player.setPreventsDisplaySleepDuringVideoPlayback_) {
          player.setPreventsDisplaySleepDuringVideoPlayback_(false);
        }
      } catch (_) {}
      // Always start muted until explicitly unmuted by setSlotPlayback.
      try { player.setMuted_(true); } catch (_) {}
      try { player.setVolume_(0); } catch (_) {}

      const layer = AVPlayerLayer.playerLayerWithPlayer_(player);
      if (!layer) return false;
      layer.setVideoGravity_(cfg.videoGravity);
      layer.setFrame_(bounds);
      if (startHidden) layer.setHidden_(true);

      if (host) {
        if (host.layer().insertSublayer_atIndex_) {
          host.layer().insertSublayer_atIndex_(layer, 0);
        } else {
          host.layer().addSublayer_(layer);
        }
      }

      slot.urlKey = resolved.key;
      slot.player = player;
      slot.looper = looper;
      slot.layer = layer;
      slot.isPlaying = false;
      slot.layerHidden = !!startHidden;
      slot.lastMuted = true;
      slot.lastVol = 0;
      slot.lastRate = -1;
      slot.lastGravity = cfg.videoGravity;
      slot.lastFrameKey = fKey;
      slot.usesManualLoop = usesManualLoop;
      safeLog(slot.name, "loaded:", resolved.key, usesManualLoop ? "(manual-loop)" : "(AVPlayerLooper)");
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
      try { slot.layer.setHidden_(hide); } catch (_) {}
    }
  }

  function setSlotPlayback(slot, shouldPlay, wantAudio, volume, checkStall, otherAudioPlaying) {
    if (!slot.player) return false;
    if (shouldPlay) {
      const effectiveAudio = wantAudio && volume > 0.01 && !(cfg.muteWhenOtherAudio && otherAudioPlaying);
      const muted = !effectiveAudio;
      if (!muted) ensureAudioSession(true);
      if (slot.lastMuted !== muted) {
        slot.lastMuted = muted;
        try { slot.player.setMuted_(muted); } catch (_) {}
        if (muted) {
          slot.lastVol = 0;
          try { slot.player.setVolume_(0); } catch (_) {}
        }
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
          if (Math.abs(targetRate - 1.0) > 0.01) slot.player.setRate_(targetRate);
          else slot.player.play();
        } catch (_) {}
      } else if (Math.abs(slot.lastRate - targetRate) > 0.01) {
        slot.lastRate = targetRate;
        try { slot.player.setRate_(targetRate); } catch (_) {}
      } else if (checkStall || slot.usesManualLoop) {
        try {
          if (slot.usesManualLoop && slot.player.currentItem) {
            const it = slot.player.currentItem();
            if (it && it.duration && it.currentTime) {
              const cur = it.currentTime();
              const dur = it.duration();
              if (cur && dur && dur[1] > 0 && cur[1] > 0) {
                const curSec = Number(cur[0]) / Number(cur[1]);
                const durSec = Number(dur[0]) / Number(dur[1]);
                if (durSec > 0.2 && curSec >= durSec - 0.15) {
                  slot.player.seekToTime_([0, 1, 1, 0]);
                  if (Math.abs(targetRate - 1.0) > 0.01) slot.player.setRate_(targetRate);
                  else slot.player.play();
                  return !muted;
                }
              }
            }
          }
          if (checkStall) {
            const r = Number(slot.player.rate());
            if (r === 0) {
              if (Math.abs(targetRate - 1.0) > 0.01) slot.player.setRate_(targetRate);
              else slot.player.play();
            }
          }
        } catch (_) {}
      }
      return !muted;
    } else {
      // Hard mute + volume 0 + pause so zero audio ever bleeds when leaving Home/Lock/KB.
      if (slot.lastMuted !== true) {
        slot.lastMuted = true;
        try { slot.player.setMuted_(true); } catch (_) {}
      }
      if (slot.lastVol !== 0) {
        slot.lastVol = 0;
        try { slot.player.setVolume_(0); } catch (_) {}
      }
      if (slot.isPlaying) {
        slot.isPlaying = false;
        try { slot.player.pause(); } catch (_) {}
      }
      return false;
    }
  }

  // =========================================================================
  // 4. Bulletproof SpringBoard Environment Detection (iOS 27 Multi-Signal)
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
    if (o === 2) { x = -dx; y = -dy; }
    else if (o === 3) { x = -dy; y = dx; }
    else if (o === 4) { x = dy; y = -dx; }
    if (o >= 3) {
      const tw = w; w = h; h = tw;
      const tW = W; W = H; H = tW;
    }
    return [W / 2 + x - w / 2, H / 2 + y - h / 2, w, h];
  }

  function isScreenOn() {
    try {
      if (!cachedBacklight) {
        const BC = getCls("SBBacklightController");
        if (BC) cachedBacklight = BC.sharedInstance();
      }
      if (cachedBacklight) {
        if (cachedBacklight.screenIsOn && !cachedBacklight.screenIsOn()) return false;
        if (cachedBacklight.backlightFactor) {
          const f = Number(cachedBacklight.backlightFactor());
          if (isFinite(f) && f <= 0.02) return false;
        }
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
        if (cachedLockMgr.isLockScreenVisible && cachedLockMgr.isLockScreenVisible()) return true;
        if (cachedLockMgr.isUILocked && cachedLockMgr.isUILocked()) return true;
      }
    } catch (_) {}
    try {
      if (!cachedCoverSheetMgr) {
        const CS = getCls("SBCoverSheetPresentationManager");
        if (CS) cachedCoverSheetMgr = CS.sharedInstance();
      }
      if (cachedCoverSheetMgr && cachedCoverSheetMgr.isVisible && cachedCoverSheetMgr.isVisible()) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function isControlCenterOrSiriVisible() {
    try {
      if (!cachedControlCenter) {
        const CC = getCls("SBControlCenterController");
        if (CC) cachedControlCenter = CC.sharedInstance();
      }
      if (cachedControlCenter && cachedControlCenter.isVisible && cachedControlCenter.isVisible()) {
        return true;
      }
    } catch (_) {}
    try {
      if (!cachedAssistantCtrl) {
        const AC = getCls("SBAssistantController");
        if (AC) cachedAssistantCtrl = AC.sharedInstance();
      }
      if (cachedAssistantCtrl && cachedAssistantCtrl.isVisible && cachedAssistantCtrl.isVisible()) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  // Returns { onHome: bool, reason: string } using multiple independent iOS 27 SpringBoard signals.
  function detectHomeVsForeground(scene) {
    // Signal 1: SBWindowScene -> layoutStateProvider -> layoutState -> unlockedEnvironmentMode
    // (1 = Home Screen, 2 = App Switcher, 3 = Foreground Application)
    try {
      if (scene && scene.layoutStateProvider) {
        const lp = scene.layoutStateProvider();
        const ls = lp && lp.layoutState ? lp.layoutState() : null;
        if (ls && ls.unlockedEnvironmentMode) {
          const mode = Number(ls.unlockedEnvironmentMode());
          if (mode === 2) return { onHome: false, reason: "switcher(layoutState)" };
          if (mode === 3) return { onHome: false, reason: "app(layoutState)" };
          if (mode > 1) return { onHome: false, reason: "envMode=" + mode };
        }
      }
    } catch (_) {}

    // Signal 2: SBWindowScene -> switcherController -> unlockedEnvironmentMode / isAnySwitcherVisible
    try {
      if (scene && scene.switcherController) {
        const sc = scene.switcherController();
        if (sc) {
          if (sc.isAnySwitcherVisible && sc.isAnySwitcherVisible()) {
            return { onHome: false, reason: "switcher(scene)" };
          }
          if (sc.unlockedEnvironmentMode) {
            const mode = Number(sc.unlockedEnvironmentMode());
            if (mode === 2) return { onHome: false, reason: "switcher(scMode)" };
            if (mode === 3) return { onHome: false, reason: "app(scMode)" };
            if (mode > 1) return { onHome: false, reason: "scMode=" + mode };
          }
        }
      }
    } catch (_) {}

    // Signal 3: SBMainSwitcherControllerCoordinator.sharedInstance()
    try {
      if (!cachedSwitcherCoord) {
        const SC = getCls("SBMainSwitcherControllerCoordinator");
        if (SC) cachedSwitcherCoord = SC.sharedInstance();
      }
      if (cachedSwitcherCoord) {
        if (cachedSwitcherCoord.isAnySwitcherVisible && cachedSwitcherCoord.isAnySwitcherVisible()) {
          return { onHome: false, reason: "switcher(coord)" };
        }
        if (cachedSwitcherCoord.unlockedEnvironmentMode) {
          const mode = Number(cachedSwitcherCoord.unlockedEnvironmentMode());
          if (mode > 1) return { onHome: false, reason: "coordMode=" + mode };
        }
      }
    } catch (_) {}

    // Signal 4: UIApplication._accessibilityFrontMostApplication()
    try {
      const app = getApp();
      if (app && app._accessibilityFrontMostApplication) {
        const front = app._accessibilityFrontMostApplication();
        if (front) return { onHome: false, reason: "app(frontMost)" };
      }
    } catch (_) {}

    // Signal 5: Check if SBHomeScreenWindow itself is hidden or alpha == 0
    // (When an app is open full-screen, iOS hides SBHomeScreenWindow or fades SBRootFolderView.)
    try {
      if (homeSlot.attachedParent) {
        if (homeSlot.attachedParent.isHidden && homeSlot.attachedParent.isHidden()) {
          return { onHome: false, reason: "homeHostHidden" };
        }
        if (homeSlot.attachedParent.alpha) {
          const a = Number(homeSlot.attachedParent.alpha());
          if (isFinite(a) && a < 0.05) return { onHome: false, reason: "homeHostAlpha0" };
        }
      }
    } catch (_) {}

    // Signal 6: Visible full-screen SBDeviceApplicationSceneView (physical ground truth for foreground app)
    try {
      const appViews = views("SBDeviceApplicationSceneView");
      if (appViews && appViews.length > 0) {
        for (let i = 0; i < appViews.length; i++) {
          const v = appViews[i];
          if (!v) continue;
          if (v.isHidden && v.isHidden()) continue;
          const a = v.alpha ? Number(v.alpha()) : 1;
          if (a < 0.05) continue;
          const w = v.window ? v.window() : null;
          if (!w || (w.isHidden && w.isHidden())) continue;
          const b = v.bounds ? v.bounds() : null;
          if (b && b[2] >= 250 && b[3] >= 400) {
            return { onHome: false, reason: "app(sceneView)" };
          }
        }
      }
    } catch (_) {}

    return { onHome: true, reason: "home" };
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
    if (s.indexOf("en_jp") !== -1 || s.indexOf("en_") === 0 || s.indexOf("english") !== -1) {
      return "English(Japan)";
    }
    return null;
  }

  function detectActiveKeyboardMode() {
    if (cfg && cfg.kbMode && cfg.kbMode !== "Auto") return cfg.kbMode;

    try {
      const Ctrl = getCls("UIKeyboardInputModeController");
      const inst = Ctrl ? Ctrl.sharedInputModeController() : null;
      const cur = inst ? inst.currentInputMode() : null;
      if (cur && cur.identifier) {
        const mode = classifyKeyboardIdentifier(cur.identifier());
        if (mode) return mode;
      }
    } catch (_) {}

    try {
      if (!cachedPrefsDefaults) {
        const UD = getCls("NSUserDefaults");
        if (UD) cachedPrefsDefaults = UD.alloc().initWithSuiteName_("com.apple.Preferences");
      }
      if (cachedPrefsDefaults) {
        const last = cachedPrefsDefaults.objectForKey_("KeyboardLastUsed");
        const mode = classifyKeyboardIdentifier(last);
        if (mode) return mode;
      }
    } catch (_) {}

    return "Romaji";
  }

  // =========================================================================
  // 5. Wallpaper & 3-Slot Keyboard Overlay Containers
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

  function syncWallpaperDim(slot) {
    if (!slot.dimView || !cfg) return;
    if (Math.abs(slot.lastDim - cfg.wallpaperDim) > 0.005) {
      slot.lastDim = cfg.wallpaperDim;
      try {
        slot.dimView.setAlpha_(cfg.wallpaperDim);
        slot.dimView.setHidden_(cfg.wallpaperDim <= 0.005);
      } catch (_) {}
    }
  }

  function ensureWallpaperHost(slot, viewClassNames, bounds) {
    if (slot.attachedParent && slot.hostView) {
      try {
        const alive = (slot.attachedParent.window && slot.attachedParent.window()) ||
                      (slot.attachedParent.isHidden && !slot.attachedParent.isHidden());
        if (alive) {
          const pb = slot.attachedParent.bounds ? slot.attachedParent.bounds() : bounds;
          if (pb && pb[2] >= 250 && pb[3] >= 400) {
            const pKey = pb.join(",");
            if (slot.lastFrameKey !== pKey) {
              try { slot.hostView.setFrame_(pb); } catch (_) {}
              try { if (slot.dimView) slot.dimView.setFrame_(pb); } catch (_) {}
            }
          }
          syncWallpaperDim(slot);
          return true;
        }
      } catch (_) {}
      slot.attachedParent = null;
    }

    let targetParent = null;
    let matchedClass = "";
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
              matchedClass = viewClassNames[c];
              break;
            }
          }
          if (targetParent) break;
        }
      } catch (_) {}
    }

    if (!targetParent) return false;

    const parentBounds = targetParent.bounds ? targetParent.bounds() : bounds;
    if (!slot.hostView) {
      const UIView = getCls("UIView");
      const UIColor = getCls("UIColor");
      const v = UIView.alloc().initWithFrame_(parentBounds);
      v.setTag_(slot.tag);
      v.setUserInteractionEnabled_(false);
      v.setClipsToBounds_(true);
      v.setBackgroundColor_(UIColor.clearColor());
      v.setAutoresizingMask_(18);
      whenGone(v, "setHidden:", 1);

      const dim = UIView.alloc().initWithFrame_(parentBounds);
      dim.setUserInteractionEnabled_(false);
      dim.setBackgroundColor_(UIColor.blackColor());
      dim.setAutoresizingMask_(18);
      dim.setAlpha_(cfg ? cfg.wallpaperDim : 0.10);
      v.addSubview_(dim);

      slot.hostView = v;
      slot.dimView = dim;
      slot.lastDim = cfg ? cfg.wallpaperDim : 0.10;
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
      slot.hostView.setFrame_(parentBounds);
      if (slot.dimView) slot.dimView.setFrame_(parentBounds);
      targetParent.insertSubview_atIndex_(slot.hostView, 0);
      targetParent.sendSubviewToBack_(slot.hostView);
      slot.attachedParent = targetParent;
      syncWallpaperDim(slot);
      if (slot.attachedClassName !== matchedClass) {
        slot.attachedClassName = matchedClass;
        safeLog(slot.name, "attached to:", matchedClass);
      }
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
      setSlotPlayback(sl, false, false, 0, false, false);
      setSlotLayerVisible(sl, false);
    }
    if (kbWin && kbWinVisible) {
      kbWinVisible = false;
      try { kbWin.setHidden_(true); } catch (_) {}
    }
  }

  function pauseAll() {
    setSlotPlayback(homeSlot, false, false, 0, false, false);
    setSlotPlayback(lockSlot, false, false, 0, false, false);
    if (homeSlot.hostView && homeSlot.isVisible) {
      homeSlot.isVisible = false;
      try { homeSlot.hostView.setHidden_(true); } catch (_) {}
    }
    if (lockSlot.hostView && lockSlot.isVisible) {
      lockSlot.isVisible = false;
      try { lockSlot.hostView.setHidden_(true); } catch (_) {}
    }
    pauseAllKeyboards();
    releaseAudioSessionIfIdle();
  }

  function kbSpecForMode(m) {
    if (m === "Emoji") return cfg.kbEmojiVideo;
    if (m === "English(Japan)") return cfg.kbEnglishVideo;
    return cfg.kbRomajiVideo;
  }

  function logStateTransition(label) {
    if (label === lastStateLabel) return;
    lastStateLabel = label;
    if (stateLogCount < 20) {
      stateLogCount += 1;
      safeLog("state ->", label);
    }
  }

  // =========================================================================
  // 6. Main State Loop (0.25s responsive tick, strict single-slot exclusivity)
  // =========================================================================

  function tick() {
    try {
      if (!cfg) reloadConfig();
      const screenOn = isScreenOn();
      if (!cfg.enabled || !screenOn || pickerOpen) {
        logStateTransition(!cfg.enabled ? "disabled" : (pickerOpen ? "picker" : "screenOff"));
        pauseAll();
        return;
      }

      tickCounter += 1;
      const checkStall = (tickCounter % 8 === 0);

      const scene = currentScene || findActiveScene();
      if (scene) currentScene = scene;
      const bounds = getScreenBounds(scene);
      const sw = bounds[2];
      const sh = bounds[3];
      const orient = getOrientation();

      const locked = isLockScreenVisible();
      const ccOrSiri = !locked && isControlCenterOrSiriVisible();
      const fgState = (!locked && !ccOrSiri) ? detectHomeVsForeground(scene) : { onHome: false, reason: locked ? "lock" : "cc/siri" };
      const onHome = !locked && !ccOrSiri && fgState.onHome;

      // Keyboard check (runs when unlocked & not in CC/Siri; if keyboard is open on Home e.g. Spotlight,
      // keyboard takes priority over Home audio so two tracks NEVER play together!).
      let kbRect = null;
      let activeKbMode = "Romaji";
      if (cfg.kbEnabled && !locked && !ccOrSiri) {
        activeKbMode = detectActiveKeyboardMode();
        const modeChanged = (activeKbMode !== lastActiveKbMode);
        kbRect = detectKeyboardRect(scene, sw, sh, orient, modeChanged);
      }

      const otherAudio = cfg.muteWhenOtherAudio ? isOtherAudioPlayingNow() : false;
      let anyAudioPlaying = false;

      logStateTransition(
        locked ? "lock" :
        ccOrSiri ? "cc/siri" :
        kbRect ? ("kb:" + activeKbMode + "@" + fgState.reason) :
        fgState.reason
      );

      // 1. Lock Screen Wallpaper
      if (cfg.lockEnabled && locked) {
        const okHost = ensureWallpaperHost(
          lockSlot,
          ["CSCoverSheetView", "SBDashBoardView", "SBCoverSheetWindow", "PBUIWallpaperWindow", "_SBWallpaperWindow"],
          bounds
        );
        const targetBounds = (lockSlot.hostView && lockSlot.hostView.bounds) ? lockSlot.hostView.bounds() : bounds;
        const okVid = okHost && ensureSlotLoaded(lockSlot, cfg.lockVideo, targetBounds, null, false);
        if (okVid) {
          if (!lockSlot.isVisible) {
            lockSlot.isVisible = true;
            lockSlot.hostView.setHidden_(false);
          }
          if (setSlotPlayback(lockSlot, true, cfg.lockAudio, cfg.lockVolume, checkStall, otherAudio)) {
            anyAudioPlaying = true;
          }
        } else {
          setSlotPlayback(lockSlot, false, false, 0, false, false);
        }
      } else {
        setSlotPlayback(lockSlot, false, false, 0, false, false);
        if (lockSlot.hostView && lockSlot.isVisible) {
          lockSlot.isVisible = false;
          lockSlot.hostView.setHidden_(true);
        }
      }

      // 2. Home Screen Wallpaper (ONLY when strictly on Home Screen & no Spotlight keyboard open)
      const allowHome = cfg.homeEnabled && onHome && !kbRect;
      if (allowHome) {
        const okHost = ensureWallpaperHost(
          homeSlot,
          ["SBHomeScreenWindow", "SBRootFolderView", "PBUIWallpaperWindow", "_SBWallpaperWindow"],
          bounds
        );
        const targetBounds = (homeSlot.hostView && homeSlot.hostView.bounds) ? homeSlot.hostView.bounds() : bounds;
        const okVid = okHost && ensureSlotLoaded(homeSlot, cfg.homeVideo, targetBounds, null, false);
        if (okVid) {
          if (!homeSlot.isVisible) {
            homeSlot.isVisible = true;
            homeSlot.hostView.setHidden_(false);
          }
          if (setSlotPlayback(homeSlot, true, cfg.homeAudio, cfg.homeVolume, checkStall, otherAudio)) {
            anyAudioPlaying = true;
          }
        } else {
          setSlotPlayback(homeSlot, false, false, 0, false, false);
        }
      } else {
        setSlotPlayback(homeSlot, false, false, 0, false, false);
        if (homeSlot.hostView && homeSlot.isVisible) {
          homeSlot.isVisible = false;
          homeSlot.hostView.setHidden_(true);
        }
      }

      // 3. Keyboard Video Overlay (3 preloaded slots -> 0-flash switching!)
      if (kbRect) {
        lastActiveKbMode = activeKbMode;
        ensureKeyboardWindow(scene, sw, sh);
        layoutKeyboardWindow(kbRect, sw, sh, orient, cfg.kbOpacity);

        const layerBounds = [0, 0, kbRect[2], kbRect[3]];
        const activeSlot = kbSlots[activeKbMode] || kbSlots.Romaji;
        const okActive = ensureSlotLoaded(activeSlot, kbSpecForMode(activeKbMode), layerBounds, kbHostView, true);

        // Pause inactive slots FIRST so audio never overlaps on globe/emoji switch.
        for (let i = 0; i < KB_MODE_KEYS.length; i++) {
          const sl = kbSlots[KB_MODE_KEYS[i]];
          if (sl !== activeSlot) {
            setSlotPlayback(sl, false, false, 0, false, false);
            setSlotLayerVisible(sl, false);
          }
        }
        if (okActive) {
          setSlotLayerVisible(activeSlot, true);
          if (setSlotPlayback(activeSlot, true, cfg.kbAudio, cfg.kbVolume, checkStall, otherAudio)) {
            anyAudioPlaying = true;
          }
          if (!kbWinVisible) {
            kbWinVisible = true;
            kbWin.setHidden_(false);
          }
        } else {
          setSlotPlayback(activeSlot, false, false, 0, false, false);
          setSlotLayerVisible(activeSlot, false);
          if (kbWinVisible) {
            kbWinVisible = false;
            kbWin.setHidden_(true);
          }
        }
      } else {
        pauseAllKeyboards();
      }

      if (!anyAudioPlaying) {
        releaseAudioSessionIfIdle();
      }
    } catch (e) {
      safeLog("tick error:", e);
    }
  }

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

  function checkPickerTriggers() {
    for (let i = 0; i < PICK_SWITCHES.length; i++) {
      const item = PICK_SWITCHES[i];
      const cur = parseBool(getPref(item.key, false), false);
      if (cur !== lastPickSwitchStates[item.key]) {
        lastPickSwitchStates[item.key] = cur;
        openPhotosPickerForStem(item.stem, item.label);
        return;
      }
    }
  }

  function bootstrap() {
    try {
      safeLog("JinVideo v" + VERSION + " loading on", device.model, "iOS", device.system);
      const avOk = ensureAVFrameworksLoaded();
      safeLog("AVFoundation loaded:", avOk);
      reloadConfig();
      snapshotPickSwitches();
      const dir = discoverJinsbVideoDir();
      if (dir) safeLog("video folder:", dir);
      scanVideoDirs(true);

      onPrefs(function () {
        try {
          reloadConfig();
          cachedDirEntries = null;
          loggedMissingMap = {};
          lastKbRectKey = "";
          cachedKbRect = null;
          checkPickerTriggers();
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

      after(0.8, tick);
      prewarmKeyboards();
      every(0.25, tick);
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
