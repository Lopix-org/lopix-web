# Every test that needs no window and no engine: make -f quick.mk quick   (ONLY=wire for one)
# One line in tests/quick.tsv is one test: tests/NAME.fsc, whose main returns 0.
include Makefile
QUICK_TESTS := $(shell sed '/^[^a-z]/d' tests/quick.tsv)
ONLY ?= $(QUICK_TESTS)
QUICK_CHOSEN := $(filter $(ONLY),$(QUICK_TESTS))
ifeq ($(QUICK_CHOSEN),)
$(error ONLY=$(ONLY) names no line of tests/quick.tsv)
endif
.PHONY: quick measure $(QUICK_TESTS:%=quick-run/%)
quick: $(QUICK_CHOSEN:%=quick-run/%)
	@echo "quick: $(words $(QUICK_CHOSEN)) tests passed"
$(QUICK_TESTS:%=quick-run/%): quick-run/%: $(BUILD)/tests/%
	@$(ISOLATE) $(ROOTS) --chdir /tmp/home --ro-bind $(abspath tests) /tests /usr/bin/timeout 30 /suite/tests/$*
	@echo "PASS $*"
# The programs that these tests start: a store that answers from files, the real helper, and one that may ask the test's server.
quick-run/window/addons: $(BUILD)/tests/store/played
quick-run/store/fetch: $(BUILD)/fetch/lopix-celest-fetch $(BUILD)/tests/store/helper
quick-run/store/certificate: $(BUILD)/fetch/lopix-celest-fetch $(BUILD)/certificate.pem
quick-run/agent/worker: $(BUILD)/agent/lopix-celest-agent
quick-run/window/agent: $(BUILD)/agent/lopix-celest-agent
quick-run/store/certificate: ROOTS = $(OWN_ROOTS)
# Celest may be installed on this computer, and this test begins without its desktop file.
quick-run/window/imported: ROOTS = --setenv XDG_DATA_DIRS /tmp/none
# Measure the time needed to load history.
measure: $(BUILD)/tests/data/measure
	@$(ISOLATE) --chdir /tmp/home /usr/bin/timeout 60 /suite/tests/data/measure
