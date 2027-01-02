// JinColorIcons - Objective-C / Theos SpringBoard Tweak (.dylib)
// Strict visual rule: ZERO solid-color layers, ZERO color overlays, ZERO tint filters.
// Full-color video is reproduced purely by:
//   1. Extracting representative RGB colors from real SBIconView app icons on the Home Screen.
//   2. Solving optimal base icon A + translucent overlay icon B (alpha in [0, 0.75]) per grid cell.
//   3. Moving real SBIconViews (+ optional snapshot clones) and blending real icon B over real icon A.
//   4. Syncing CADisplayLink to extracted AVAudioPlayer BGM, with smooth spring return-to-grid on stop.

#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <QuartzCore/QuartzCore.h>
#import <PhotosUI/PhotosUI.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

@interface SBIconView : UIView
- (UIImage *)iconImageSnapshot;
@end

@interface SBHomeScreenWindow : UIWindow
@end

@interface JCIconRecord : NSObject
@property (nonatomic, strong) UIView *view;
@property (nonatomic, weak) UIView *origSuperview;
@property (nonatomic, assign) CGPoint origCenter;
@property (nonatomic, assign) CGPoint stageCenter;
@property (nonatomic, assign) CGAffineTransform origTransform;
@property (nonatomic, assign) CGFloat origAlpha;
@property (nonatomic, assign) CGFloat iconWidth;
@property (nonatomic, assign) uint8_t r, g, b;
@end
@implementation JCIconRecord
@end

@interface JCTile : NSObject
@property (nonatomic, strong) UIView *view;
@property (nonatomic, assign) BOOL isReal;
@property (nonatomic, assign) BOOL used;
@property (nonatomic, assign) CGPoint curPos;
@end
@implementation JCTile
@end

@interface JinColorIconsController : NSObject <PHPickerViewControllerDelegate, UIDocumentPickerDelegate>
@property (nonatomic, strong) UIView *stageView;
@property (nonatomic, strong) UIWindow *menuWindow;
@property (nonatomic, strong) UIWindow *hudWindow;
@property (nonatomic, strong) UILabel *hudLabel;
@property (nonatomic, strong) NSMutableArray<JCIconRecord *> *records;
@property (nonatomic, strong) NSMutableArray<NSMutableArray<JCTile *> *> *basePools;
@property (nonatomic, strong) NSMutableArray<NSMutableArray<JCTile *> *> *overlayPools;
@property (nonatomic, strong) CADisplayLink *displayLink;
@property (nonatomic, strong) AVAudioPlayer *audioPlayer;
@property (nonatomic, strong) NSArray<NSArray<NSNumber *> *> *frames;
@property (nonatomic, assign) NSInteger gridCols;
@property (nonatomic, assign) NSInteger gridRows;
@property (nonatomic, assign) double fps;
@property (nonatomic, assign) double duration;
@property (nonatomic, assign) BOOL clonePadding;
@property (nonatomic, assign) BOOL dualBlend;
@property (nonatomic, assign) BOOL playing;
@property (nonatomic, assign) NSInteger lastFrameIdx;
+ (instancetype)shared;
- (void)presentControlMenu;
- (void)startWithVideoURL:(NSURL *)url;
- (void)stopAnimated:(BOOL)animated;
@end

static void JCCollectIcons(UIView *root, NSMutableArray<UIView *> *out) {
    Class iconCls = NSClassFromString(@"SBIconView");
    if (!iconCls || !root) return;
    if ([root isKindOfClass:iconCls] && !root.hidden && root.bounds.size.width >= 36 && root.bounds.size.width <= 140) {
        [out addObject:root];
        return;
    }
    for (UIView *sub in root.subviews) JCCollectIcons(sub, out);
}

