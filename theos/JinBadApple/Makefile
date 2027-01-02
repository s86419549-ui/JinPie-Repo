ARCHS = arm64 arm64e
TARGET := iphone:clang:latest:17.0
INSTALL_TARGET_PROCESSES = SpringBoard

include $(THEOS)/makefiles/common.mk

TWEAK_NAME = JinBadApple
JinBadApple_FILES = Tweak.xm
JinBadApple_CFLAGS = -fobjc-arc -O2
JinBadApple_FRAMEWORKS = UIKit Foundation CoreGraphics CoreMedia AVFoundation QuartzCore UniformTypeIdentifiers

include $(THEOS_MAKE_PATH)/tweak.mk
