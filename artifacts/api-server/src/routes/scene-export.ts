import { randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Router, type IRouter } from "express";
import { chromium, type Page } from "playwright";
import { logger } from "../lib/logger";

const execFileAsync = promisify(execFile);
const router: IRouter = Router();
const FRAME_RATE = 30;
const MAX_VERSES = 300;
const JOB_TTL_MS = 15 * 60 * 1000;
const AUDIO_DOWNLOAD_TIMEOUT_MS = 45_000;
const AUDIO_DOWNLOAD_ATTEMPTS = 3;
const AUDIO_WORKERS = 4;
const BACKGROUND_DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_BACKGROUND_BYTES = 700 * 1024 * 1024;
const MAX_EXPORT_DURATION_SECONDS = 10 * 60;
const executablePromises = new Map<string, Promise<string>>();

type Verse = {
  verse_key: string;
  verse_number: number;
  text_uthmani: string;
  words?: { position: number; text_uthmani: string; char_type_name?: string }[];
  translation?: string;
  audioUrl?: string | null;
  durationMs?: number;
  segments?: [number, number, number][];
  /** Present for QUL's continuous surah recording. */
  trackUrl?: string;
  trackStartMs?: number;
  trackEndMs?: number;
  trackDurationMs?: number;
  offsetMs?: number;
};

type Settings = {
  aspect: "9:16" | "16:9" | "1:1" | "4:5";
  quality: "1080p" | "1440p";
  [key: string]: unknown;
};

type ExportBody = {
  verses?: Verse[];
  settings?: Settings;
  surahName?: string;
  reciterName?: string;
  background?: {
    kind: "image" | "video";
    url?: string;
    duration?: number;
    name?: string;
  };
};

type JobState =
  | "queued"
  | "downloading-audio"
  | "loading-renderer"
  | "rendering"
  | "finalizing"
  | "completed"
  | "failed";

type ExportJob = {
  id: string;
  state: JobState;
  progress: number;
  stage: string;
  createdAt: number;
  outputPath?: string;
  root?: string;
  error?: string;
  cleanupTimer?: NodeJS.Timeout;
};

const jobs = new Map<string, ExportJob>();
let exportQueue: Promise<void> = Promise.resolve();

const dimensions: Record<Settings["aspect"], Record<Settings["quality"], [number, number]>> = {
  "9:16": { "1080p": [1080, 1920], "1440p": [1440, 2560] },
  "4:5": { "1080p": [1080, 1350], "1440p": [1440, 1800] },
  "1:1": { "1080p": [1080, 1080], "1440p": [1440, 1440] },
  "16:9": { "1080p": [1920, 1080], "1440p": [2560, 1440] },
};

function safeText(value: unknown, max = 4000) {
  return String(value ?? "").replace(/\r?\n/g, " ").slice(0, max);
}

function validateBackgroundUrl(value: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("رابط الخلفية غير صالح.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".cloudinary.com")) {
    throw new Error("يجب رفع الخلفية من خلال Cloudinary.");
  }
  return parsed.toString();
}

async function downloadAudio(url: string, destination: string) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= AUDIO_DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(AUDIO_DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`Unable to download recitation (${response.status}).`);
      }
      await fs.writeFile(destination, Buffer.from(await response.arrayBuffer()));
      return;
    } catch (error) {
      lastError = error;
      if (attempt < AUDIO_DOWNLOAD_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Unable to download recitation.");
}

async function probeDuration(file: string) {
  const ffprobePath = await resolveExecutable("ffprobe", "FFPROBE_PATH");
  const { stdout } = await execFileAsync(ffprobePath, [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]);
  const duration = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("Unable to read audio duration.");
  }
  return duration;
}

async function clipAudioTrack(
  source: string,
  destination: string,
  startMs: number,
  endMs: number,
) {
  const duration = (endMs - startMs) / 1000;
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("The continuous audio clip has invalid timing.");
  }

  const ffmpegPath = await resolveExecutable("ffmpeg", "FFMPEG_PATH");
  await execFileAsync(ffmpegPath, [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    source,
    "-ss",
    (startMs / 1000).toFixed(6),
    "-t",
    duration.toFixed(6),
    "-vn",
    "-c:a",
    "libmp3lame",
    "-q:a",
    "2",
    destination,
  ]);
}