static void JCExtractAvgRGB(UIView *iconView, uint8_t *outR, uint8_t *outG, uint8_t *outB) {
    UIImage *img = nil;
    if ([iconView respondsToSelector:@selector(iconImageSnapshot)]) {
        img = [(SBIconView *)iconView iconImageSnapshot];
    }
    if (!img) {
        UIGraphicsImageRenderer *r = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(16, 16)];
        img = [r imageWithActions:^(UIGraphicsImageRendererContext *ctx) {
            [iconView drawViewHierarchyInRect:CGRectMake(0, 0, 16, 16) afterScreenUpdates:NO];
        }];
    }
    const int S = 16;
    uint8_t buf[S * S * 4] = {0};
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    CGContextRef cg = CGBitmapContextCreate(buf, S, S, 8, S * 4, cs, kCGImageAlphaPremultipliedLast);
    if (img.CGImage) CGContextDrawImage(cg, CGRectMake(0, 0, S, S), img.CGImage);
    CGContextRelease(cg);
    CGColorSpaceRelease(cs);

    long sr = 0, sg = 0, sb = 0, cnt = 0;
    for (int y = 2; y < S - 2; y++) {
        for (int x = 2; x < S - 2; x++) {
            int o = (y * S + x) * 4;
            if (buf[o + 3] < 32) continue;
            sr += buf[o]; sg += buf[o + 1]; sb += buf[o + 2]; cnt++;
        }
    }
    if (cnt > 0) {
        *outR = (uint8_t)(sr / cnt);
        *outG = (uint8_t)(sg / cnt);
        *outB = (uint8_t)(sb / cnt);
    } else {
        *outR = 128; *outG = 128; *outB = 128;
    }
}

@implementation JinColorIconsController

+ (instancetype)shared {
    static JinColorIconsController *inst = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        inst = [[self alloc] init];
        inst.gridCols = 10;
        inst.gridRows = 15;
        inst.fps = 12.0;
        inst.clonePadding = YES;
        inst.dualBlend = YES;
        inst.lastFrameIdx = -1;
    });
    return inst;
}

- (NSString *)cacheDir {
    NSString *dir = @"/var/mobile/Media/JinColorIcons/cache";
    [[NSFileManager defaultManager] createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    return dir;
}

- (UIWindow *)homeWindow {
    Class hwCls = NSClassFromString(@"SBHomeScreenWindow");
    for (UIScene *s in UIApplication.sharedApplication.connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        for (UIWindow *w in ((UIWindowScene *)s).windows) {
            if (hwCls && [w isKindOfClass:hwCls]) return w;
        }
    }
    return nil;
}

- (void)showHud:(NSString *)text {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.hudWindow) {
            CGRect sb = UIScreen.mainScreen.bounds;
            self.hudWindow = [[UIWindow alloc] initWithFrame:CGRectMake(0, 0, sb.size.width, 96)];
            self.hudWindow.windowLevel = UIWindowLevelAlert + 50;
            self.hudWindow.userInteractionEnabled = NO;
            self.hudWindow.backgroundColor = UIColor.clearColor;
            self.hudLabel = [[UILabel alloc] initWithFrame:CGRectMake(24, 52, sb.size.width - 48, 34)];
            self.hudLabel.textAlignment = NSTextAlignmentCenter;
            self.hudLabel.textColor = UIColor.whiteColor;
            self.hudLabel.backgroundColor = [UIColor colorWithWhite:0 alpha:0.78];
            self.hudLabel.font = [UIFont boldSystemFontOfSize:13];
            self.hudLabel.layer.cornerRadius = 12;
            self.hudLabel.clipsToBounds = YES;
            [self.hudWindow addSubview:self.hudLabel];
        }
        self.hudLabel.text = text;
        self.hudWindow.hidden = NO;
    });
}

- (void)hideHud {
    dispatch_async(dispatch_get_main_queue(), ^{
        self.hudWindow.hidden = YES;
    });
}

