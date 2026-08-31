---
name: Replit media runtime
description: Deployment-specific requirements for reliable Chromium and FFmpeg video exports.
---

The export service must declare FFmpeg in the Replit Nix packages, and it must validate any explicit Chromium path before launching Playwright. Replit can expose a stale Playwright browser path after package changes; falling back to the installed system Chromium avoids that failure.

**Why:** Development had both binaries available, while the published service failed first on missing FFmpeg and then on a stale Chromium executable path.

**How to apply:** Before trusting a production video export, publish the current artifact after media-runtime changes and run a real MP4 smoke test through the public API.