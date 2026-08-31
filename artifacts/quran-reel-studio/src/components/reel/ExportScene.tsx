import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CanvasPreview } from "./CanvasPreview";
import type { Verse } from "@/lib/quran-api";
import type { BackgroundMedia, ReelSettings } from "@/lib/reel-types";
import { wordPositionForTime, wordPositionsForTime } from "@/lib/reel-render";

export type ExportPayload = {
  verses: Verse[];
  settings: ReelSettings;
  background?: BackgroundMedia;
  surahName?: string;
  reciterName?: string;
};

declare global {
  interface Window {
    __QURAN_EXPORT_PAYLOAD__?: ExportPayload;
    __QURAN_EXPORT_SET_TIME__?: (time: number) => void;
    __QURAN_EXPORT_RENDERED_TIME__?: number;
    __QURAN_EXPORT_FRAME_KEY__?: string;
    __QURAN_EXPORT_MEDIA_TIME__?: number;
    __QURAN_EXPORT_READY__?: boolean;
  }
}

function resolveFrame(verses: Verse[], time: number) {
  let cursor = 0;
  for (let index = 0; index < verses.length; index += 1) {
    const verse = verses[index]!;
    const duration = Math.max(0.05, (verse.durationMs || 0) / 1000);
    if (time < cursor + duration || index === verses.length - 1) {
      return { verse, index, localTime: Math.max(0, time - cursor), duration };
    }
    cursor += duration;
  }
  return { verse: verses[0], index: 0, localTime: 0, duration: 0.05 };
}

export function ExportScene({ payload }: { payload: ExportPayload }) {
  const [time, setTime] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const frame = useMemo(() => resolveFrame(payload.verses, time), [payload.verses, time]);
  const activeWord =
    payload.settings.displayMode === "word" ||
    payload.settings.displayMode === "group" ||
    payload.settings.highlightWords
      ? wordPositionForTime(frame.verse, frame.localTime)
      : -1;
  const groupPositions =
    payload.settings.displayMode === "group"
      ? wordPositionsForTime(frame.verse, frame.localTime)
      : [];
  const frameKey = [
    frame.index,
    payload.settings.displayMode,
    payload.settings.displayMode === "word" ||
    payload.settings.displayMode === "group" ||
    payload.settings.highlightWords
      ? activeWord
      : "",
    payload.settings.displayMode === "group" ? groupPositions.join(",") : "",
  ].join(":");

  // This runs after React commits the new frame to the DOM. The exporter
  // waits for this acknowledgement instead of guessing with a fixed number
  // of animation frames, which prevents stale or mixed ayah screenshots.
  useLayoutEffect(() => {
    window.__QURAN_EXPORT_RENDERED_TIME__ = time;
    window.__QURAN_EXPORT_FRAME_KEY__ = frameKey;
  }, [frameKey, time]);

  useEffect(() => {
    document.documentElement.dataset.quranExport = "true";
    document.body.dataset.quranExport = "true";
    window.__QURAN_EXPORT_SET_TIME__ = setTime;
    return () => {
      delete document.documentElement.dataset.quranExport;
      delete document.body.dataset.quranExport;
      delete window.__QURAN_EXPORT_SET_TIME__;
    };
  }, []);

  useEffect(() => {
    const fonts = document.fonts?.ready ?? Promise.resolve();
    void fonts.then(() => {
      window.__QURAN_EXPORT_READY__ = true;
    });
  }, []);

  return (
    <main
      data-export-root="true"
      style={{
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: "transparent",
      }}
    >
      <CanvasPreview
        verse={frame.verse}
        activeWord={activeWord}
        settings={payload.settings}
        setSettings={() => undefined}
        background={null}
        overlayOnly
        videoRef={videoRef}
        imageRef={imageRef}
        surahName={payload.surahName}
        reciterName={payload.reciterName}
        exportMode
        playbackTime={frame.localTime}
      />
    </main>
  );
}