async function resolveExecutable(name: "ffmpeg" | "ffprobe" | "chromium", envKey: string) {
  const configuredPath = process.env[envKey]?.trim();
  if (configuredPath) return configuredPath;

  const existing = executablePromises.get(name);
  if (existing) return existing;

  const lookup = execFileAsync("which", [name])
    .then(({ stdout }) => {
      const executablePath = stdout.trim();
      if (!executablePath) throw new Error(`${name} executable was not found.`);
      return executablePath;
    })
    .catch(() => {
      throw new Error(`${name} executable was not found.`);
    });
  executablePromises.set(name, lookup);
  return lookup;
}

function browserUrl() {
  const configuredUrl = process.env.QURAN_RENDER_URL?.trim();
  if (configuredUrl) return configuredUrl.replace(/\/+$/, "");

  if (process.env.NODE_ENV === "production") {
    const domain = process.env.REPLIT_DOMAINS
      ?.split(",")
      .map((value) => value.trim())
      .find(Boolean);
    if (!domain) {
      throw new Error("QURAN_RENDER_URL or REPLIT_DOMAINS is required in production.");
    }
    return /^https?:\/\//i.test(domain) ? domain.replace(/\/+$/, "") : `https://${domain}`;
  }

  return "http://127.0.0.1:19108";
}

async function resolveChromiumPath() {
  const explicitPath =
    process.env.CHROMIUM_PATH?.trim() ||
    process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE?.trim();
  if (explicitPath) {
    try {
      await fs.access(explicitPath);
      return explicitPath;
    } catch {
      // Replit can leave a stale Playwright path in the environment after
      // the browser package changes; fall back to the installed system binary.
    }
  }
  return resolveExecutable("chromium", "CHROMIUM_PATH");
}

async function downloadBackground(url: string, destination: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(BACKGROUND_DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Unable to download background (${response.status}).`);
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BACKGROUND_BYTES) {
    throw new Error("Background file is too large.");
  }

  const file = await fs.open(destination, "w");
  try {
    const reader = response.body.getReader();
    let totalBytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BACKGROUND_BYTES) {
        throw new Error("Background file is too large.");
      }
      await file.write(value);
    }
  } finally {
    await file.close();
  }
}

async function waitForScreenshotFrame(page: Page, time: number) {
  await page.evaluate((nextTime: number) => {
    const setter = (globalThis as any).__QURAN_EXPORT_SET_TIME__;
    if (typeof setter !== "function") throw new Error("Export renderer is not ready.");
    setter(nextTime);
  }, time);

  await page.waitForFunction(
    (expectedTime: number) => {
      const rendered = (globalThis as any).__QURAN_EXPORT_RENDERED_TIME__;
      return typeof rendered === "number" && Math.abs(rendered - expectedTime) < 0.0001;
    },
    time,
    { timeout: 10_000 },
  );
}

function startFfmpeg(
  ffmpegPath: string,
  outputPath: string,
  audioPaths: string[],
  width: number,
  height: number,
  duration: number,
  overlayListPath: string,
  backgroundFile?: string,
  backgroundKind?: "image" | "video",
) {
  const backgroundInput = backgroundFile
    ? backgroundKind === "video"
      ? ["-stream_loop", "-1", "-i", backgroundFile]
      : ["-loop", "1", "-i", backgroundFile]
    : ["-f", "lavfi", "-i", `color=c=#12241f:s=${width}x${height}:r=${FRAME_RATE}`];
  const audioInputOffset = 2;
  const audioInputs = audioPaths.flatMap((file) => ["-i", file]);
  const audioLabels = audioPaths
    .map((_, index) => `[${audioInputOffset + index}:a:0]`)
    .join("");
  const audioFilter = `${audioLabels}concat=n=${audioPaths.length}:v=0:a=1[audio]`;
  const backgroundFilter = [
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#000000,setsar=1,fps=${FRAME_RATE},trim=duration=${duration.toFixed(6)}`,
    "setpts=PTS-STARTPTS[background]",
  ].join(",");
  const args = [
    "-y", "-hide_banner", "-loglevel", "error",
    ...backgroundInput,
    "-f", "concat", "-safe", "0", "-i", overlayListPath,
    ...audioInputs,
    "-filter_complex",
    `${backgroundFilter};[1:v]format=rgba,fps=${FRAME_RATE},setpts=PTS-STARTPTS[overlay];[background][overlay]overlay=shortest=1:format=auto,format=yuv420p[video];${audioFilter}`,
    "-map", "[video]", "-map", "[audio]",
    "-t", duration.toFixed(6), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
    "-pix_fmt", "yuv420p", "-r", String(FRAME_RATE), "-fps_mode", "cfr",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", outputPath,
  ];
  const child = spawn(ffmpegPath, args, { stdio: ["pipe", "ignore", "pipe"] });
  child.stdin.setMaxListeners(0);
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  const done = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error(stderr || `ffmpeg exited with ${code}`)));
  });
  return { child, done };
}

