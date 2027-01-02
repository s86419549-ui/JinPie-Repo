ARCHS = arm64 arm64e
TARGET := iphone:clang:latest:17.0
INSTALL_TARGET_PROCESSES = SpringBoard

include $(THEOS)/makefiles/common.mk

TWEAK_NAME = JinColorIcons
JinColorIcons_FILES = Tweak.xm
JinColorIcons_CFLAGS = -fobjc-arc -O2
JinColorIcons_FRAMEWORKS = UIKit Foundation CoreGraphics CoreMedia AVFoundation QuartzCore Photos PhotosUI UniformTypeIdentifiers

include $(THEOS_MAKE_PATH)/tweak.mk