- (void)presentControlMenu {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.menuWindow) {
            self.menuWindow = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
            self.menuWindow.windowLevel = UIWindowLevelAlert + 100;
            self.menuWindow.rootViewController = [UIViewController new];
        }
        self.menuWindow.hidden = NO;
        [self.menuWindow makeKeyAndVisible];

        UIAlertController *sheet = [UIAlertController alertControllerWithTitle:@"JinColorIcons"
                                                                       message:@"実アプリアイコン移動＆半透明重ね合わせフルカラー動画"
                                                                preferredStyle:UIAlertControllerStyleActionSheet];
        [sheet addAction:[UIAlertAction actionWithTitle:@"写真ライブラリから動画を選択 (PHPicker)" style:UIAlertActionStyleDefault handler:^(UIAlertAction *a) {
            PHPickerConfiguration *c = [[PHPickerConfiguration alloc] init];
            c.selectionLimit = 1;
            c.filter = [PHPickerFilter videosFilter];
            PHPickerViewController *p = [[PHPickerViewController alloc] initWithConfiguration:c];
            p.delegate = self;
            [self.menuWindow.rootViewController presentViewController:p animated:YES completion:nil];
        }]];
        [sheet addAction:[UIAlertAction actionWithTitle:@"「ファイル」アプリから .mp4 を選択" style:UIAlertActionStyleDefault handler:^(UIAlertAction *a) {
            UIDocumentPickerViewController *dp = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeMovie, UTTypeMPEG4Movie] asCopy:YES];
            dp.delegate = self;
            [self.menuWindow.rootViewController presentViewController:dp animated:YES completion:nil];
        }]];
        if (self.playing) {
            [sheet addAction:[UIAlertAction actionWithTitle:@"停止して元の配置へ帰還" style:UIAlertActionStyleDestructive handler:^(UIAlertAction *a) {
                self.menuWindow.hidden = YES;
                [self stopAnimated:YES];
            }]];
        }
        [sheet addAction:[UIAlertAction actionWithTitle:@"キャンセル" style:UIAlertActionStyleCancel handler:^(UIAlertAction *a) {
            self.menuWindow.hidden = YES;
        }]];
        [self.menuWindow.rootViewController presentViewController:sheet animated:YES completion:nil];
    });
}

- (NSURL *)extractAudioURL:(NSURL *)videoURL {
    NSString *audioPath = [[self cacheDir] stringByAppendingPathComponent:[NSString stringWithFormat:@"%@.m4a", videoURL.lastPathComponent]];
    if ([[NSFileManager defaultManager] fileExistsAtPath:audioPath]) return [NSURL fileURLWithPath:audioPath];
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:videoURL options:nil];
    AVAssetExportSession *exp = [[AVAssetExportSession alloc] initWithAsset:asset presetName:AVAssetExportPresetAppleM4A];
    if (!exp) return videoURL;
    exp.outputURL = [NSURL fileURLWithPath:audioPath];
    exp.outputFileType = AVFileTypeAppleM4A;
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    [exp exportAsynchronouslyWithCompletionHandler:^{ dispatch_semaphore_signal(sem); }];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(25 * NSEC_PER_SEC)));
    return (exp.status == AVAssetExportSessionStatusCompleted) ? [NSURL fileURLWithPath:audioPath] : videoURL;
}

- (void)solveDualIconForR:(int)tr g:(int)tg b:(int)tb outA:(int *)outA outB:(int *)outB outAlpha100:(int *)outAlpha {
    NSInteger P = self.records.count;
    int bestA = 0; double bestErr = 1e12;
    for (NSInteger i = 0; i < P; i++) {
        JCIconRecord *r = self.records[i];
        double dr = tr - r.r, dg = tg - r.g, db = tb - r.b;
        double e = dr * dr + dg * dg + db * db;
        if (e < bestErr) { bestErr = e; bestA = (int)i; }
    }
    *outA = bestA; *outB = -1; *outAlpha = 0;
    if (!self.dualBlend || P < 2 || bestErr < 180.0) return;

    JCIconRecord *ca = self.records[bestA];
    double tx = tr - ca.r, ty = tg - ca.g, tz = tb - ca.b;
    double finalErr = bestErr;
    for (NSInteger j = 0; j < P; j++) {
        if (j == bestA) continue;
        JCIconRecord *cb = self.records[j];
        double dx = cb.r - ca.r, dy = cb.g - ca.g, dz = cb.b - ca.b;
        double denom = dx * dx + dy * dy + dz * dz;
        if (denom < 64.0) continue;
        double alpha = (tx * dx + ty * dy + tz * dz) / denom;
        if (alpha <= 0.08) continue;
        if (alpha > 0.75) alpha = 0.75;
        double er = tx - alpha * dx, eg = ty - alpha * dy, eb = tz - alpha * dz;
        double err = er * er + eg * eg + eb * eb;
        if (err < finalErr * 0.88) {
            finalErr = err;
            *outB = (int)j;
            *outAlpha = (int)llround(alpha * 100.0);
        }
    }
}

