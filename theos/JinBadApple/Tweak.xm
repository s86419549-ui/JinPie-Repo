// JinBadApple - Objective-C / Theos SpringBoard Tweak (.dylib)
// Animates real SBIconView app icons (+ lightweight snapshot clones) to reproduce Bad Apple!!
// or any .mp4/.mov silhouette with on-device AVAssetImageGenerator + CoreGraphics analysis,
// disk cache, AVAudioPlayer BGM sync, CADisplayLink rendering, and spring return-to-grid.

#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <QuartzCore/QuartzCore.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <notify.h>

@interface SBIconView : UIView
@end

@interface SBHomeScreenWindow : UIWindow
@end

@interface JBActor : NSObject
@property (nonatomic, strong) UIView *view;
@property (nonatomic, assign) BOOL isReal;
@property (nonatomic, weak) UIView *origSuperview;
@property (nonatomic, assign) CGPoint origCenter;
@property (nonatomic, assign) CGAffineTransform origTransform;
@property (nonatomic, assign) CGFloat origAlpha;
@property (nonatomic, assign) CGPoint curPos;
@property (nonatomic, assign) CGFloat curScale;
@property (nonatomic, assign) CGFloat curRot;
@end
@implementation JBActor
@end

@interface JinBadAppleController : NSObject <UIDocumentPickerDelegate>
@property (nonatomic, strong) UIView *stageView;
@property (nonatomic, strong) UIWindow *pickerWindow;
@property (nonatomic, strong) NSMutableArray<JBActor *> *actors;
@property (nonatomic, strong) CADisplayLink *displayLink;
@property (nonatomic, strong) AVAudioPlayer *audioPlayer;
@property (nonatomic, strong) NSArray<NSArray<NSNumber *> *> *frames;
@property (nonatomic, assign) double fps;
@property (nonatomic, assign) double duration;
@property (nonatomic, assign) NSInteger targetIconCount;
@property (nonatomic, assign) CGFloat iconScale;
@property (nonatomic, assign) BOOL playing;
+ (instancetype)shared;
- (void)startWithVideoURL:(NSURL *)url;
- (void)stopAnimated:(BOOL)animated;
@end

static void JBCollectIconViews(UIView *root, NSMutableArray<UIView *> *out) {
    Class iconCls = NSClassFromString(@"SBIconView");
    if (!iconCls || !root) return;
    if ([root isKindOfClass:iconCls] && !root.hidden && root.bounds.size.width >= 36 && root.bounds.size.width <= 140) {
        [out addObject:root];
        return;
    }
    for (UIView *sub in root.subviews) {
        JBCollectIconViews(sub, out);
    }
}

@implementation JinBadAppleController

+ (instancetype)shared {
    static JinBadAppleController *inst = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        inst = [[self alloc] init];
        inst.targetIconCount = 96;
        inst.iconScale = 0.42;
        inst.fps = 15.0;
    });
    return inst;
}

- (NSString *)cacheDir {
    NSString *dir = @"/var/mobile/Media/JinBadApple/cache";
    [[NSFileManager defaultManager] createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    return dir;
}

- (NSURL *)extractAudioIfNeededFromVideo:(NSURL *)videoURL {
    NSString *audioPath = [[self cacheDir] stringByAppendingPathComponent:
        [NSString stringWithFormat:@"%@.m4a", videoURL.lastPathComponent]];
    if ([[NSFileManager defaultManager] fileExistsAtPath:audioPath]) {
        return [NSURL fileURLWithPath:audioPath];
    }
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:videoURL options:nil];
    AVAssetExportSession *exporter = [[AVAssetExportSession alloc] initWithAsset:asset presetName:AVAssetExportPresetAppleM4A];
    if (!exporter) return videoURL;
    exporter.outputURL = [NSURL fileURLWithPath:audioPath];
    exporter.outputFileType = AVFileTypeAppleM4A;
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    [exporter exportAsynchronouslyWithCompletionHandler:^{ dispatch_semaphore_signal(sem); }];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(20 * NSEC_PER_SEC)));
    return (exporter.status == AVAssetExportSessionStatusCompleted) ? [NSURL fileURLWithPath:audioPath] : videoURL;
}

