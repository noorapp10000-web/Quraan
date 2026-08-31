---
name: QUL export audio
description: The non-obvious audio model required for QUL-backed reel exports.
---

QUL returns a continuous MP3 for a surah plus absolute word timings. A selected ayah range must be rendered against one clipped copy of that track; treating the same track URL as one file per ayah repeats the recitation during export.

**Why:** QUL playback is intentionally continuous between ayahs, so per-ayah audio concatenation changes the audio timeline and desynchronizes the rendered text.

**How to apply:** Preserve the track URL and absolute start/end metadata through the export request, clip once on the server, and use the selected ayah windows only for overlay timing.