function concatFilePath(file: string) {
  return file.replaceAll("\\", "/").replaceAll("'", "'\\''");
}

async function writeOverlayConcatList(
  listPath: string,
  frames: Array<{ file: string; duration: number }>,
) {
  const lines = frames.flatMap(({ file, duration }) => [
    `file '${concatFilePath(file)}'`,
    `duration ${Math.max(1 / FRAME_RATE, duration).toFixed(6)}`,
  ]);
  const last = frames.at(-1);
  if (!last) throw new Error("No overlay frames were rendered.");
  // concat requires the final file to be repeated for the last duration.
  lines.push(`file '${concatFilePath(last.file)}'`);
  await fs.writeFile(listPath, `${lines.join("\n")}\n`);
}

function validateExportBody(body: ExportBody) {
  const verses = [...(body.verses ?? [])].sort((a, b) => a.verse_number - b.verse_number);
  const settings = body.settings;
  if (!settings || verses.length === 0 || verses.length > MAX_VERSES) {
    throw new Error("آيات وإعدادات التصدير مطلوبة.");
  }
  if (!dimensions[settings.aspect]?.[settings.quality]) {
    throw new Error("الجودة أو نسبة العرض غير صالحة.");
  }
  if (verses.some((verse) => !verse.audioUrl)) {
    throw new Error("التلاوة غير متاحة لإحدى الآيات المحددة.");
  }
  if (body.background?.kind && body.background.kind !== "image" && body.background.kind !== "video") {
    throw new Error("نوع الخلفية غير صالح.");
  }
  return { verses, settings };
}

function getContinuousTrack(verses: Verse[]) {
  const first = verses[0];
  if (!first) return undefined;

  const hasAnyTrackField = verses.some(
    (verse) =>
      verse.trackUrl !== undefined ||
      verse.trackStartMs !== undefined ||
      verse.trackEndMs !== undefined,
  );
  if (!hasAnyTrackField) return undefined;

  const trackUrl = first.trackUrl?.trim();
  const trackStartMs = first.trackStartMs;
  const trackEndMs = first.trackEndMs;
  if (
    !trackUrl ||
    typeof trackStartMs !== "number" ||
    typeof trackEndMs !== "number" ||
    !Number.isFinite(trackStartMs) ||
    !Number.isFinite(trackEndMs) ||
    trackStartMs < 0 ||
    trackEndMs <= trackStartMs
  ) {
    throw new Error("بيانات التسجيل المتصل غير صالحة.");
  }

  const isSameTrack = verses.every(
    (verse) =>
      verse.trackUrl?.trim() === trackUrl &&
      verse.trackStartMs === trackStartMs &&
      verse.trackEndMs === trackEndMs,
  );
  if (!isSameTrack) {
    throw new Error("بيانات تسجيل QUL غير متسقة.");
  }

  return { trackUrl, trackStartMs, trackEndMs };
}

