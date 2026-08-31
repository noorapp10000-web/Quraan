---
name: Production build hygiene
description: Prevent development-only UI overlays from leaking into hosted Vite builds.
---

Replit development plugins such as the dev banner and cartographer must be enabled only when Vite is serving locally, not merely when a Replit environment variable exists. The reliable gate is the Vite command being `serve`.

**Why:** Hosted static output can be built inside a Replit environment where `REPL_ID` is still present; checking only environment variables allowed a development badge to appear to end users.

**How to apply:** Keep development plugins behind the serve-only condition and inspect production assets for recognizable development UI text before publishing.