- (void)startWithVideoURL:(NSURL *)url {
    if (self.playing || !url) return;
    UIWindow *hw = [self homeWindow];
    if (!hw) return;

    self.stageView = [[UIView alloc] initWithFrame:hw.bounds];
    self.stageView.userInteractionEnabled = NO;
    self.stageView.backgroundColor = UIColor.clearColor;
    [hw addSubview:self.stageView];

    NSMutableArray<UIView *> *found = [NSMutableArray array];
    JCCollectIcons(hw, found);
    self.records = [NSMutableArray array];
    self.basePools = [NSMutableArray array];
    self.overlayPools = [NSMutableArray array];

    for (UIView *iv in found) {
        if (!iv.superview) continue;
        JCIconRecord *rec = [JCIconRecord new];
        rec.view = iv;
        rec.origSuperview = iv.superview;
        rec.origCenter = iv.center;
        rec.origTransform = iv.transform;
        rec.origAlpha = iv.alpha;
        rec.iconWidth = iv.bounds.size.width ?: 60.0;
        uint8_t r = 128, g = 128, b = 128;
        JCExtractAvgRGB(iv, &r, &g, &b);
        rec.r = r; rec.g = g; rec.b = b;

        CGPoint pt = [iv.superview convertPoint:iv.center toView:self.stageView];
        rec.stageCenter = pt;
        [iv removeFromSuperview];
        [self.stageView addSubview:iv];
        iv.center = pt;

        [self.records addObject:rec];
        JCTile *t = [JCTile new];
        t.view = iv; t.isReal = YES; t.curPos = pt;
        [self.basePools addObject:[NSMutableArray arrayWithObject:t]];
        [self.overlayPools addObject:[NSMutableArray array]];
    }
    if (!self.records.count) return;

    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSString *cachePath = [[self cacheDir] stringByAppendingPathComponent:
            [NSString stringWithFormat:@"%@_%ldx%ld_%.0f_%lu.json", url.lastPathComponent, (long)self.gridCols, (long)self.gridRows, self.fps, (unsigned long)self.records.count]];
        NSDictionary *data = nil;
        NSData *raw = [NSData dataWithContentsOfFile:cachePath];
        if (raw) data = [NSJSONSerialization JSONObjectWithData:raw options:0 error:nil];

        if (!data) {
            AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:nil];
            double dur = CMTimeGetSeconds(asset.duration);
            NSInteger total = MIN(3600, MAX(1, (NSInteger)floor(dur * self.fps)));
            AVAssetImageGenerator *gen = [AVAssetImageGenerator assetImageGeneratorWithAsset:asset];
            gen.appliesPreferredTrackTransform = YES;
            gen.maximumSize = CGSizeMake(self.gridCols * 2, self.gridRows * 2);
            gen.requestedTimeToleranceBefore = kCMTimeZero;
            gen.requestedTimeToleranceAfter = kCMTimeZero;

            int W = (int)self.gridCols, H = (int)self.gridRows;
            uint8_t *buf = (uint8_t *)calloc(W * H * 4, 1);
            CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
            CGContextRef ctx = CGBitmapContextCreate(buf, W, H, 8, W * 4, cs, kCGImageAlphaPremultipliedLast);
            NSMutableArray *frames = [NSMutableArray arrayWithCapacity:total];

            for (NSInteger f = 0; f < total; f++) {
                if (f % 10 == 0) [self showHud:[NSString stringWithFormat:@"JinColorIcons: 解析中 %ld%% (%ld/%ld)", (long)(f * 100 / total), (long)f, (long)total]];
                CMTime t = CMTimeMakeWithSeconds((double)f / self.fps, 1000);
                CGImageRef img = [gen copyCGImageAtTime:t actualTime:NULL error:nil];
                if (img) { CGContextDrawImage(ctx, CGRectMake(0, 0, W, H), img); CGImageRelease(img); }
                NSMutableArray *arr = [NSMutableArray arrayWithCapacity:W * H * 3];
                for (int y = 0; y < H; y++) {
                    for (int x = 0; x < W; x++) {
                        int o = (y * W + x) * 4;
                        int aIdx = 0, bIdx = -1, a100 = 0;
                        [self solveDualIconForR:buf[o] g:buf[o + 1] b:buf[o + 2] outA:&aIdx outB:&bIdx outAlpha100:&a100];
                        [arr addObject:@(aIdx)]; [arr addObject:@(bIdx)]; [arr addObject:@(a100)];
                    }
                }
                [frames addObject:arr];
            }
            CGContextRelease(ctx); CGColorSpaceRelease(cs); free(buf);
            data = @{ @"fps": @(self.fps), @"duration": @(dur), @"frames": frames };
            NSData *json = [NSJSONSerialization dataWithJSONObject:data options:0 error:nil];
            if (json) [json writeToFile:cachePath atomically:YES];
        }

        NSURL *audioURL = [self extractAudioURL:url];
        [self hideHud];

        dispatch_async(dispatch_get_main_queue(), ^{
            self.frames = data[@"frames"];
            self.duration = [data[@"duration"] doubleValue];
            self.lastFrameIdx = -1;
            [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback withOptions:AVAudioSessionCategoryOptionMixWithOthers error:nil];
            [[AVAudioSession sharedInstance] setActive:YES error:nil];
            self.audioPlayer = [[AVAudioPlayer alloc] initWithContentsOfURL:audioURL error:nil];
            [self.audioPlayer prepareToPlay];
            [self.audioPlayer play];

            self.playing = YES;
            self.displayLink = [CADisplayLink displayLinkWithTarget:self selector:@selector(onDisplayLink:)];
            [self.displayLink addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
        });
    });
}