- (NSDictionary *)analyzeOrLoadVideo:(NSURL *)videoURL {
    NSString *cachePath = [[self cacheDir] stringByAppendingPathComponent:
        [NSString stringWithFormat:@"%@_%ld_%.0f.json", videoURL.lastPathComponent, (long)self.targetIconCount, self.fps]];
    NSData *cached = [NSData dataWithContentsOfFile:cachePath];
    if (cached) {
        NSDictionary *dict = [NSJSONSerialization JSONObjectWithData:cached options:0 error:nil];
        if ([dict[@"frames"] isKindOfClass:[NSArray class]]) return dict;
    }

    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:videoURL options:nil];
    double dur = CMTimeGetSeconds(asset.duration);
    if (!isfinite(dur) || dur <= 0.1) return nil;

    AVAssetImageGenerator *gen = [AVAssetImageGenerator assetImageGeneratorWithAsset:asset];
    gen.appliesPreferredTrackTransform = YES;
    gen.maximumSize = CGSizeMake(48, 48);
    gen.requestedTimeToleranceBefore = kCMTimeZero;
    gen.requestedTimeToleranceAfter = kCMTimeZero;

    const int W = 40, H = 40;
    uint8_t *buf = (uint8_t *)calloc(W * H, 1);
    CGColorSpaceRef gray = CGColorSpaceCreateDeviceGray();
    CGContextRef ctx = CGBitmapContextCreate(buf, W, H, 8, W, gray, kCGImageAlphaNone);

    NSInteger total = MIN(5400, MAX(1, (NSInteger)floor(dur * self.fps)));
    NSMutableArray *frames = [NSMutableArray arrayWithCapacity:total];
    NSArray<NSNumber *> *prev = nil;

    for (NSInteger f = 0; f < total; f++) {
        CMTime t = CMTimeMakeWithSeconds((double)f / self.fps, 1000);
        CGImageRef img = [gen copyCGImageAtTime:t actualTime:NULL error:nil];
        NSMutableArray<NSValue *> *hits = [NSMutableArray array];
        if (img) {
            CGContextDrawImage(ctx, CGRectMake(0, 0, W, H), img);
            CGImageRelease(img);
            for (int y = 0; y < H; y++) {
                for (int x = 0; x < W; x++) {
                    if (buf[y * W + x] <= 128) {
                        [hits addObject:[NSValue valueWithCGPoint:CGPointMake((x + 0.5) * 1000.0 / W, (y + 0.5) * 1000.0 / H)]];
                    }
                }
            }
        }

        // Uniform sample to targetIconCount + greedy nearest-neighbor matching to prev frame
        NSMutableArray<NSValue *> *sampled = [NSMutableArray arrayWithCapacity:self.targetIconCount];
        if (hits.count <= (NSUInteger)self.targetIconCount) {
            [sampled addObjectsFromArray:hits];
        } else {
            double step = (double)hits.count / (double)self.targetIconCount;
            for (NSInteger i = 0; i < self.targetIconCount; i++) {
                [sampled addObject:hits[(NSUInteger)floor(i * step)]];
            }
        }

        NSMutableArray<NSNumber *> *flat = [NSMutableArray arrayWithCapacity:self.targetIconCount * 2];
        BOOL *used = (BOOL *)calloc(MAX(1, sampled.count), sizeof(BOOL));
        for (NSInteger i = 0; i < self.targetIconCount; i++) {
            if (i >= (NSInteger)sampled.count) {
                [flat addObject:@(-1)]; [flat addObject:@(-1)];
                continue;
            }
            double px = prev ? [prev[i * 2] doubleValue] : 500.0;
            double py = prev ? [prev[i * 2 + 1] doubleValue] : 500.0;
            NSInteger bestJ = -1; double bestD = 1e12;
            for (NSUInteger j = 0; j < sampled.count; j++) {
                if (used[j]) continue;
                CGPoint p = [sampled[j] CGPointValue];
                double d = (p.x - px) * (p.x - px) + (p.y - py) * (p.y - py);
                if (d < bestD) { bestD = d; bestJ = (NSInteger)j; if (d < 400.0) break; }
            }
            if (bestJ >= 0) {
                used[bestJ] = YES;
                CGPoint p = [sampled[bestJ] CGPointValue];
                [flat addObject:@((int)llround(p.x))];
                [flat addObject:@((int)llround(p.y))];
            } else {
                [flat addObject:@(-1)]; [flat addObject:@(-1)];
            }
        }
        free(used);
        [frames addObject:flat];
        prev = flat;
    }

    CGContextRelease(ctx);
    CGColorSpaceRelease(gray);
    free(buf);

    NSDictionary *result = @{ @"fps": @(self.fps), @"duration": @(dur), @"frames": frames };
    NSData *json = [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
    if (json) [json writeToFile:cachePath atomically:YES];
    return result;
}

