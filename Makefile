# Celest. Quick tests: make -f quick.mk quick. The engine by hand: make site ADDRESS=...
include dependencies.lock
FICSH_ROOT ?= $(HOME)/Desktop/FicshScript
FICSHC ?= $(if $(wildcard $(FICSH_ROOT)/build/ficshc),$(FICSH_ROOT)/build/ficshc,ficshc)
LOPIX_LIBS_REPO ?= ../lopix-libs
MEMORY ?= fast
BUILD := build/$(MEMORY)
LIBS := build/lopix-libs-$(LOPIX_LIBS_REV)
AUDIT := --mem-warnings-as-errors --mem-strict-static -Wmem-unchecked-alloc
FLAGS ?= -O2 --memory=$(MEMORY)
COMPILE = $(FICSHC) $(INSTEAD) -I src -I tests -I engine -I $(LIBS)/src -I $(FICSH_ROOT) $(FLAGS)
SOURCES = $(shell find src fetch agent -name '*.fsc') $(wildcard helper/*)
# engine/pin.tsv is the only place that names the engine.
pin = $(shell sed -n 's/^$(1)\t//p' engine/pin.tsv)
ENGINE_VERSION := $(call pin,version)
# Share the engine cache across Git worktrees. An unpacked archive has its own cache.
CHECKOUT := $(CURDIR)
ifneq ($(wildcard .git),)
CHECKOUT := $(abspath $(dir $(shell git rev-parse --path-format=absolute --git-common-dir)))
endif
ENGINES ?= $(CHECKOUT)/build/engine
SIBLINGS := $(abspath $(CHECKOUT)/..)/
ENGINE := $(ENGINES)/$(ENGINE_VERSION)
ENGINE_SOURCE := $(ENGINES)/source-$(ENGINE_VERSION)
unexport DISPLAY XAUTHORITY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
ISOLATE = bwrap --die-with-parent --unshare-all $(NETWORK) --clearenv --ro-bind /usr /usr --ro-bind /etc /etc \
	--ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --dev /dev --proc /proc --ro-bind /sys /sys --tmpfs /tmp \
	--dir /tmp/home --dir /tmp/run --setenv HOME /tmp/home --setenv XDG_CONFIG_HOME /tmp/home --setenv XDG_CACHE_HOME /tmp/home \
	--setenv XDG_RUNTIME_DIR /tmp/run --setenv PATH /usr/bin --setenv LANG C.UTF-8 --setenv LOPIX_ISOLATED 1 --setenv LOPIX_APP_MOTION $(or $(MOTION),0) $(TRACE) \
	$(SUITE)
SUITE = --ro-bind $(abspath $(BUILD)) /suite
# For tests with certificates of their own: a file of the test in the place of those that this computer trusts.
OWN_ROOTS = --bind $(abspath $(BUILD)/$(@F).pem) $(realpath /etc/ssl/certs/ca-certificates.crt)
WITH_ENGINE = --ro-bind $(ENGINE) /opt/ladybird --setenv LOPIX_CELEST_ENGINE /opt/ladybird --ro-bind $(abspath tests/pages) /pages

.PHONY: all protocol check clean site engine engine-pin engine-report source types-accept pages drag extension tried two store-try lopix-celest run window window-crash window-ask window-essentials window-secure window-blocking blocking-try window-sound window-unseen window-rates window-tabs window-behind window-notices window-rights window-kept window-websites window-extensions window-popup window-helper helper-try window-drag window-paste window-look look-pages look-shortcuts look-import look-blocking look-marks look-custom look-tabs look-split window-split window-keys window-import window-custom window-pages window-dns window-search site-window install install-celest install-engine window-installed
all: $(BUILD)/tests/engine/site $(BUILD)/fetch/lopix-celest-fetch $(BUILD)/agent/lopix-celest-agent
$(BUILD)/%.pem:
	mkdir -p $(@D)
	touch $@
# The generated files are part of the repository: an engine update shows what changed.
protocol: build/tools/protocol
	$< write $(ENGINE_SOURCE) src/protocol
check: build/tools/protocol
	$< check $(ENGINE_SOURCE)
types-accept: build/tools/protocol
	$< accept $(ENGINE_SOURCE)
build/tools/protocol: $(wildcard engine/tools/*.fsc)
	mkdir -p $(@D)
	$(FICSHC) -O2 --mem-warnings-as-errors -I engine -I $(FICSH_ROOT) engine/tools/protocol.fsc -o $@

# ---- The browser engine ----
FETCH = curl --fail --silent --show-error --location --proto =https --proto-redir =https
LADYBIRD := https://github.com/LadybirdBrowser/ladybird.git
PACKAGE = $(ENGINES)/$(notdir $(call pin,address))
# The .ipc files that the Hub's messages need, and the C++ in engine/types.tsv.
SOURCE_FOLDERS := AK Meta Services/Hub UI $(addprefix Libraries/,LibCompositing LibCore LibGfx LibHTTP LibIPC LibScreenCapture LibURL \
	LibWeb/Bindings LibWeb/ContentSecurityPolicy LibWeb/DOM LibWeb/HTML LibWeb/MediaSession LibWeb/NotificationsAPI \
	LibWebCommon LibWebView)
VERIFY := build/verify
# Writes engine/pin.tsv for another release: make engine-pin VERSION=2026.53.0
engine-pin: build/tools/protocol
	$(FETCH) https://download.ladybird.org/releases.json -o build/releases.json
	git ls-remote $(LADYBIRD) 'refs/tags/$(VERSION)' 'refs/tags/$(VERSION)^{}' >build/tags
	$< pin '$(VERSION)' build/releases.json build/tags
source: $(ENGINE_SOURCE)/.git
$(ENGINE_SOURCE)/.git:
	rm -rf $(ENGINE_SOURCE).new
	git init --quiet $(ENGINE_SOURCE).new
	git -C $(ENGINE_SOURCE).new remote add origin $(LADYBIRD)
	git -C $(ENGINE_SOURCE).new sparse-checkout set $(SOURCE_FOLDERS)
	git -C $(ENGINE_SOURCE).new fetch --quiet --depth 1 --filter=blob:none origin $(call pin,commit)
	git -C $(ENGINE_SOURCE).new -c advice.detachedHead=false checkout --quiet $(call pin,commit)
	mv $(ENGINE_SOURCE).new $(ENGINE_SOURCE)
# What the pinned engine changes for us, compared with the one of the last commit.
OLD ?= $(shell git show HEAD:engine/pin.tsv | sed -n 's/^version\t//p')
engine-report: build/tools/protocol $(ENGINE_SOURCE)/.git
	$< compare $(ENGINES)/source-$(OLD) $(ENGINE_SOURCE)
$(PACKAGE) $(PACKAGE).sig:
	mkdir -p $(@D)
	$(FETCH) $(dir $(call pin,address))$(@F) -o $@.part
	mv $@.part $@
# The folder must come before the member: tar takes -C in order.
unpack = tar --zstd -xf $(PACKAGE) -C $1 --strip-components=2 --no-same-owner --exclude=opt/ladybird/bin --exclude=opt/ladybird/Qt6 \
	--exclude='opt/ladybird/lib/libQt6*' --exclude=opt/ladybird/share/doc/ladybird/qt opt/ladybird
# Fetches what is missing, checks everything, and unpacks it without Ladybird's window and Qt.
# The key in engine/ladybird.asc must be the one that the pin names. No keyring is touched.
engine: $(ENGINE)/ENGINE
$(ENGINE)/ENGINE: | build/tools/protocol $(PACKAGE) $(PACKAGE).sig $(ENGINE_SOURCE)/.git
	test "$$(stat -c %s $(PACKAGE))" = '$(call pin,size)' || { echo '$(PACKAGE): wrong size'; exit 1; }
	echo '$(call pin,sha256)  $(PACKAGE)' | sha256sum --check --quiet
	rm -rf $(VERIFY)
	mkdir -p $(VERIFY)/engine
	chmod 700 $(VERIFY)
	gpg --homedir $(VERIFY) --batch --quiet --dearmor --output $(VERIFY)/key.gpg engine/ladybird.asc
	gpgv --homedir $(VERIFY) --keyring $(abspath $(VERIFY))/key.gpg --status-fd 1 $(PACKAGE).sig $(PACKAGE) >$(VERIFY)/status
	grep -q '^\[GNUPG:\] VALIDSIG .* $(call pin,key)$$' $(VERIFY)/status || { echo '$(PACKAGE): signed with another key'; exit 1; }
	test "$$(git -C $(ENGINE_SOURCE) rev-parse HEAD)" = '$(call pin,commit)' || { echo '$(ENGINE_SOURCE): another commit'; exit 1; }
	git --no-optional-locks -C $(ENGINE_SOURCE) diff --quiet HEAD || { echo '$(ENGINE_SOURCE): changed files'; exit 1; }
	$(call unpack,$(VERIFY)/engine)
	if test -d $(ENGINE); then diff -r --no-dereference $(VERIFY)/engine $(ENGINE); else mv $(VERIFY)/engine $(ENGINE); fi
	build/tools/protocol mark $(ENGINE_SOURCE) $@
	rm -rf $(VERIFY)
# A page in the real engine, sandboxed: make site ADDRESS=https://... DO="wait 5000 shot page" NETWORK=--share-net
ADDRESS ?= file:///pages/a.html
DO ?= wait 2000 click 200 220 type hello wait 500 shot page
site: $(BUILD)/tests/engine/site
	mkdir -p build/out
	$(ISOLATE) $(WITH_ENGINE) --bind $(abspath build/out) /out --ro-bind-try /run/systemd/resolve /run/systemd/resolve \
		/usr/bin/timeout 90 /suite/tests/engine/site /opt/ladybird /tmp/profile $(ADDRESS) /out $(DO)
# What a window does with pages, in the real engine without network.
pages: $(BUILD)/tests/engine/pages $(BUILD)/pages.pem
	$(ISOLATE) $(WITH_ENGINE) $(OWN_ROOTS) /usr/bin/timeout 60 /suite/tests/engine/pages /opt/ladybird
# Files dragged into a page of the real engine.
drag: $(BUILD)/tests/engine/drag
	$(ISOLATE) $(WITH_ENGINE) /usr/bin/timeout 40 /suite/tests/engine/drag /opt/ladybird
# Signed extensions in the real engine, without network. The files come from Mozilla's store once.
EXTENSIONS := build/extensions
extension: $(BUILD)/tests/engine/extension $(EXTENSIONS)/.ready
	$(ISOLATE) $(WITH_ENGINE) --ro-bind $(abspath $(EXTENSIONS)) /extensions \
		/usr/bin/timeout 120 /suite/tests/engine/extension /opt/ladybird /extensions
$(EXTENSIONS)/.ready: tests/engine/extensions.tsv
	$(fetch_extensions)
$(EXTENSIONS)/.tried: tests/engine/tried.tsv
	$(fetch_extensions)
# Each file once, with a pause. The table names the checksum.
define fetch_extensions
	mkdir -p $(@D)
	grep -v '^#' $< | while read -r name version licence sum address rest; do file=$(@D)/$$name.xpi; \
		echo "$$sum  $$file" | sha256sum -c --status - 2>/dev/null && continue; \
		curl -fsSL --proto =https --max-filesize 30000000 -A extension-fetch -o $$file "$$address" && \
		echo "$$sum  $$file" | sha256sum -c --quiet - || exit 1; sleep 3; done
	touch $@
endef
# Download missing fixtures, then test extensions offline. Output goes to build/tried.
# make tried ONLY="ublock-origin vimium-ff"
TABLE ?= tests/engine/tried.tsv
tried: $(BUILD)/tests/engine/tried $(EXTENSIONS)/.tried
	rm -rf build/tried
	mkdir -p build/tried
	$(ISOLATE) $(WITH_ENGINE) --setenv http_proxy http://127.0.0.1:8080 --ro-bind $(abspath $(EXTENSIONS)) /extensions \
		--ro-bind $(abspath $(TABLE)) /tried.tsv --bind $(abspath build/tried) /output \
		/usr/bin/timeout -k 3 170 /suite/tests/engine/tried /opt/ladybird /extensions /tried.tsv /output $(ONLY)
# The real store by hand: a search, an entry, a download. No test uses it.
store-try: $(BUILD)/tests/store/try $(BUILD)/fetch/lopix-celest-fetch
	$(ISOLATE) --share-net --ro-bind-try /run/systemd/resolve /run/systemd/resolve /usr/bin/timeout 90 /suite/tests/store/try
# Two engines with a profile each in one process: logins, start, memory, crashes.
two: $(BUILD)/tests/engine/two
	$(ISOLATE) $(WITH_ENGINE) /usr/bin/timeout 120 /suite/tests/engine/two /opt/ladybird $(TWO)

# The kernel file of the gamepads, in a small machine without disk, screen and network: its own kernel makes the devices there.
# Nothing of this computer's devices is seen or made. The log is in build/pads.
PADS_KERNEL = /usr/lib/modules/$(shell uname -r)
.PHONY: pads-guest
pads-guest: $(BUILD)/tests/pads/guest
	rm -rf build/pads
	mkdir -p $(addprefix build/pads/root/,dev proc sys)
	cp $< build/pads/root/init
	touch build/pads/root/lopix-pads-guest
	zstd -qdc $(PADS_KERNEL)/kernel/drivers/input/misc/uinput.ko.zst >build/pads/root/uinput.ko
	cd build/pads/root && find . -print0 | cpio --quiet -0oH newc --owner=0:0 >../initramfs
	bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
		--dev /dev --dev-bind /dev/kvm /dev/kvm --proc /proc --tmpfs /tmp --ro-bind $(PADS_KERNEL)/vmlinuz /kernel --ro-bind $(abspath build/pads/initramfs) /initramfs \
		/usr/bin/timeout -k 2 40 /usr/bin/qemu-system-x86_64 -no-user-config -nodefaults -cpu host -accel kvm -m 256M -no-reboot -display none -nic none -monitor none \
		-serial stdio -kernel /kernel -initrd /initramfs -append 'console=ttyS0 panic=-1 loglevel=4' >build/pads/log 2>&1; sed -n '/^ok\|^FAIL\|PADS/p' build/pads/log
	grep -q '^LOPIX_PADS_PASS' build/pads/log

# The browser and a test with played gamepads: tests/pads/played has the file of the same name that is taken instead of ours.
# The program that is delivered never has it. The gamepad is the pipe /tmp/home/pad: see there.
$(BUILD)/played/lopix-celest $(BUILD)/tests/window/pads: INSTEAD = -I tests/pads/played
$(BUILD)/tests/window/pads: tests/pads/played/pads/kernel.fsc
.PHONY: played-pads
played-pads: $(BUILD)/played/lopix-celest
$(BUILD)/played/lopix-celest: src/main.fsc tests/pads/played/pads/kernel.fsc $(SOURCES) $(LIBS)/.ready Makefile
	mkdir -p $(@D)
	$(COMPILE) $(AUDIT) $< -o $@.tmp
	mv $@.tmp $@

# The libraries of the commit in dependencies.lock, never of a working copy.
$(LIBS)/.ready: dependencies.lock
	mkdir -p $(LIBS)
	git -C $(LOPIX_LIBS_REPO) archive --format=tar --output=$(abspath $(LIBS)).tar $(LOPIX_LIBS_REV) src LICENSE NOTICE
	tar -xf $(LIBS).tar -C $(LIBS)
	rm $(LIBS).tar
	touch $@
# Programs for tests with the engine do without the strictest check of the standard library.
$(BUILD)/tests/engine/%: tests/engine/%.fsc tests/engine/client.fsc $(SOURCES) $(LIBS)/.ready Makefile
	mkdir -p $(@D)
	$(COMPILE) --mem-warnings-as-errors $< -o $@.tmp
	mv $@.tmp $@
$(BUILD)/%: %.fsc $(SOURCES) $(LIBS)/.ready Makefile
	mkdir -p $(@D)
	$(COMPILE) $(AUDIT) $< -o $@.tmp
	mv $@.tmp $@

# ---- The browser ----
# Keep the original make targets for existing build scripts.
.PHONY: lopix-web install-web
lopix-web: lopix-celest
install-web: install-celest
lopix-celest: $(BUILD)/lopix-celest
$(BUILD)/lopix-celest: $(BUILD)/src/main $(BUILD)/fetch/lopix-celest-fetch $(BUILD)/agent/lopix-celest-agent
	cp $(BUILD)/fetch/lopix-celest-fetch $(@D)/lopix-celest-fetch.tmp
	mv $(@D)/lopix-celest-fetch.tmp $(@D)/lopix-celest-fetch
	cp $(BUILD)/agent/lopix-celest-agent $(@D)/lopix-celest-agent.tmp
	mv $(@D)/lopix-celest-agent.tmp $(@D)/lopix-celest-agent
	# Moved into place, because a browser that runs keeps its file.
	cp $< $@.tmp
	mv $@.tmp $@
# For a person, on the own desktop: make run, or make run OPEN=ladybird.org
# Everything is kept in ~/.local/share/lopix-celest. Tests never do this.
# CARD=no hides the graphics card from the whole browser, to see whether a fault comes from there.
CARD ?= yes
WITHOUT_CARD = bwrap --die-with-parent --bind / / --dev /dev --bind /dev/shm /dev/shm
run: $(BUILD)/lopix-celest $(ENGINE)/ENGINE
	$(if $(filter no,$(CARD)),$(WITHOUT_CARD)) env DISPLAY='$(DISPLAY)' XAUTHORITY='$(XAUTHORITY)' DBUS_SESSION_BUS_ADDRESS='$(DBUS_SESSION_BUS_ADDRESS)' \
		LOPIX_CELEST_ENGINE='$(ENGINE)' $< $(OPEN)
# Render the browser controls offscreen with an empty page.
DRAWN = window addons panels
window-look: $(DRAWN:%=$(BUILD)/tests/window/%) $(BUILD)/tests/store/played
	rm -rf build/look
	for way in '100 dark' '100 light' '200 dark'; do set -- $$way; mkdir -p build/look/$$1-$$2; \
		for one in $(DRAWN); do $(ISOLATE) --chdir /tmp/home --ro-bind $(abspath tests) /tests --bind $(abspath build/look) /look /suite/tests/window/$$one /look/$$1-$$2 $$1 $$2 || touch build/look/failed & done; done; \
		wait; test ! -e build/look/failed
# The agent demo uses the loopback model and test pages inside the sandbox.
.PHONY: look-agent
look-agent: $(BUILD)/tests/window/agent $(BUILD)/agent/lopix-celest-agent
	mkdir -p build/look-agent
	$(ISOLATE) --chdir /tmp/home --ro-bind $(abspath tests) /tests --bind $(abspath build/look-agent) /look /suite/tests/window/agent /look 100 dark
# The same for our own pages, in build/look-pages.
LOOKS := 100-dark 100-light 200-dark 200-light
look-pages: $(LOOKS:%=look-pages/%)
look-pages/%: $(BUILD)/tests/window/pages
	mkdir -p build/look-pages/$*
	$(ISOLATE) --bind $(abspath build/look-pages) /look /suite/tests/window/pages /look/$* $(subst -, ,$*)
# Shortcuts of your own in the settings: list, waiting, refused, taken. In build/look-shortcuts.
look-shortcuts: $(LOOKS:%=look-shortcuts/%)
look-shortcuts/%: $(BUILD)/tests/window/shortcuts
	mkdir -p build/look-shortcuts/$*
	$(ISOLATE) --bind $(abspath build/look-shortcuts) /look /suite/tests/window/shortcuts /look/$* $(subst -, ,$*)
# Import from other browsers, its offer, and the row about the default browser. In build/look-import.
look-import: $(LOOKS:%=look-import/%)
look-import/%: $(BUILD)/tests/window/imported
	mkdir -p build/look-import/$*
	$(ISOLATE) --bind $(abspath build/look-import) /look /suite/tests/window/imported /look/$* $(subst -, ,$*)
# Blocking of adverts: the part of the settings, its languages, and the row behind the lock. In build/look-blocking.
look-blocking: $(LOOKS:%=look-blocking/%)
look-blocking/%: $(BUILD)/tests/window/blocking
	mkdir -p build/look-blocking/$*
	$(ISOLATE) --bind $(abspath build/look-blocking) /look /suite/tests/window/blocking /look/$* $(subst -, ,$*)
# The menus and the panel of the bookmarks bar, and importing a file. In build/look-marks.
look-marks: $(LOOKS:%=look-marks/%)
look-marks/%: $(BUILD)/tests/window/marks
	mkdir -p build/look-marks/$*
	$(ISOLATE) --bind $(abspath build/look-marks) /look /suite/tests/window/marks /look/$* $(subst -, ,$*)
# The page Customize, colours of spaces and the middle of a movement. In build/look-custom.
look-custom: $(LOOKS:%=look-custom/%)
look-custom/%: $(BUILD)/tests/window/custom
	mkdir -p build/look-custom/$*
	$(ISOLATE) --bind $(abspath build/look-custom) /look /suite/tests/window/custom /look/$* $(subst -, ,$*)
# Finding, unloading and the menu for several tabs. In build/look-tabs.
look-tabs: $(LOOKS:%=look-tabs/%)
look-tabs/%: $(BUILD)/tests/window/tabs
	mkdir -p build/look-tabs/$*
	$(ISOLATE) --bind $(abspath build/look-tabs) /look /suite/tests/window/tabs /look/$* $(subst -, ,$*)
# Two pages beside each other. In build/look-split.
look-split: $(LOOKS:%=look-split/%)
look-split/%: $(BUILD)/tests/window/split
	mkdir -p build/look-split/$*
	$(ISOLATE) --bind $(abspath build/look-split) /look /suite/tests/window/split /look/$* $(subst -, ,$*)
# make window uses an isolated software display and saves images in build/window.
SERVER ?= $(SIBLINGS)lopix-server/build/lopix-server
WM ?= $(SIBLINGS)lopix-desktop/build/lopix-wm
DESK = --ro-bind $(SERVER) /server --ro-bind $(WM) /wm --perms 1777 --dir /tmp/.X11-unix
# Hardware tests require an explicit render node. Leave RENDER unset for software rendering.
WITH_CARD = $(if $(RENDER),--dev-bind $(RENDER) $(RENDER))
window: $(BUILD)/tests/window/live $(BUILD)/lopix-celest
	mkdir -p build/window
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(WITH_CARD) --bind $(abspath build/window) /output /usr/bin/timeout -k 3 100 /suite/tests/window/live
# Test signed extensions with a simulated store. Output goes to build/extended.
window-extensions: $(BUILD)/tests/engine/extended $(BUILD)/tests/store/played $(BUILD)/lopix-celest $(EXTENSIONS)/.ready
	mkdir -p build/extended
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --ro-bind $(abspath $(EXTENSIONS)) /extensions --ro-bind $(abspath tests) /tests \
		--setenv LOPIX_CELEST_FETCH /suite/tests/store/played --bind $(abspath build/extended) /output /usr/bin/timeout -k 3 100 /suite/tests/engine/extended
# A field with a list in the popup of an extension. Pictures are in build/popup.
window-popup: $(BUILD)/tests/engine/small $(BUILD)/lopix-celest
	mkdir -p build/popup
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/popup) /output /usr/bin/timeout -k 3 60 /suite/tests/engine/small
# The helper on local copies of the store and a YouTube comment field, and a page that it saves, without network.
# The store is played. Pictures are in build/helper.
window-helper: in-page/install in-page/others in-page/comments in-page/save
in-page/%: $(BUILD)/tests/window/in_page $(BUILD)/tests/store/played $(BUILD)/lopix-celest $(EXTENSIONS)/.ready $(BUILD)/%.pem
	mkdir -p build/helper
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(OWN_ROOTS) --ro-bind $(abspath $(EXTENSIONS)) /extensions --ro-bind $(abspath tests) /tests \
		--setenv LOPIX_CELEST_FETCH /suite/tests/store/played --setenv https_proxy http://127.0.0.1:8441 \
		--bind $(abspath build/helper) /output /usr/bin/timeout -k 3 60 /suite/tests/window/in_page $*
# The same button on the real website by hand, with network and only to look: make helper-try [ADDRESS=...]
helper-try: ADDRESS = https://addons.mozilla.org/en-US/firefox/addon/darkreader/
helper-try: $(BUILD)/tests/window/in_page $(BUILD)/lopix-celest
	mkdir -p build/helper
	$(ISOLATE) --share-net --ro-bind-try /run/systemd/resolve /run/systemd/resolve $(WITH_ENGINE) $(DESK) --bind $(abspath build/helper) /output \
		/usr/bin/timeout -k 3 60 /suite/tests/window/in_page $(ADDRESS)
# Pictures and files of another program, pasted into a page, and a picture that a page copies. Pictures are in build/pasted.
window-paste: $(BUILD)/tests/engine/pasted $(BUILD)/lopix-celest
	mkdir -p build/pasted
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/pasted) /output /usr/bin/timeout -k 3 60 /suite/tests/engine/pasted
# Files and links of another program, dropped on a page, the tabs and the bookmarks. Pictures are in build/dropped.
window-drag: $(BUILD)/tests/engine/dropped $(BUILD)/lopix-celest
	mkdir -p build/dropped
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/dropped) /output /usr/bin/timeout -k 3 60 /suite/tests/engine/dropped
# What happens when a page, the engine and the browser itself are killed. Pictures are in build/crash.
window-crash: $(BUILD)/tests/window/crash $(BUILD)/lopix-celest
	mkdir -p build/crash
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/crash) /output /usr/bin/timeout -k 3 100 /suite/tests/window/crash
# Questions of websites, menus, finding and downloads, with a small web server. Pictures are in build/ask.
window-ask: $(BUILD)/tests/window/ask $(BUILD)/lopix-celest
	mkdir -p build/ask
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/ask) /output /usr/bin/timeout -k 3 60 /suite/tests/window/ask
# The lock, the certificate and the size of a website, dark and light. Pictures are in build/secure.
window-secure: $(BUILD)/tests/window/ask $(BUILD)/lopix-celest $(BUILD)/window-secure.pem
	mkdir -p build/secure
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(OWN_ROOTS) --bind $(abspath build/secure) /output /usr/bin/timeout -k 3 60 /suite/tests/window/ask --secure
# Adverts and trackers with the real engine. Its lists come from the test, which is every website as a proxy, without
# network. Pictures are in build/blocking.
window-blocking: $(BUILD)/tests/window/blocks $(BUILD)/lopix-celest $(BUILD)/window-blocking.pem
	mkdir -p build/blocking
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(OWN_ROOTS) --setenv https_proxy http://127.0.0.1:8441 --bind $(abspath build/blocking) /output /usr/bin/timeout -k 3 60 /suite/tests/window/blocks
# The real lists by hand, with network and only to look (build/blocking/real-on.png, real-off.png): make blocking-try [LISTS=off]
blocking-try: $(BUILD)/tests/window/blocks $(BUILD)/lopix-celest
	mkdir -p build/blocking
	$(ISOLATE) --share-net --ro-bind-try /run/systemd/resolve /run/systemd/resolve $(WITH_ENGINE) $(DESK) --bind $(abspath build/blocking) /output \
		/usr/bin/timeout -k 3 90 /suite/tests/window/blocks real $(LISTS)
# Full screen, source, picture of the page, reload and what was closed. Pictures are in build/essentials.
# Three parts that need nothing of each other: make -j3 window-essentials
window-essentials: essentials/full essentials/source essentials/tools
essentials/%: $(BUILD)/tests/window/ask $(BUILD)/lopix-celest
	mkdir -p build/$@
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/$@) /output /usr/bin/timeout -k 3 60 /suite/tests/window/ask --$*
# A page that plays, and what the desktop hears of it on a private bus. Pictures are in build/sound.
window-sound: $(BUILD)/tests/window/sound $(BUILD)/lopix-celest
	mkdir -p build/sound
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/sound) /output /usr/bin/timeout -k 3 60 /suite/tests/window/sound
# Windows that nobody can see draw nothing: minimized, on another workspace, without a window manager. Pictures are in build/unseen.
window-unseen: $(BUILD)/tests/window/unseen $(BUILD)/lopix-celest
	mkdir -p build/unseen
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/unseen) /output /usr/bin/timeout -k 3 60 /suite/tests/window/unseen
# Pages follow the rate of their monitor. The server of Lopix has one rate for all of them, so this takes XLibre with its driver without a
# screen: two monitors, 120 and 144 Hz. It never sees a real one. Pictures are in build/rates.
TWO_MONITORS = --ro-bind $(XLIBRE) /xlibre --dir /var/lib/xkb --tmpfs /etc/X11 --dir /etc/X11/xorg.conf.d --ro-bind $(abspath tests/window/monitors.conf) /etc/X11/xorg.conf \
	--tmpfs /usr/share/X11/xorg.conf.d --tmpfs /usr/lib/xorg/modules/xlibre-25/drivers --ro-bind $(DUMMY_DRIVERS)/dummy_drv.so /usr/lib/xorg/modules/xlibre-25/drivers/dummy_drv.so
window-rates: $(BUILD)/tests/window/rates $(BUILD)/lopix-celest
	mkdir -p build/rates
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(TWO_MONITORS) --bind $(abspath build/rates) /output /usr/bin/timeout -k 3 60 /suite/tests/window/rates
# Finding tabs across windows and unloading them. Pictures are in build/tabs.
window-tabs: $(BUILD)/tests/window/unload $(BUILD)/lopix-celest
	mkdir -p build/tabs
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/tabs) /output /usr/bin/timeout -k 3 90 /suite/tests/window/unload
# A link opened behind the shown tab, which is chosen later. Pictures are in build/behind.
window-behind: $(BUILD)/tests/window/behind $(BUILD)/lopix-celest
	mkdir -p build/behind
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(WITH_CARD) --bind $(abspath build/behind) /output /usr/bin/timeout -k 3 60 /suite/tests/window/behind
# Two pages beside each other. Pictures are in build/split.
window-split: $(BUILD)/tests/window/beside $(BUILD)/lopix-celest
	mkdir -p build/split
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/split) /output /usr/bin/timeout -k 3 60 /suite/tests/window/beside
# Notifications of a website, its file question and a download in its folder, with a played desktop on a private bus.
# Pictures are in build/notices.
window-notices: $(BUILD)/tests/window/noticed $(BUILD)/lopix-celest
	mkdir -p build/notices
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/notices) /output /usr/bin/timeout -k 3 60 /suite/tests/window/noticed
# Who is asked for the names of websites: the engine, our own program and the whole browser, with DNS servers of the
# test. Port 53 is that of the system there, so that nothing can be asked unseen.
# Four parts that need nothing of each other: make -j4 window-dns
window-dns: named/answers named/dead named/refused named/browser
named/%: $(BUILD)/tests/window/named $(BUILD)/lopix-celest $(BUILD)/answers.pem $(BUILD)/dead.pem $(BUILD)/refused.pem $(BUILD)/browser.pem
	mkdir -p build/$@
	$(ISOLATE) $(WITH_ENGINE) $(DESK) $(OWN_ROOTS) --uid 0 --gid 0 --cap-add CAP_NET_BIND_SERVICE --ro-bind $(abspath tests/window/resolv.conf) $(realpath /etc/resolv.conf) \
		--bind $(abspath build/$@) /output /usr/bin/timeout -k 3 60 /suite/tests/window/named --$*
# The settings with the real engine: permissions, where downloads go, what websites keep, and what they see. Pictures are in build/rights, build/kept and build/websites.
window-rights window-kept window-websites: window-%: $(BUILD)/tests/window/rights $(BUILD)/lopix-celest
	mkdir -p build/$*
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/$*) /output /usr/bin/timeout -k 3 60 /suite/tests/window/rights $*
# Only our own pages and a website that wants to open them: make window-pages
window-pages: $(BUILD)/tests/window/live $(BUILD)/lopix-celest
	mkdir -p build/window
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/window) /output /usr/bin/timeout -k 3 60 /suite/tests/window/live --pages
# Search engines of your own, keywords and suggestions, with a server that writes down what it hears. Pictures are in build/search.
window-search: $(BUILD)/tests/window/search $(BUILD)/lopix-celest
	mkdir -p build/search
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/search) /output /usr/bin/timeout -k 3 60 /suite/tests/window/search
# Shortcuts of your own, and a website that wants to keep every key. Pictures are in build/keys.
window-keys: $(BUILD)/tests/window/keys $(BUILD)/lopix-celest
	mkdir -p build/keys
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/keys) /output /usr/bin/timeout -k 3 60 /suite/tests/window/keys
# Every way to import by real clicks, a menu of the bookmarks bar, and becoming the default browser. Pictures are in build/import.
window-import: $(BUILD)/tests/window/bring $(BUILD)/lopix-celest
	mkdir -p build/import
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/import) /output /usr/bin/timeout -k 3 60 /suite/tests/window/bring
# Customize by hand, with movements, two windows and the real engine. Pictures are in build/custom.
window-custom: MOTION = 1
window-custom: $(BUILD)/tests/window/customize $(BUILD)/lopix-celest
	mkdir -p build/custom
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/custom) /output /usr/bin/timeout -k 3 60 /suite/tests/window/customize
# A website in the window by hand, with network: make site-window ADDRESS=https://ladybird.org/ NETWORK=--share-net
site-window: $(BUILD)/tests/window/live $(BUILD)/lopix-celest
	mkdir -p build/window
	$(ISOLATE) $(WITH_ENGINE) $(DESK) --bind $(abspath build/window) /output --ro-bind-try /run/systemd/resolve /run/systemd/resolve \
		/usr/bin/timeout -k 3 60 /suite/tests/window/live $(ADDRESS)

# ---- Installing: make install, or make install DESTDIR=/tmp/tree PREFIX=/usr for a package ----
# Two parts, because the engine is large and rarely another one. Needs brotli for the licences.
PREFIX ?= /usr/local
SHARE := $(DESTDIR)$(PREFIX)/share
# src/main.fsc looks for the engine here, whatever PREFIX is.
ENGINE_HOME := $(DESTDIR)/opt/lopix-celest/engine
install: install-celest install-engine
install-celest: $(BUILD)/lopix-celest $(LIBS)/.ready
	install -Dm644 -t "$(SHARE)/licenses/lopix-celest" LICENSE NOTICE
	install -Dm644 -t "$(SHARE)/licenses/lopix-celest/lopix-libs" $(LIBS)/LICENSE $(LIBS)/NOTICE
	install -Dm755 $(BUILD)/lopix-celest $(DESTDIR)$(PREFIX)/bin/lopix-celest
	install -Dm755 $(BUILD)/lopix-celest-fetch $(DESTDIR)$(PREFIX)/bin/lopix-celest-fetch
	install -Dm755 $(BUILD)/lopix-celest-agent $(DESTDIR)$(PREFIX)/bin/lopix-celest-agent
	install -Dm644 data/org.lopix.Celest.desktop $(SHARE)/applications/org.lopix.Celest.desktop
	install -Dm644 data/org.lopix.Celest.svg $(SHARE)/icons/hicolor/scalable/apps/org.lopix.Celest.svg
# Fresh from the package, whose signature was checked when ENGINE was made, and checked again against the pin.
# The old engine goes only when the new one is complete.
install-engine: $(ENGINE)/ENGINE
	echo '$(call pin,sha256)  $(PACKAGE)' | sha256sum --check --quiet
	rm -rf $(ENGINE_HOME).new
	umask 022 && mkdir -p $(ENGINE_HOME).new && $(call unpack,$(ENGINE_HOME).new)
	install -m644 $(ENGINE)/ENGINE $(ENGINE_HOME).new/ENGINE
	test -z "$$(find $(ENGINE_HOME).new -iname '*qt*')"
	mkdir -p $(SHARE)/licenses/lopix-celest
	brotli -dc $(ENGINE_HOME).new/share/Lagom/ladybird/LICENSES.txt.br >$(SHARE)/licenses/lopix-celest/engine.txt
	chmod 644 $(SHARE)/licenses/lopix-celest/engine.txt
	install -m644 data/fonts.txt $(SHARE)/licenses/lopix-celest/fonts.txt
	rm -rf $(ENGINE_HOME)
	mv $(ENGINE_HOME).new $(ENGINE_HOME)
# Installs below build/ and starts that, with nothing of the checkout in sight. Pictures are in build/installed.
TREE := $(abspath build/tree)
window-installed: $(BUILD)/tests/window/installed $(BUILD)/lopix-celest
	rm -rf $(TREE)
	mkdir -p build/installed
	$(MAKE) --no-print-directory install DESTDIR=$(TREE) PREFIX=/app
	$(ISOLATE) $(DESK) --ro-bind $(TREE)/app /app --ro-bind $(TREE)/opt /opt --ro-bind $(abspath tests/pages) /pages \
		--bind $(abspath build/installed) /output /usr/bin/timeout -k 3 60 /installed
window-installed: SUITE = --ro-bind $(abspath $(BUILD))/tests/window/installed /installed
clean:
	rm -rf $(BUILD) build/tools build/out
# What websites stored, deleted from the profile of an engine that does not run, and asked for by a page again.
forget: $(BUILD)/tests/engine/forget
	$(ISOLATE) $(WITH_ENGINE) /usr/bin/timeout -k 3 60 /suite/tests/engine/forget
.PHONY: forget
