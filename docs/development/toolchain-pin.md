# Local toolchain pin

The repo's local build helper (`lampbuild`) is pinned through mise so that every
workspace resolves the same helper version before the build runs.

`mise install` runs as part of workspace preparation and installs the pinned
helper plugin.