- (JCTile *)borrowTileForIndex:(NSInteger)idx overlay:(BOOL)overlay {
    NSMutableArray<JCTile *> *pool = overlay ? self.overlayPools[idx] : self.basePools[idx];
    for (JCTile *t in pool) { if (!t.used) { t.used = YES; return t; } }
    if (!self.clonePadding && !overlay) return nil;
    JCIconRecord *rec = self.records[idx];
    UIView *snap = [rec.view snapshotViewAfterScreenUpdates:NO];
    if (!snap) return nil;
    snap.userInteractionEnabled = NO;
    snap.center = rec.stageCenter;
    [self.stageView addSubview:snap];
    JCTile *t = [JCTile new];
    t.view = snap; t.isReal = NO; t.used = YES; t.curPos = rec.stageCenter;
    [pool addObject:t];
    return t;
}

- (void)onDisplayLink:(CADisplayLink *)link {
    if (!self.playing || !self.frames.count) return;
    double t = self.audioPlayer ? self.audioPlayer.currentTime : 0.0;
    if (t >= self.duration - 0.05 || (self.audioPlayer && !self.audioPlayer.isPlaying && t > 0.2)) {
        [self stopAnimated:YES];
        return;
    }
    NSInteger fIdx = MIN((NSInteger)self.frames.count - 1, MAX(0, (NSInteger)floor(t * self.fps)));
    if (fIdx == self.lastFrameIdx) return;
    self.lastFrameIdx = fIdx;

    for (NSMutableArray<JCTile *> *p in self.basePools) for (JCTile *tile in p) tile.used = NO;
    for (NSMutableArray<JCTile *> *p in self.overlayPools) for (JCTile *tile in p) tile.used = NO;

    NSArray<NSNumber *> *frame = self.frames[fIdx];
    CGRect b = self.stageView.bounds;
    CGFloat cellW = (b.size.width - 20.0) / self.gridCols;
    CGFloat cellH = (b.size.height - 182.0) / self.gridRows;
    CGFloat scale = MIN(1.0, MAX(0.18, (MIN(cellW, cellH) * 1.06) / (self.records.firstObject.iconWidth ?: 60.0)));

    NSUInteger k = 0;
    for (NSInteger gy = 0; gy < self.gridRows; gy++) {
        CGFloat cy = 86.0 + (gy + 0.5) * cellH;
        for (NSInteger gx = 0; gx < self.gridCols; gx++) {
            CGFloat cx = 10.0 + (gx + 0.5) * cellW;
            int aIdx = [frame[k++] intValue], bIdx = [frame[k++] intValue], a100 = [frame[k++] intValue];

            JCTile *base = [self borrowTileForIndex:aIdx overlay:NO];
            if (base) {
                base.curPos = CGPointMake(cx, cy);
                base.view.hidden = NO;
                base.view.center = base.curPos;
                base.view.transform = CGAffineTransformMakeScale(scale, scale);
                base.view.alpha = 1.0;
            }
            if (bIdx >= 0 && a100 > 5 && self.dualBlend) {
                JCTile *ov = [self borrowTileForIndex:bIdx overlay:YES];
                if (ov) {
                    ov.curPos = CGPointMake(cx, cy);
                    ov.view.hidden = NO;
                    ov.view.center = ov.curPos;
                    ov.view.transform = CGAffineTransformMakeScale(scale, scale);
                    ov.view.alpha = a100 / 100.0;
                    [self.stageView bringSubviewToFront:ov.view];
                }
            }
        }
    }
    for (NSMutableArray<JCTile *> *p in self.basePools) for (JCTile *tile in p) if (!tile.used) { tile.view.hidden = YES; tile.view.alpha = 0; }
    for (NSMutableArray<JCTile *> *p in self.overlayPools) for (JCTile *tile in p) if (!tile.used) { tile.view.hidden = YES; tile.view.alpha = 0; }
}

