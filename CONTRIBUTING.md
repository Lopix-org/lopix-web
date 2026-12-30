# Contributing to Lopix Web

Keep browser behavior independent of the engine transport. Regenerate protocol bindings using `make protocol` when updating the engine. Keep recorded test pages and profiles free of personal data.

Use the compiler and prerequisites in the [build guide](README.md). Run
the relevant tests in a disposable environment. Keep your own X11 session,
session bus, files and hardware separate from integration tests.

```sh
make -j4 -f quick.mk quick
make -j4 lopix-web
```

Keep each change focused. Explain the behavior that changed, how to
reproduce it, which checks passed and what remains untested. For a UI
change, include a screenshot made with sample data.