function publicJob(job: ExportJob) {
  return {
    jobId: job.id, state: job.state, progress: job.progress, stage: job.stage,
    ...(job.error ? { error: job.error } : {}),
  };
}

function updateJob(jobId: string, patch: Partial<Pick<ExportJob, "state" | "progress" | "stage" | "error">>) {
  const job = jobs.get(jobId);
  if (!job) return;
  Object.assign(job, patch);
}

function cleanupJob(jobId: string) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  jobs.delete(jobId);
  if (job.root) void fs.rm(job.root, { recursive: true, force: true });
}

function scheduleCleanup(jobId: string, delay = JOB_TTL_MS) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  job.cleanupTimer = setTimeout(() => cleanupJob(jobId), delay);
}

function friendlyExportError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("Unable to download recitation")) return "تعذّر تحميل إحدى التلاوات. جرّب قارئًا آخر أو أعد المحاولة.";
  if (message.includes("Unable to read audio duration")) return "تعذّر قراءة مدة التلاوة. جرّب قارئًا آخر أو أعد المحاولة.";
  if (message.includes("TimeoutError") || message.includes("timed out")) return "استغرق تحميل التلاوة وقتًا أطول من المتوقع. أعد المحاولة أو اختر قارئًا آخر.";
  if (message.includes("Chromium executable")) return "خدمة إنشاء الفيديو غير متاحة حاليًا.";
  if (message.includes("Unable to download background")) return "تعذّر تحميل الخلفية من Cloudinary. أعد رفعها أو جرّب ملفًا آخر.";
  if (message.includes("Background file is too large")) return "حجم الخلفية كبير جدًا. استخدم ملفًا أصغر من 700 ميجابايت.";
  if (message.includes("cannot exceed 10 minutes")) return "مدة الفيديو أو الخلفية يجب ألا تتجاوز ١٠ دقائق.";
  if (message.includes("ffmpeg") || message.includes("ffprobe")) {
    return "خدمة تركيب الفيديو غير متاحة حاليًا. أعد المحاولة بعد قليل.";
  }
  if (message.includes("Timeout") || message.includes("timeout")) return "انتهت مهلة تجهيز المشهد. جرّب جودة أقل أو خلفية أصغر.";
  return message || "تعذّر تصدير المقطع. تحقّق من الاتصال وحاول مرة أخرى.";
}

