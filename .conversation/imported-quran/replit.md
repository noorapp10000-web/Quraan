# Quran Reel Export Studio

Arabic-first studio for composing Quran verses with recitation, backgrounds, and export-ready short videos.

## Run & Operate

- `pnpm --filter @workspace/quran-reel-studio run dev` — run the Vite studio on port 19108
- `pnpm --filter @workspace/api-server run dev` — run the export API on port 8080
- `pnpm --filter @workspace/quran-reel-studio run typecheck` — typecheck the studio
- `pnpm --filter @workspace/api-server run typecheck` — typecheck the API
- `PORT=5173 BASE_PATH=/ pnpm --filter @workspace/quran-reel-studio run build` — build the web artifact locally
- `pnpm --filter @workspace/api-server run build` — bundle the API
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Required env: `PORT` for services, `BASE_PATH` for the Vite artifact, and Cloudinary credentials for signed background uploads.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Web: React 19 + Vite + Tailwind CSS
- API: Express 5 + Playwright + Chromium + FFmpeg
- Storage: Cloudinary for uploaded image/video backgrounds; no database is needed for reel content
- Validation: OpenAPI-generated Zod schemas and React hooks
- API codegen: Orval (from OpenAPI spec)
- Build: Vite static output and esbuild API bundle

## Where things live

- `artifacts/quran-reel-studio/src/components/quran-reel-app.tsx` — main studio state, Quran data loading, upload, playback, and export actions
- `artifacts/quran-reel-studio/src/components/reel/` — live canvas, controls, playback bar, and deterministic export scene
- `artifacts/quran-reel-studio/src/lib/quran-api.ts` — Quran.com and QUL data adapters
- `artifacts/api-server/src/routes/scene-export.ts` — queued MP4 rendering jobs and downloads
- `artifacts/api-server/src/routes/cloudinary.ts` — server-side Cloudinary signature creation
- `lib/api-spec/openapi.yaml` — source of truth for the API contract and generated clients

## Architecture decisions

- The web and API are separate artifacts: the API uses the web artifact at port 19108 as the Playwright render surface.
- Export rendering is deterministic: Chromium advances the scene clock frame-by-frame, then FFmpeg combines screenshots with downloaded recitation audio.
- User settings and Quran selection persist locally; media bytes are uploaded directly to Cloudinary using short-lived server signatures.
- The export page accepts a compact settings payload and merges renderer defaults before rendering, so API callers cannot crash the font/layout path by omitting optional visual settings.

## Product

- Choose a surah, ayah range, reciter, and translation from Quran.com or QUL.
- Load timed verse and word data for synchronized playback and highlighting.
- Upload an image or video background, preview the reel in multiple aspect ratios, and adjust typography, alignment, scrim, highlights, and labels.
- Export MP4 through the server renderer or download an MP3 clip from the selected recitation.

## User preferences

No additional user preferences recorded.

## Gotchas

- The API health endpoint is `/api/healthz`; the export and Cloudinary endpoints are under `/api`.
- Chromium must be available on PATH (the project installs the `chromium` Nix package).
- Export requests with external backgrounds must use reachable HTTPS Cloudinary URLs; the server validates and downloads them before rendering.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
- See `lib/api-spec/openapi.yaml` before changing generated API clients or schemas.