- (UIWindow *)homeWindow {
    Class hwCls = NSClassFromString(@"SBHomeScreenWindow");
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        for (UIWindow *w in ((UIWindowScene *)scene).windows) {
            if (hwCls && [w isKindOfClass:hwCls]) return w;
        }
    }
    return nil;
}

- (void)startWithVideoURL:(NSURL *)url {
    if (self.playing || !url) return;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSDictionary *data = [self analyzeOrLoadVideo:url];
        NSURL *audioURL = [self extractAudioIfNeededFromVideo:url];
        if (!data) return;
        dispatch_async(dispatch_get_main_queue(), ^{
            UIWindow *hw = [self homeWindow];
            if (!hw) return;

            self.frames = data[@"frames"];
            self.fps = [data[@"fps"] doubleValue] ?: 15.0;
            self.duration = [data[@"duration"] doubleValue];

            self.stageView = [[UIView alloc] initWithFrame:hw.bounds];
            self.stageView.userInteractionEnabled = NO;
            self.stageView.backgroundColor = UIColor.clearColor;
            [hw addSubview:self.stageView];

            NSMutableArray<UIView *> *found = [NSMutableArray array];
            JBCollectIconViews(hw, found);
            self.actors = [NSMutableArray array];

            for (UIView *iv in found) {
                if (!iv.superview) continue;
                JBActor *a = [JBActor new];
                a.view = iv;
                a.isReal = YES;
                a.origSuperview = iv.superview;
                a.origCenter = iv.center;
                a.origTransform = iv.transform;
                a.origAlpha = iv.alpha;
                CGPoint pt = [iv.superview convertPoint:iv.center toView:self.stageView];
                [iv removeFromSuperview];
                [self.stageView addSubview:iv];
                iv.center = pt;
                a.curPos = pt;
                a.curScale = 1.0;
                [self.actors addObject:a];
            }

            NSUInteger realCount = self.actors.count;
            NSUInteger rIdx = 0;
            while (realCount > 0 && (NSInteger)self.actors.count < self.targetIconCount) {
                JBActor *src = self.actors[rIdx++ % realCount];
                UIView *snap = [src.view snapshotViewAfterScreenUpdates:NO];
                if (!snap) break;
                snap.userInteractionEnabled = NO;
                snap.center = src.curPos;
                snap.alpha = 0.0;
                [self.stageView addSubview:snap];
                JBActor *clone = [JBActor new];
                clone.view = snap;
                clone.isReal = NO;
                clone.curPos = src.curPos;
                clone.curScale = 0.2;
                [self.actors addObject:clone];
            }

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

- (void)onDisplayLink:(CADisplayLink *)link {
    if (!self.playing || !self.frames.count) return;
    double t = self.audioPlayer ? self.audioPlayer.currentTime : 0.0;
    if (t >= self.duration - 0.05 || (self.audioPlayer && !self.audioPlayer.isPlaying && t > 0.2)) {
        [self stopAnimated:YES];
        return;
    }

    double fFloat = t * self.fps;
    NSUInteger f0 = MIN(self.frames.count - 1, (NSUInteger)MAX(0, floor(fFloat)));
    NSUInteger f1 = MIN(self.frames.count - 1, f0 + 1);
    double frac = fFloat - f0;

    NSArray<NSNumber *> *a0 = self.frames[f0];
    NSArray<NSNumber *> *a1 = self.frames[f1];
    CGRect b = self.stageView.bounds;
    CGFloat drawW = b.size.width - 24.0;
    CGFloat drawH = b.size.height - 200.0;

    for (NSUInteger i = 0; i < self.actors.count; i++) {
        JBActor *a = self.actors[i];
        double x0 = [a0[i * 2] doubleValue], y0 = [a0[i * 2 + 1] doubleValue];
        double x1 = [a1[i * 2] doubleValue], y1 = [a1[i * 2 + 1] doubleValue];
        CGPoint target; CGFloat tScale, tAlpha;
        if (x0 >= 0 && x1 >= 0) {
            target = CGPointMake(12.0 + ((x0 + (x1 - x0) * frac) / 1000.0) * drawW,
                                 90.0 + ((y0 + (y1 - y0) * frac) / 1000.0) * drawH);
            tScale = self.iconScale; tAlpha = 1.0;
        } else {
            target = CGPointMake(12.0 + ((i % 12) / 11.0) * drawW, b.size.height - 42.0);
            tScale = 0.14; tAlpha = a.isReal ? 0.25 : 0.0;
        }
        CGFloat dx = target.x - a.curPos.x, dy = target.y - a.curPos.y;
        a.curPos = CGPointMake(a.curPos.x + dx * 0.42, a.curPos.y + dy * 0.42);
        a.curScale += (tScale - a.curScale) * 0.35;
        CGFloat tRot = MAX(-0.45, MIN(0.45, dx * 0.012));
        a.curRot += (tRot - a.curRot) * 0.30;
        a.view.center = a.curPos;
        a.view.transform = CGAffineTransformRotate(CGAffineTransformMakeScale(a.curScale, a.curScale), a.curRot);
        a.view.alpha = tAlpha;
    }
}

- (void)stopAnimated:(BOOL)animated {
    if (!self.playing) return;
    self.playing = NO;
    [self.displayLink invalidate]; self.displayLink = nil;
    [self.audioPlayer stop]; self.audioPlayer = nil;

    NSArray<JBActor *> *actorsCopy = [self.actors copy];
    UIView *stage = self.stageView;
    self.actors = nil; self.stageView = nil;

    void (^restore)(void) = ^{
        for (JBActor *a in actorsCopy) {
            [a.view removeFromSuperview];
            if (a.isReal && a.origSuperview) {
                a.view.transform = a.origTransform;
                a.view.center = a.origCenter;
                a.view.alpha = a.origAlpha;
                [a.origSuperview addSubview:a.view];
            }
        }
        [stage removeFromSuperview];
    };

    if (!animated) { restore(); return; }

    [UIView animateWithDuration:0.85 delay:0 usingSpringWithDamping:0.78 initialSpringVelocity:0.6 options:0 animations:^{
        for (JBActor *a in actorsCopy) {
            if (a.isReal && a.origSuperview) {
                a.view.center = [a.origSuperview convertPoint:a.origCenter toView:stage];
                a.view.transform = a.origTransform;
                a.view.alpha = a.origAlpha;
            } else {
                a.view.alpha = 0.0;
            }
        }
    } completion:^(BOOL finished) {
        restore();
    }];
}

- (void)presentDocumentPicker {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.pickerWindow) {
            UIWindowScene *scene = nil;
            for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
                if ([s isKindOfClass:[UIWindowScene class]] && s.activationState == UISceneActivationStateForegroundActive) {
                    scene = (UIWindowScene *)s;
                    break;
                }
            }
            self.pickerWindow = scene ? [[UIWindow alloc] initWithWindowScene:scene]
                                      : [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];
            self.pickerWindow.windowLevel = UIWindowLevelAlert + 50;
            self.pickerWindow.rootViewController = [UIViewController new];
        }
        self.pickerWindow.hidden = NO;
        [self.pickerWindow makeKeyAndVisible];
        UIDocumentPickerViewController *dp = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeMovie, UTTypeMPEG4Movie, UTTypeQuickTimeMovie] asCopy:YES];
        dp.delegate = self;
        dp.allowsMultipleSelection = NO;
        dp.modalPresentationStyle = UIModalPresentationFullScreen;
        [self.pickerWindow.rootViewController presentViewController:dp animated:YES completion:nil];
    });
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    self.pickerWindow.hidden = YES;
    NSURL *url = urls.firstObject;
    if (!url) return;
    BOOL accessed = [url startAccessingSecurityScopedResource];
    NSString *dir = @"/var/mobile/Media/JinBadApple";
    [[NSFileManager defaultManager] createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    NSString *ext = url.pathExtension.length ? url.pathExtension.lowercaseString : @"mp4";
    NSString *dest = [dir stringByAppendingPathComponent:[NSString stringWithFormat:@"badapple.%@", ext]];
    [[NSFileManager defaultManager] removeItemAtPath:dest error:nil];
    [[NSFileManager defaultManager] copyItemAtURL:url toURL:[NSURL fileURLWithPath:dest] error:nil];
    if (accessed) [url stopAccessingSecurityScopedResource];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self startWithVideoURL:[NSURL fileURLWithPath:dest]];
    });
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    self.pickerWindow.hidden = YES;
}

@end

%ctor {
    int token = 0;
    notify_register_dispatch("com.jinbadapple.icons/toggle", &token, dispatch_get_main_queue(), ^(int t) {
        JinBadAppleController *c = [JinBadAppleController shared];
        if (c.playing) [c stopAnimated:YES];
        else [c startWithVideoURL:[NSURL fileURLWithPath:@"/var/mobile/Media/JinBadApple/badapple.mp4"]];
    });
}