async function renderExport(body: ExportBody, onProgress: (progress: number, stage: string, state: JobState) => void) {
  const { verses, settings } = validateExportBody(body);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quran-scene-export-"));
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let ffmpeg: ReturnType<typeof startFfmpeg> | undefined;
  let completed = false;
  try {
    const [width, height] = dimensions[settings.aspect][settings.quality];
    const audioPaths: string[] = [];
    const timedVerses: Verse[] = [];
    const continuousTrack = getContinuousTrack(verses);
    onProgress(0.02, "Preparing export", "queued");
    if (continuousTrack) {
      const sourcePath = path.join(root, "qul-track-source");
      const clipPath = path.join(root, "qul-track-clip.mp3");
      onProgress(0.06, "Downloading continuous recitation", "downloading-audio");
      await downloadAudio(continuousTrack.trackUrl, sourcePath);
      await clipAudioTrack(
        sourcePath,
        clipPath,
        continuousTrack.trackStartMs,
        continuousTrack.trackEndMs,
      );
      audioPaths.push(clipPath);
      timedVerses.push(...verses);
      onProgress(0.26, "Preparing continuous recitation", "downloading-audio");
    } else {
      const preparedAudioPaths = Array<string>(verses.length);
      const preparedVerses = Array<Verse>(verses.length);
      let nextIndex = 0;
      let completedAudio = 0;
      const worker = async () => {
        for (;;) {
          const index = nextIndex++;
          if (index >= verses.length) return;
          const verse = verses[index]!;
          const audioPath = path.join(root, `audio-${index}.mp3`);
          await downloadAudio(verse.audioUrl!, audioPath);
          const duration = await probeDuration(audioPath);
          preparedAudioPaths[index] = audioPath;
          preparedVerses[index] = { ...verse, durationMs: duration * 1000 };
          completedAudio += 1;
          onProgress(0.05 + (completedAudio / verses.length) * 0.2, "Downloading recitation", "downloading-audio");
        }
      };
      await Promise.all(Array.from({ length: Math.min(AUDIO_WORKERS, verses.length) }, () => worker()));
      audioPaths.push(...preparedAudioPaths);
      timedVerses.push(...preparedVerses);
    }

    let background: { kind: "image" | "video"; url: string; duration?: number; name: string } | undefined;
    if (body.background?.url) {
      background = {
        kind: body.background.kind,
        duration: body.background.duration,
        name: body.background.name ?? "background",
        url: validateBackgroundUrl(body.background.url),
      };
    }

    onProgress(0.28, "Loading renderer", "loading-renderer");
    const totalDuration = timedVerses.reduce((sum, verse) => sum + Math.max(0.25, (verse.durationMs ?? 0) / 1000), 0);
    if (totalDuration > MAX_EXPORT_DURATION_SECONDS + 0.25) {
      throw new Error("Export duration cannot exceed 10 minutes.");
    }
    const outputPath = path.join(root, "quran-reel.mp4");
    let backgroundFile: string | undefined;
    if (background) {
      onProgress(0.3, "Preparing background", "loading-renderer");
      backgroundFile = path.join(root, "background-source");
      await downloadBackground(background.url, backgroundFile);
      if (background.kind === "video") {
        const backgroundDuration = await probeDuration(backgroundFile);
        if (backgroundDuration > MAX_EXPORT_DURATION_SECONDS + 0.25) {
          throw new Error("Background video cannot exceed 10 minutes.");
        }
      }
    }
    browser = await chromium.launch({
      headless: true,
      executablePath: await resolveChromiumPath(),
      args: ["--font-render-hinting=none", "--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
    });
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.addInitScript((payload: {
      verses: Verse[];
      settings: Settings;
      background?: ExportBody["background"];
      surahName: string;
      reciterName: string;
    }) => {
      (globalThis as any).__QURAN_EXPORT_PAYLOAD__ = payload;
    }, {
      verses: timedVerses, settings, background,
      surahName: safeText(body.surahName, 200), reciterName: safeText(body.reciterName, 200),
    });
    await page.goto(`${browserUrl()}?export=1`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.waitForSelector('[data-export-canvas="true"]', { state: "visible", timeout: 30_000 });
    await page.waitForFunction(() => (globalThis as any).__QURAN_EXPORT_READY__ === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => (globalThis as any).document.fonts.ready);
    onProgress(0.4, "Rendering video", "rendering");

    const frameCount = Math.ceil(totalDuration * FRAME_RATE);
    const overlayFrames: Array<{ file: string; duration: number }> = [];
    let previousKey: string | undefined;
    let currentFrame: { file: string; duration: number } | undefined;
    for (let frame = 0; frame < frameCount; frame += 1) {
      const time = frame / FRAME_RATE;
      await waitForScreenshotFrame(page, time);
      const frameKey = await page.evaluate(() => String((globalThis as any).__QURAN_EXPORT_FRAME_KEY__ ?? ""));
      if (frameKey !== previousKey) {
        if (currentFrame) overlayFrames.push(currentFrame);
        currentFrame = {
          file: path.join(root, `overlay-${overlayFrames.length.toString().padStart(6, "0")}.png`),
          duration: 1 / FRAME_RATE,
        };
        await page.screenshot({
          path: currentFrame.file,
          type: "png",
          omitBackground: true,
          animations: "disabled",
        });
        previousKey = frameKey;
      } else if (currentFrame) {
        currentFrame.duration += 1 / FRAME_RATE;
      }
      onProgress(0.4 + ((frame + 1) / frameCount) * 0.56, "Rendering video", "rendering");
    }
    if (currentFrame) overlayFrames.push(currentFrame);
    await browser.close();
    browser = undefined;
    const overlayListPath = path.join(root, "overlay-concat.txt");
    await writeOverlayConcatList(overlayListPath, overlayFrames);
    const ffmpegPath = await resolveExecutable("ffmpeg", "FFMPEG_PATH");
    ffmpeg = startFfmpeg(
      ffmpegPath,
      outputPath,
      audioPaths,
      width,
      height,
      totalDuration,
      overlayListPath,
      backgroundFile,
      background?.kind,
    );
    await ffmpeg.done;
    onProgress(0.98, "Finalizing video", "finalizing");
    await fs.stat(outputPath);
    completed = true;
    onProgress(1, "Finalizing video", "completed");
    return { outputPath, root };
  } catch (error) {
    ffmpeg?.child.stdin?.destroy();
    ffmpeg?.child.kill("SIGKILL");
    await ffmpeg?.done.catch(() => undefined);
    throw error;
  } finally {
    await browser?.close().catch(() => undefined);
    if (!completed) await fs.rm(root, { recursive: true, force: true });
  }
}

async function runExportJob(jobId: string, body: ExportBody) {
  try {
    const result = await renderExport(body, (progress, stage, state) => updateJob(jobId, { progress, stage, state }));
    const job = jobs.get(jobId);
    if (!job) {
      await fs.rm(result.root, { recursive: true, force: true });
      return;
    }
    job.outputPath = result.outputPath;
    job.root = result.root;
    job.state = "completed";
    job.progress = 1;
    job.stage = "Finalizing video";
    scheduleCleanup(jobId);
  } catch (error) {
    logger.error({ err: error, jobId }, "Chromium scene export job failed");
    updateJob(jobId, { state: "failed", progress: 0, stage: "Export failed", error: friendlyExportError(error) });
    scheduleCleanup(jobId, 5 * 60 * 1000);
  }
}

router.post("/reel-export/jobs", (req, res): void => {
  try {
    validateExportBody(req.body as ExportBody);
  } catch (error) {
    res.status(400).json({ message: friendlyExportError(error) });
    return;
  }
  const job: ExportJob = {
    id: randomUUID(), state: "queued", progress: 0, stage: "Preparing export", createdAt: Date.now(),
  };
  jobs.set(job.id, job);
  const queued = exportQueue.then(() => runExportJob(job.id, req.body as ExportBody));
  exportQueue = queued.catch(() => undefined);
  res.status(202).json({ jobId: job.id });
});

router.get("/reel-export/jobs/:jobId", (req, res): void => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ message: "انتهت صلاحية عملية التصدير. ابدأ تصديرًا جديدًا." });
    return;
  }
  res.json(publicJob(job));
});

