// JinVideo v1.2.0 - Hardware-Looping Live Video Wallpapers & Keyboard Videos with Audio for iOS 27 JinSB.
// Features & Fixes in v1.2.0:
//   - Built-in native iOS PHPickerViewController (PhotosUI.framework) triggered from 'Pick video from Photos (PHPicker)'
//     setting for any of the 5 slots (Home, Lock, KB Romaji, KB English(Japan), KB Emoji).
//   - Explicitly loads AVFoundation / AVFCore / AVFAudio / CoreMedia / Photos / PhotosUI via NSBundle inside SpringBoard.
//   - Fixes AVQueuePlayer + AVPlayerLooper init (empty AVQueuePlayer.alloc().init() + fresh templateItem,
//     with automatic AVPlayer.playerWithURL_ + periodic loop-seek fallback if AVPlayerLooper is unavailable).
//   - Case-insensitive & extension-flexible video discovery (.mp4 / .mov / .m4v / .MOV) in Documents/JinVideo/
//     and /var/mobile/Media/JinVideo/, plus single-video fallback if user dropped an unrenamed video.
//   - Expanded wallpaper host search + concise one-time diagnostic logs.

(function () {
  "use strict";

  const VERSION = "1.2.0";
  const TAG_HOME_VIEW = 4970101;
  const TAG_LOCK_VIEW = 4970102;
  const TAG_KB_WIN = 4970103;
  const TAG_PICKER_WIN = 4970104;
  const WIN_LEVEL_KB = 10000001.0;
  const WIN_LEVEL_PICKER = 10000050.0;
  const VIDEO_EXT_RE = /\.(mp4|mov|m4v|qt)$/i;

  const PICK_TARGET_STEMS = {
    "Home Screen": "home",
    "Lock Screen": "lock",
    "Keyboard: 日本語ローマ字": "romaji",
    "Keyboard: English(Japan)": "english",
    "Keyboard: 絵文字": "emoji"
  };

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
  let cachedBacklight = null;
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
    if (avFrameworksLoaded && getCls("AVPlayer") && getCls("AVPlayerLayer")) return true;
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

    const ok = !!(getCls("AVPlayer") && getCls("AVPlayerLayer"));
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
  let lastAudioCategory = "";
  let cachedDirEntries = null;
  let cachedDirScanAt = 0;
  let loggedDirSnapshot = "";
  let loggedMissingMap = {};
  let loggedStartupDiag = false;
  let lastPickPrefValue = "Off";

  function reloadConfig() {
    const fitRaw = String(getPref("videoFit", "Fill")).trim();
    const gravity = fitRaw === "Fit"
      ? "AVLayerVideoGravityResizeAspect"
      : "AVLayerVideoGravityResizeAspectFill";

    cfg = {
      enabled: isActive && parseBool(getPref("enabled", true), true),
      pickVideoFor: String(getPref("pickVideoFor", "Off")).trim(),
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
              "Use 'Pick video from Photos (PHPicker)' in JinVideo settings, or place files here:\n" +
              "- home.mp4 / home.mov\n" +
              "- lock.mp4 / lock.mov\n" +
              "- romaji.mp4 / romaji.mov\n" +
              "- english.mp4 / english.mov\n" +
              "- emoji.mp4 / emoji.mov\n";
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

    // 1. Absolute path
    if (raw.indexOf("/") === 0) {
      try {
        if (!fm || fm.fileExistsAtPath_(raw)) {
          return { key: raw, url: NSURL.fileURLWithPath_(raw) };
        }
      } catch (_) {}
      return null;
    }

    // 2. Exact match in primary / fallback dirs
    const dirs = listSearchDirs();
    for (let i = 0; i < dirs.length; i++) {
      const p = dirs[i] + "/" + raw;
      try {
        if (fm && fm.fileExistsAtPath_(p)) {
          return { key: p, url: NSURL.fileURLWithPath_(p) };
        }
      } catch (_) {}
    }

    // 3. Smart case-insensitive & extension-flexible match (.MOV / .mov / .MP4 / .m4v)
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

    // 4. Explicit DCIM filename
    const dcimPath = "/var/mobile/Media/DCIM/100APPLE/" + raw;
    try {
      if (fm && fm.fileExistsAtPath_(dcimPath)) {
        return { key: dcimPath, url: NSURL.fileURLWithPath_(dcimPath) };
      }
    } catch (_) {}

    // 5. Friendly single-video fallback if user dropped an unrenamed video into JinVideo/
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
  // 2. Native iOS PHPickerViewController (PhotosUI) Video Picker
  // =========================================================================

  let pickerWin = null;
  let pickerRootVC = null;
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

    // Remove previous variants for this stem (e.g. home.mp4, home.mov, home.m4v) so the newly picked file wins.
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
        safeLog("PHPicker saved:", stem, "->", destPath);
        cachedDirEntries = null;
        loggedMissingMap = {};
        // Force reload of matching slot(s).
        if (stem === "home") destroySlotPlayer(homeSlot);
        else if (stem === "lock") destroySlotPlayer(lockSlot);
        else if (stem === "romaji") destroySlotPlayer(kbSlots.Romaji);
        else if (stem === "english") destroySlotPlayer(kbSlots["English(Japan)"]);
        else if (stem === "emoji") destroySlotPlayer(kbSlots.Emoji);
        after(0.15, tick);
        return true;
      }
      safeLog("PHPicker copy failed:", srcPath, "->", destPath);
    } catch (e) {
      safeLog("PHPicker copy error:", e);
    }
    return false;
  }

  function closePickerWindow() {
    pickerOpen = false;
    after(0.35, function () {
      try {
        if (pickerWin) {
          pickerWin.setHidden_(true);
          pickerWin.setUserInteractionEnabled_(false);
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
      safeLog("PHAsset direct lookup fallback:", e);
    }
    return false;
  }

  function tryCopyViaItemProvider(res, stem) {
    try {
      const provider = res && res.itemProvider ? res.itemProvider() : null;
      if (!provider) return false;
      const tools = typeof globalThis !== "undefined" && globalThis.__jinsb && globalThis.__jinsb.tools;
      if (!tools || typeof tools.block !== "function") {
        safeLog("PHPicker: itemProvider block bridge unavailable");
        return false;
      }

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

  function handlePickerDidFinish(self, orig, picker, results) {
    const stem = pickerActiveStem;
    pickerActiveStem = null;
    try {
      if (picker && picker.dismissViewControllerAnimated_completion_) {
        picker.dismissViewControllerAnimated_completion_(true, null);
      }
    } catch (_) {}
    closePickerWindow();

    try {
      const count = results ? Number(results.count ? results.count() : (results.length || 0)) : 0;
      if (!stem || count <= 0) {
        safeLog("PHPicker cancelled");
        return;
      }
      const res = results.objectAtIndex_ ? results.objectAtIndex_(0) : results[0];
      if (!res) return;

      // 1. Main-thread safe PHAssetResource privateFileURL copy (instant, zero background-thread JSC risk).
      if (tryCopyViaPHAsset(res, stem)) return;
      // 2. Fallback: NSItemProvider.loadFileRepresentationForTypeIdentifier_completionHandler_
      if (tryCopyViaItemProvider(res, stem)) return;

      safeLog("PHPicker could not extract video URL for", stem);
    } catch (e) {
      safeLog("PHPicker finish error:", e);
    }
  }

  function openPhotosPickerForStem(stem, label) {
    if (pickerOpen) return;
    if (!ensurePhotosFrameworksLoaded()) {
      safeLog("PHPickerViewController unavailable on this device");
      return;
    }
    try {
      const PHPickerConfiguration = getCls("PHPickerConfiguration");
      const PHPickerFilter = getCls("PHPickerFilter");
      const PHPickerViewController = getCls("PHPickerViewController");
      const PHPhotoLibrary = getCls("PHPhotoLibrary");
      const UIWindow = getCls("UIWindow");
      const UIViewController = getCls("UIViewController");
      if (!PHPickerConfiguration || !PHPickerViewController || !UIWindow || !UIViewController) {
        safeLog("PHPicker classes missing");
        return;
      }

      if (!pickerDelegateCls) {
        if (typeof newClass !== "function") {
          safeLog("PHPicker requires newClass support");
          return;
        }
        pickerDelegateCls = newClass("JinVideoPHPickerDelegate", "NSObject", {
          "picker:didFinishPicking:": ["v@:@@", handlePickerDidFinish]
        });
      }
      if (!pickerDelegate && pickerDelegateCls) {
        pickerDelegate = pickerDelegateCls.alloc().init();
      }
      if (!pickerDelegate) return;

      const scene = currentScene || findActiveScene();
      const b = getScreenBounds(scene);
      if (!pickerWin) {
        pickerWin = scene
          ? UIWindow.alloc().initWithWindowScene_(scene)
          : UIWindow.alloc().initWithFrame_(b);
        pickerWin.setTag_(TAG_PICKER_WIN);
        pickerWin.setWindowLevel_(WIN_LEVEL_PICKER);
        pickerWin.setBackgroundColor_(getCls("UIColor").clearColor());
        pickerRootVC = UIViewController.alloc().init();
        pickerWin.setRootViewController_(pickerRootVC);
        whenGone(pickerWin, "setHidden:", 1);
      }

      let pcfg = null;
      try {
        if (PHPhotoLibrary && PHPhotoLibrary.sharedPhotoLibrary) {
          pcfg = PHPickerConfiguration.alloc().initWithPhotoLibrary_(PHPhotoLibrary.sharedPhotoLibrary());
        }
      } catch (_) {}
      if (!pcfg) pcfg = PHPickerConfiguration.alloc().init();
      if (!pcfg) return;

      try { pcfg.setSelectionLimit_(1); } catch (_) {}
      try {
        if (PHPickerFilter && PHPickerFilter.videosFilter) {
          pcfg.setFilter_(PHPickerFilter.videosFilter());
        }
      } catch (_) {}
      try {
        if (pcfg.setPreferredAssetRepresentationMode_) {
          pcfg.setPreferredAssetRepresentationMode_(1); // Current (no slow transcode)
        }
      } catch (_) {}

      const picker = PHPickerViewController.alloc().initWithConfiguration_(pcfg);
      if (!picker) return;
      picker.setDelegate_(pickerDelegate);

      pickerActiveStem = stem;
      pickerOpen = true;
      pickerWin.setUserInteractionEnabled_(true);
      pickerWin.setHidden_(false);
      try { pickerWin.makeKeyAndVisible(); } catch (_) {}

      safeLog("opening PHPickerViewController for:", label, "(" + stem + ")");
      after(0.1, function () {
        try {
          if (pickerRootVC) {
            pickerRootVC.presentViewController_animated_completion_(picker, true, null);
          }
        } catch (e) {
          safeLog("PHPicker present error:", e);
          closePickerWindow();
        }
      });
    } catch (e) {
      safeLog("PHPicker open error:", e);
      closePickerWindow();
    }
  }

  // =========================================================================
  // 3. Audio Session & Reusable Hardware-Looping Video Player Slot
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
      attachedClassName: "",
      isPlaying: false,
      isVisible: false,
      layerHidden: true,
      lastMuted: null,
      lastVol: -1,
      lastRate: -1,
      lastGravity: "",
      lastFrameKey: "",
      usesManualLoop: false
    };
  }

  function destroySlotPlayer(slot) {
    try {
      if (slot.player) slot.player.pause();
    } catch (_) {}
    try {
      if (slot.looper && slot.looper.disableLooping) slot.looper.disableLooping();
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

      // Correct Apple AVPlayerLooper pattern:
      // Empty AVQueuePlayer.alloc().init() + fresh template AVPlayerItem.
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

      try {
        player.setActionAtItemEnd_(usesManualLoop ? 2 : 0);
      } catch (_) {}
      try {
        if (player.setPreventsDisplaySleepDuringVideoPlayback_) {
          player.setPreventsDisplaySleepDuringVideoPlayback_(false);
        }
      } catch (_) {}

      const layer = AVPlayerLayer.playerLayerWithPlayer_(player);
      if (!layer) return false;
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
                  return;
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
  // 4. SpringBoard State Detection (Cached InputUI + Live Keyboard Mode)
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
    if (cfg && cfg.kbMode && cfg.kbMode !== "Auto") {
      return cfg.kbMode;
    }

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

  function ensureWallpaperHost(slot, viewClassNames, bounds) {
    if (slot.attachedParent && slot.hostView) {
      try {
        if (slot.attachedParent.window && slot.attachedParent.window()) {
          return true;
        }
        if (slot.attachedParent.isHidden && !slot.attachedParent.isHidden()) {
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
  // 6. Main State Loop (0.45s tick, zero-flash 3-slot keyboard switching)
  // =========================================================================

  function tick() {
    try {
      if (!cfg) reloadConfig();
      const screenOn = isScreenOn();
      if (!cfg.enabled || !screenOn) {
        if (!loggedStartupDiag) {
          loggedStartupDiag = true;
          safeLog("diag: enabled=" + cfg.enabled + " screenOn=" + screenOn);
        }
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

      if (!loggedStartupDiag) {
        loggedStartupDiag = true;
        scanVideoDirs(true);
        safeLog(
          "diag: av=" + ensureAVFrameworksLoaded() +
          " screen=" + sw + "x" + sh +
          " locked=" + locked +
          " inApp=" + inApp +
          " onHome=" + onHome
        );
      }

      // 1. Lock Screen Wallpaper
      if (cfg.lockEnabled && locked) {
        const okHost = ensureWallpaperHost(
          lockSlot,
          ["CSCoverSheetView", "SBDashBoardView", "SBCoverSheetWindow", "PBUIWallpaperWindow", "_SBWallpaperWindow"],
          bounds
        );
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
        const okHost = ensureWallpaperHost(
          homeSlot,
          ["SBHomeScreenWindow", "SBRootFolderView", "PBUIWallpaperWindow", "_SBWallpaperWindow"],
          bounds
        );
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
      if (cfg.kbEnabled && !locked && !pickerOpen) {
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

  function checkPickerTrigger() {
    if (!cfg) return;
    const val = cfg.pickVideoFor || "Off";
    if (val !== lastPickPrefValue) {
      lastPickPrefValue = val;
      const stem = PICK_TARGET_STEMS[val];
      if (stem) {
        openPhotosPickerForStem(stem, val);
      }
    }
  }

  function bootstrap() {
    try {
      safeLog("JinVideo v" + VERSION + " loading on", device.model, "iOS", device.system);
      const avOk = ensureAVFrameworksLoaded();
      safeLog("AVFoundation loaded:", avOk);
      reloadConfig();
      lastPickPrefValue = cfg.pickVideoFor || "Off";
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
          checkPickerTrigger();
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
