import type { Verse } from "./quran-api";
import type { ReelSettings } from "./reel-types";
import { apiUrl } from "./api-base";

export async function exportReelOnServer(args: {
  verses: Verse[];
  settings: ReelSettings;
  backgroundUrl?: string;
  backgroundKind?: "image" | "video";
  backgroundName?: string;
  backgroundDuration?: number;
  surahName?: string;
  reciterName?: string;
  onProgress?: (progress: number, stage: string) => void;
}): Promise<Blob> {
  if (!args.verses.length) throw new Error("No ayahs selected to export.");
  const payload = {
    verses: args.verses,
    settings: args.settings,
    background: args.backgroundUrl
      ? {
          url: args.backgroundUrl,
          kind: args.backgroundKind ?? "image",
          name: args.backgroundName ?? "background",
          duration: args.backgroundDuration,
        }
      : undefined,
    surahName: args.surahName,
    reciterName: args.reciterName,
  };

  args.onProgress?.(0.01, "Preparing export");
  const job = await startExportJob(payload, (ratio) => {
    args.onProgress?.(0.01 + ratio * 0.04, "Starting export");
  });

  let status: ExportStatus;
  for (;;) {
    status = await getExportStatus(job.jobId);
    args.onProgress?.(status.progress, status.stage);
    if (status.state === "completed") break;
    if (status.state === "failed") throw new Error(status.error ?? "Server export failed.");
    await delay(300);
  }

  const response = await fetch(apiUrl(`/api/reel-export/jobs/${encodeURIComponent(job.jobId)}/download`));
  if (!response.ok) {
    const error = await readErrorMessage(response);
    throw new Error(error);
  }
  args.onProgress?.(0.98, "Downloading MP4");
  const blob = await readDownload(response, (ratio) => {
    args.onProgress?.(0.98 + ratio * 0.02, "Downloading MP4");
  });
  args.onProgress?.(1, "Downloading MP4");
  return blob;
}

type ExportStatus = {
  jobId: string;
  state: "queued" | "downloading-audio" | "loading-renderer" | "rendering" | "finalizing" | "completed" | "failed";
  progress: number;
  stage: string;
  error?: string;
};

async function startExportJob(
  body: object,
  onUploadProgress: (ratio: number) => void,
): Promise<{ jobId: string }> {
  const serialized = JSON.stringify(body);
  return await new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", apiUrl("/api/reel-export/jobs"));
    request.setRequestHeader("Content-Type", "application/json");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onUploadProgress(event.loaded / event.total);
    };
    request.onerror = () => reject(new Error("تعذّر الاتصال بسيرفر التصدير."));
    request.onload = () => {
      const payload = parseJson<{ jobId?: string; message?: string }>(request.responseText);
      if (request.status < 200 || request.status >= 300 || !payload?.jobId) {
        reject(new Error(payload?.message ?? "تعذّر بدء عملية التصدير."));
        return;
      }
      resolve({ jobId: payload.jobId });
    };
    request.send(serialized);
  });
}

async function getExportStatus(jobId: string): Promise<ExportStatus> {
  const response = await fetch(apiUrl(`/api/reel-export/jobs/${encodeURIComponent(jobId)}`));
  if (!response.ok) throw new Error(await readErrorMessage(response));
  return (await response.json()) as ExportStatus;
}

async function readDownload(response: Response, onProgress: (ratio: number) => void) {
  if (!response.body) return response.blob();
  const total = Number(response.headers.get("content-length") ?? 0);
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const chunk = new ArrayBuffer(value.byteLength);
      new Uint8Array(chunk).set(value);
      chunks.push(chunk);
      loaded += value.byteLength;
      if (total > 0) onProgress(Math.min(1, loaded / total));
    }
  }
  if (total <= 0) onProgress(1);
  return new Blob(chunks, { type: response.headers.get("content-type") ?? "video/mp4" });
}

async function readErrorMessage(response: Response) {
  const payload = await response.json().catch(() => null) as { message?: string } | null;
  return payload?.message ?? "تعذّر الاتصال بسيرفر التصدير.";
}

function parseJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function delay(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Keeps the source audio intact. Continuous QUL selections fetch only the byte
 * range of the surah recording that matches the selected clip; ayah-based
 * sources download the individual ayah files in order.
 */
export async function exportMp3(verses: Verse[], onProgress?: (ratio: number) => void) {
  if (!verses.length) throw new Error("No ayahs selected to export.");
  const first = verses[0]!;
  if (
    first.trackUrl &&
    first.trackStartMs !== undefined &&
    first.trackEndMs !== undefined &&
    (first.trackDurationMs ?? 0) > 0
  ) {
    return await fetchMp3Clip(
      first.trackUrl,
      first.trackStartMs,
      first.trackEndMs,
      first.trackDurationMs!,
      onProgress,
    );
  }
  const chunks: BlobPart[] = [];
  for (let i = 0; i < verses.length; i++) {
    const verse = verses[i]!;
    if (!verse.audioUrl) throw new Error(`Audio unavailable for ayah ${verse.verse_key}.`);
    const response = await fetch(verse.audioUrl, { mode: "cors" });
    if (!response.ok) throw new Error(`Audio unreachable for ayah ${verse.verse_key}.`);
    chunks.push(await response.arrayBuffer());
    onProgress?.((i + 1) / verses.length);
  }
  return new Blob(chunks, { type: "audio/mpeg" });
}

async function fetchMp3Clip(
  url: string,
  startMs: number,
  endMs: number,
  fileDurationMs: number,
  onProgress?: (ratio: number) => void,
) {
  const head = await fetch(url, { method: "HEAD", mode: "cors" });
  const size = Number(head.headers.get("content-length") ?? 0);
  if (!size) {
    const response = await fetch(url, { mode: "cors" });
    if (!response.ok) throw new Error("Audio unreachable for this surah.");
    onProgress?.(1);
    return new Blob([await response.arrayBuffer()], { type: "audio/mpeg" });
  }
  const bytesPerMs = size / fileDurationMs;
  const from = Math.max(0, Math.floor(startMs * bytesPerMs));
  const to = Math.min(size - 1, Math.ceil(endMs * bytesPerMs));
  const response = await fetch(url, { mode: "cors", headers: { Range: `bytes=${from}-${to}` } });
  if (!response.ok) throw new Error("Audio unreachable for this surah.");
  const buffer = await response.arrayBuffer();
  onProgress?.(1);
  return new Blob([buffer], { type: "audio/mpeg" });
}


export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.position = "fixed";
  a.style.left = "-9999px";
  a.setAttribute("aria-hidden", "true");
  document.body.appendChild(a);
  a.click();
  // Appending the anchor makes the download reliable in Safari, mobile
  // Chrome, and browsers that ignore clicks on detached elements.
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 10_000);
}