router.get("/reel-export/jobs/:jobId/download", async (req, res): Promise<void> => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ message: "انتهت صلاحية عملية التصدير. ابدأ تصديرًا جديدًا." });
    return;
  }
  if (job.state !== "completed" || !job.outputPath) {
    res.status(409).json({ message: "الفيديو لم يكتمل تجهيزه بعد." });
    return;
  }
  try {
    const stat = await fs.stat(job.outputPath);
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", 'attachment; filename="quran-reel.mp4"');
    res.sendFile(job.outputPath, (error) => {
      if (error) logger.error({ err: error, jobId: job.id }, "Failed to send exported video");
      scheduleCleanup(job.id, 30_000);
    });
  } catch (error) {
    logger.error({ err: error, jobId: job.id }, "Exported video file is unavailable");
    res.status(500).json({ message: friendlyExportError(error) });
  }
});

router.post("/reel-export", async (req, res): Promise<void> => {
  try {
    const result = await renderExport(req.body as ExportBody, () => undefined);
    const stat = await fs.stat(result.outputPath);
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", 'attachment; filename="quran-reel.mp4"');
    res.sendFile(result.outputPath, (error) => {
      if (error) req.log.error({ err: error }, "Failed to send exported video");
      setTimeout(() => void fs.rm(result.root, { recursive: true, force: true }), 30_000);
    });
  } catch (error) {
    req.log.error({ err: error }, "Chromium scene export failed");
    if (!res.headersSent) res.status(500).json({ message: friendlyExportError(error) });
  }
});

export default router;