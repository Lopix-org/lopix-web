# <img src="data/org.lopix.Celest.svg" width="36" alt=""> Celest

Celest is a preview browser for Linux and X11. Group tabs in spaces,
compare two pages side by side and keep frequently used sites in the
sidebar. [Celest Agent](docs/guide.md#ask-celest-agent) can answer questions
about a page using a local model or a cloud provider. The Lopix interface uses [Ladybird](https://ladybird.org) to
display web pages.

[Using Celest](docs/guide.md) · [Contributing](CONTRIBUTING.md) ·
[Reporting a security issue](SECURITY.md)

**Preview limits.** Screen readers cannot yet read web page content.
Hardware video decoding and accelerated page display are experimental.
Extension support varies. Use a test profile and avoid sensitive accounts
during the preview.

## Build the browser

You need x86-64 Linux, GNU Make, Git, tar and FicshScript 26.3.4.2 with its
matching standard library. Install XCB, SQLite, libcurl, zlib, libsystemd
and the desktop dependencies listed in the Lopix Libraries manifest.
The quick tests also use Bubblewrap and GNU `timeout`.

Run these commands from the repository root. Set `FICSH_ROOT` to the
directory containing `std/` and `build/ficshc`. The local `lopix-libs`
checkout must contain the [pinned revision](dependencies.lock).

```sh
export FICSH_ROOT=/path/to/FicshScript
export LOPIX_LIBS_REPO=/path/to/lopix-libs
make -j4 lopix-celest
make -j4 -f quick.mk quick
```

The browser, fetch helper and agent worker are now in `build/fast/`. These steps
work offline without a display. For a single test, add `ONLY=wire` to the
last command or select another name from [the test list](tests/quick.tsv).

## Start the engine and open a window

The first command below downloads the [pinned engine](engine/pin.tsv)
and its matching source. It needs network access, curl, GnuPG (`gpg` and
`gpgv`), zstd, GNU tar and Ladybird's runtime libraries. Make checks the
package checksum and signature before unpacking it under `build/engine/`.

```sh
make engine
make site
```

The second command opens a local test page in an isolated session and
writes its output to `build/out/`. For an interactive window, run
`make run` from your X11 session. This uses your account's Celest
profile. See the [guide](docs/guide.md) for shortcuts and profile locations.

## License

Copyright © 2026 Gavin X. Original code, documentation and reusable artwork
are licensed under the [GNU GPL version 3 only](LICENSE). Celest is an
independent project. See [NOTICE](NOTICE) for branding permissions, Ladybird
credits and third-party terms.