- (void)stopAnimated:(BOOL)animated {
    if (!self.playing && !self.records.count) return;
    self.playing = NO;
    [self.displayLink invalidate]; self.displayLink = nil;
    [self.audioPlayer stop]; self.audioPlayer = nil;

    for (NSMutableArray<JCTile *> *p in self.overlayPools) for (JCTile *t in p) [t.view removeFromSuperview];
    for (NSMutableArray<JCTile *> *p in self.basePools) for (JCTile *t in p) if (!t.isReal) [t.view removeFromSuperview];

    NSArray<JCIconRecord *> *recs = [self.records copy];
    UIView *stage = self.stageView;
    self.records = nil; self.basePools = nil; self.overlayPools = nil; self.stageView = nil;

    void (^restore)(void) = ^{
        for (JCIconRecord *r in recs) {
            [r.view removeFromSuperview];
            r.view.hidden = NO;
            r.view.transform = r.origTransform;
            r.view.center = r.origCenter;
            r.view.alpha = r.origAlpha;
            if (r.origSuperview) [r.origSuperview addSubview:r.view];
        }
        [stage removeFromSuperview];
    };

    if (!animated) { restore(); return; }
    [UIView animateWithDuration:0.85 delay:0 usingSpringWithDamping:0.78 initialSpringVelocity:0.6 options:0 animations:^{
        for (JCIconRecord *r in recs) {
            r.view.hidden = NO;
            r.view.center = r.stageCenter;
            r.view.transform = r.origTransform;
            r.view.alpha = r.origAlpha;
        }
    } completion:^(BOOL finished) { restore(); }];
}

- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
    [picker dismissViewControllerAnimated:YES completion:^{ self.menuWindow.hidden = YES; }];
    if (!results.count) return;
    [results.firstObject.itemProvider loadFileRepresentationForTypeIdentifier:@"public.movie" completionHandler:^(NSURL *url, NSError *err) {
        if (!url) return;
        NSString *dest = @"/var/mobile/Media/JinColorIcons/picked.mov";
        [[NSFileManager defaultManager] createDirectoryAtPath:@"/var/mobile/Media/JinColorIcons" withIntermediateDirectories:YES attributes:nil error:nil];
        [[NSFileManager defaultManager] removeItemAtPath:dest error:nil];
        [[NSFileManager defaultManager] copyItemAtURL:url toURL:[NSURL fileURLWithPath:dest] error:nil];
        dispatch_async(dispatch_get_main_queue(), ^{ [self startWithVideoURL:[NSURL fileURLWithPath:dest]]; });
    }];
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    self.menuWindow.hidden = YES;
    if (urls.firstObject) [self startWithVideoURL:urls.firstObject];
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    self.menuWindow.hidden = YES;
}

@end

// Status bar long-press gesture hook to open JinColorIcons control menu on SpringBoard
%hook UIStatusBarWindow
- (void)didMoveToSuperview {
    %orig;
    static BOOL installed = NO;
    if (!installed) {
        installed = YES;
        UILongPressGestureRecognizer *lp = [[UILongPressGestureRecognizer alloc] initWithTarget:[JinColorIconsController shared] action:@selector(presentControlMenu)];
        lp.minimumPressDuration = 0.7;
        [self addGestureRecognizer:lp];
    }
}
%end
