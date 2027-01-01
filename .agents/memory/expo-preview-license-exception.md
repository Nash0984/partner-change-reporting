---
name: Expo preview license exception
description: The Replit Expo Go sign-in step was removed on January 1, 2027; create-launch is still declared and now unused.
---

The `artifacts/mobile` `dev` script no longer runs `create-launch login`. The owner asked on January 1, 2027 to remove the Replit variables that fed it.

`create-launch` 0.4.1 is still a development dependency. Nothing calls it, and its package has no published license.

**How to apply:** do not add a caller. Removing the dependency is the owner's decision.
