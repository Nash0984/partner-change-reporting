---
name: Expo preview license exception
description: The user's decision about the unlicensed create-launch package required for Replit-managed Expo Go sign-in.
---

Retain the exact-pinned `create-launch` development dependency and its non-fatal Expo login step. The user approved keeping it. Its package has no published license, so this approval is an accepted project-tooling exception, not a license grant.

**Why:** Replit's managed Expo Go sign-in flow requires this login step, and the Expo guidance says not to remove it. No compatible licensed drop-in was identified.

**How to apply:** Keep the sign-in step intact and non-fatal. Do not describe the package as license-cleared; revisit if the vendor publishes license terms or the user changes this decision.
