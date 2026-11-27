import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import type { Verse } from "@/lib/quran-api";
import { markerToken, wordPositionForTime, wordPositionsForTime } from "@/lib/reel-render";
import {
  ASPECTS,
  MARKER_STACK,
  arabicStack,
  latinStack,
  type BackgroundMedia,
  type ReelSettings,
} from "@/lib/reel-types";

type Props = {
  verse: Verse | undefined;
  activeWord: number;
  settings: ReelSettings;
  setSettings: (
    patch: Partial<ReelSettings> | ((prev: ReelSettings) => Partial<ReelSettings>),
  ) => void;
  background: BackgroundMedia;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  imageRef: React.RefObject<HTMLImageElement | null>;
  surahName?: string | undefined;
  reciterName?: string | undefined;
  exportMode?: boolean;
  overlayOnly?: boolean;
  mediaTime?: number;
  playbackTime?: number;
  transitionProgress?: number;
};

function stripAyahMarkers(text: string) {
  return text
    .replace(/(?:\u06DD|\u06DE|\u06DF|\u06E0)\s*[\d٠-٩]*\s*(?:\u06DE)?/gu, "")
    .replace(/[﴾﴿]/g, "")
    // Quran.com includes annotation marks such as U+06ED (ۭ) in some
    // word tokens. They render as oversized circles in the Hafs webfont.
    .replace(/[\u06D6-\u06DC\u06DE-\u06ED]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export const CanvasPreview = memo(function CanvasPreview({
  verse,
  activeWord,
  settings,
  setSettings,
  background,
  videoRef,
  imageRef,
  surahName,
  reciterName,
  exportMode = false,
  overlayOnly = false,
  mediaTime = 0,
  playbackTime = 0,
  transitionProgress = 1,
}: Props) {
  const { w, h } = ASPECTS[settings.aspect];
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [previewWidth, setPreviewWidth] = useState(400);
  useEffect(() => {
    const node = previewRef.current;
    if (!node) return;
    const update = () => setPreviewWidth(node.clientWidth || 400);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const previewScale = previewWidth / 400;

  const words = useMemo(
    () =>
      verse
        ? verse.words?.length
          ? [...verse.words]
              .sort((a, b) => a.position - b.position)
              .map((wd) => ({
                text: stripAyahMarkers(wd.text_uthmani),
                position: wd.position,
                translation: wd.translation,
              }))
              .filter((word) => word.text)
          : stripAyahMarkers(verse.text_uthmani)
              .split(/\s+/)
              .filter(Boolean)
              .map((t, i) => ({ text: t, position: i + 1, translation: undefined as string | undefined }))
        : [],
    [verse],
  );

  const latin = latinStack(settings.latinFont);
  const arabic = arabicStack(settings.font);
  const marker = verse ? markerToken(verse.verse_number, settings.markerStyle) : null;
  const textAlign = settings.align;
  const displayWordPosition =
    verse && settings.displayMode === "word"
      ? wordPositionForTime(verse, playbackTime)
      : activeWord;
  const visibleGroupPositions =
    verse && settings.displayMode === "group"
      ? new Set(wordPositionsForTime(verse, playbackTime))
      : null;
  const visibleWord = words.find((word) => word.position === displayWordPosition) ?? words[0];
  // Translation follows the display mode: full-ayah text in "full" mode, the
  // visible word's translation in "word" mode, and the joined translations of
  // the visible group in "group" mode. Falls back to the full-ayah
  // translation when per-word translations are unavailable.
  const displayTranslation = useMemo(() => {
    if (!verse || !settings.showTranslation) return "";
    if (settings.displayMode === "word") {
      return visibleWord?.translation?.trim() || verse.translation || "";
    }
    if (settings.displayMode === "group" && visibleGroupPositions) {
      const parts = words
        .filter((word) => visibleGroupPositions.has(word.position))
        .map((word) => word.translation?.trim())
        .filter((part): part is string => Boolean(part));
      if (parts.length) return parts.join(" ");
    }
    return verse.translation || "";
  }, [verse, settings.showTranslation, settings.displayMode, visibleWord, visibleGroupPositions, words]);
  const wordIsHighlighted = settings.highlightWords && visibleWord?.position === activeWord;

  useEffect(() => {
    if (!exportMode || overlayOnly || background?.kind !== "video" || !videoRef.current) return;
    const video = videoRef.current;
    if (Number.isFinite(mediaTime)) video.currentTime = Math.max(0, mediaTime);
    video.pause();
  }, [background?.kind, exportMode, mediaTime, overlayOnly, videoRef]);

  return (
    <div ref={previewRef} className={exportMode ? "h-full w-full" : "w-full max-w-[420px]"}>
      <div
        data-export-canvas={exportMode ? "true" : undefined}
        className={`relative overflow-hidden ${
          exportMode ? "h-full w-full rounded-none border-0 shadow-none" : "rounded-2xl border border-border shadow-2xl shadow-black/60"
        }`}
        style={exportMode ? undefined : { aspectRatio: `${w} / ${h}` }}
      >
      {background?.kind === "image" && (
        <img
          ref={imageRef}
          src={background.url}
          alt="خلفية المقطع"
          crossOrigin="anonymous"
          className="absolute inset-0 h-full w-full bg-black object-contain"
        />
      )}
      {background?.kind === "video" && (
        <video
          ref={videoRef}
          src={background.url}
          className="absolute inset-0 h-full w-full bg-black object-contain"
          autoPlay
          loop
          muted
          playsInline
        />
      )}
      {!background && !overlayOnly && <div className="reel-gradient absolute inset-0" />}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(to bottom, rgba(0,0,0,${settings.scrim}), rgba(0,0,0,${
            settings.scrim * 0.35
          }) 50%, rgba(0,0,0,${Math.min(1, settings.scrim * 1.4)}))`,
        }}
      />

      {exportMode ? (
        <div
          className="absolute rounded-xl px-2 py-2 ring-1 ring-transparent"
          style={{
            left: `${settings.x}%`,
            top: `${settings.y}%`,
            width: `${settings.width}%`,
          }}
        >
          <p
            dir="rtl"
            style={{
              fontFamily: arabic,
              fontSize: `${settings.arabicSize * previewScale}px`,
              lineHeight: settings.lineHeight,
              color: settings.textColor,
              opacity: settings.textOpacity,
              textAlign,
              textShadow: settings.glow ? "0 4px 6px rgba(0,0,0,0.9)" : "none",
            }}
          >
            {settings.displayMode === "word" ? (
              <span style={{ color: wordIsHighlighted ? settings.highlightColor : undefined }}>
                {visibleWord?.text ?? ""}
              </span>
            ) : (
              words
                .filter(
                  (word) =>
                    settings.displayMode !== "group" ||
                    visibleGroupPositions?.has(word.position),
                )
                .map((word) => (
                <span
                  key={word.position}
                  style={{
                    color:
                       settings.highlightWords && word.position === activeWord
                         ? settings.highlightColor
                         : undefined,
                  }}
                  className="transition-colors duration-150"
                >
                  {word.text}{" "}
                </span>
                ))
            )}
            {settings.displayMode === "full" && marker && (
              <span
                className="ayah-marker"
                style={{
                  fontFamily: MARKER_STACK,
                   color: settings.textColor,
                  fontSize: `${settings.arabicSize * settings.markerScale * previewScale}px`,
                }}
                aria-label={`رقم الآية ${verse?.verse_number ?? ""}`}
              >
                {marker}
              </span>
            )}
          </p>
          {settings.showTranslation && displayTranslation && (
            <p
              dir="ltr"
              className="mt-2 leading-snug"
              style={{
                fontFamily: latin,
              fontSize: `${settings.translationSize * previewScale}px`,
                color: settings.translationColor,
              opacity: settings.translationOpacity,
                letterSpacing: "0.01em",
                textAlign,
                textShadow: settings.glow ? "0 4px 6px rgba(0,0,0,0.9)" : "none",
              }}
            >
              {displayTranslation}
            </p>
          )}
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={verse?.verse_key ?? "empty"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.38, ease: "easeInOut" }}
            className="absolute rounded-xl px-2 py-2 ring-1 ring-transparent"
            style={{
              left: `${settings.x}%`,
              top: `${settings.y}%`,
              width: `${settings.width}%`,
            }}
          >
            <p
              dir="rtl"
              style={{
                fontFamily: arabic,
                fontSize: `${settings.arabicSize * previewScale}px`,
                lineHeight: settings.lineHeight,
                color: settings.textColor,
                opacity: settings.textOpacity,
                textAlign,
                textShadow: settings.glow ? "0 4px 6px rgba(0,0,0,0.9)" : "none",
              }}
            >
              {settings.displayMode === "word" ? (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={visibleWord?.position ?? "empty"}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    style={{ color: wordIsHighlighted ? settings.highlightColor : undefined }}
                  >
                    {visibleWord?.text ?? ""}
                  </motion.span>
                </AnimatePresence>
              ) : (
                words
                  .filter(
                    (word) =>
                      settings.displayMode !== "group" ||
                      visibleGroupPositions?.has(word.position),
                  )
                  .map((word) => (
                  <span
                    key={word.position}
                     style={{
                       color:
                         settings.highlightWords && word.position === activeWord
                           ? settings.highlightColor
                           : undefined,
                     }}
                    className="transition-colors duration-150"
                  >
                    {word.text}{" "}
                  </span>
                  ))
              )}
              {settings.displayMode === "full" && marker && (
                <span
                  className="ayah-marker"
                  style={{
                    fontFamily: MARKER_STACK,
                    color: settings.textColor,
                    fontSize: `${settings.arabicSize * settings.markerScale * previewScale}px`,
                  }}
                  aria-label={`رقم الآية ${verse?.verse_number ?? ""}`}
                >
                  {marker}
                </span>
              )}
            </p>
            {settings.showTranslation && displayTranslation && (
              <p
                dir="ltr"
                className="mt-2 leading-snug"
                style={{
                  fontFamily: latin,
                  fontSize: `${settings.translationSize * previewScale}px`,
                  color: settings.translationColor,
                  opacity: settings.translationOpacity,
                  letterSpacing: "0.01em",
                  textAlign,
                  textShadow: settings.glow ? "0 4px 6px rgba(0,0,0,0.9)" : "none",
                }}
              >
                {displayTranslation}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      )}

      {settings.showLabels && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-4 pb-4 opacity-90 drop-shadow-[0_3px_5px_rgba(0,0,0,0.9)]"
          style={{
            fontSize: `${Math.max(11, settings.translationSize * 0.78 * previewScale)}px`,
            color: settings.textColor,
            opacity: settings.labelOpacity,
          }}
        >
          <span
            dir="rtl"
            style={{
              fontFamily: arabic,
              fontSize: `${Math.max(14, settings.translationSize * 1.05 * previewScale)}px`,
            }}
            className="truncate"
          >
            {reciterName ?? ""}
          </span>

          <span
            dir="rtl"
            style={{
              fontFamily: arabic,
              fontSize: `${Math.max(14, settings.translationSize * 1.05 * previewScale)}px`,
            }}
            className="truncate"
          >
            {surahName ?? ""}
          </span>
        </div>
      )}
      </div>
      {!exportMode && <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-border bg-card/80 p-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between" dir="rtl">
         <span className="px-1 font-semibold text-foreground/75">تحريك موضع النص</span>
         <div className="grid w-full grid-cols-4 gap-2 sm:w-auto sm:min-w-[212px]" dir="ltr">
          {[
            { label: "تحريك لليسار", icon: ChevronLeft, dx: -2, dy: 0 },
            { label: "تحريك لليمين", icon: ChevronRight, dx: 2, dy: 0 },
            { label: "تحريك لأعلى", icon: ChevronUp, dx: 0, dy: -2 },
            { label: "تحريك لأسفل", icon: ChevronDown, dx: 0, dy: 2 },
          ].map(({ label, icon: Icon, dx, dy }) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              onClick={() =>
                setSettings((prev) => ({
                  x: Math.max(0, Math.min(100 - prev.width, prev.x + dx)),
                  y: Math.max(0, Math.min(92, prev.y + dy)),
                }))
              }
              data-testid={`button-position-${dx === -2 ? "left" : dx === 2 ? "right" : dy === -2 ? "up" : "down"}`}
               className="flex h-10 min-w-0 items-center justify-center rounded-xl border border-border/80 bg-background/70 text-foreground/75 shadow-sm transition hover:-translate-y-0.5 hover:border-accent/60 hover:bg-secondary hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0"
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>}
    </div>
  );
});
