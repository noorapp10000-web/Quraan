import { ayahMarkerNumber, type Verse } from "./quran-api";
import {
  HAFS_FONT_FAMILY,
  LATIN_FONTS,
  MARKER_STACK,
  arabicStack,
  latinStack,
  type ReelSettings,
} from "./reel-types";

export type FrameInput = {
  verse: Verse | undefined;
  activeWord: number;
  settings: ReelSettings;
  background: HTMLImageElement | HTMLVideoElement | null;
  surahName?: string | undefined;
  reciterName?: string | undefined;
  playbackTime?: number;
  clear?: boolean;
};

export type Token = { text: string; position: number; marker?: boolean };
const MAX_GROUP_WORDS = 4;

/** Use the Arabic-Indic verse number without unsupported Unicode ornament glyphs. */
export function markerToken(verseNumber: number, style: ReelSettings["markerStyle"]) {
  if (style === "none") return null;
  const n = ayahMarkerNumber(verseNumber);
  return style === "ornate" ? n : `(${n})`;
}

function stripAyahMarkers(text: string) {
  return text
    .replace(/(?:\u06DD|\u06DE|\u06DF|\u06E0)\s*[\d٠-٩]*\s*(?:\u06DE)?/g, "")
    .replace(/[﴾﴿]/g, "")
    // Remove Quranic annotation marks that appear as oversized symbols in
    // the browser and in rasterised exports (for example U+06ED ۭ).
    .replace(/[\u06D6-\u06DC\u06DE-\u06ED]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function verseTokens(verse: Verse, settings: ReelSettings): Token[] {
  const base = verse.words.length
    ? [...verse.words]
        .sort((a, b) => a.position - b.position)
        .map((w) => ({ text: stripAyahMarkers(w.text_uthmani), position: w.position }))
        .filter((w) => w.text)
    : verse.text_uthmani
        .split(/\s+/)
        .filter(Boolean)
        .map((t, i) => ({ text: stripAyahMarkers(t), position: i + 1 }))
        .filter((w) => w.text);
  const marker = markerToken(verse.verse_number, settings.markerStyle);
  return marker ? [...base, { text: marker, position: -1, marker: true }] : base;
}

/** Returns the word currently spoken, with a proportional fallback for missing timings. */
export function wordPositionForTime(verse: Verse, timeSeconds: number) {
  const words = verse.words.length
    ? verse.words.filter((word) => word.char_type_name === "word")
    : verse.text_uthmani.split(/\s+/).filter(Boolean).map((_, index) => ({ position: index + 1 }));
  if (!words.length) return -1;
  const timeMs = Math.max(0, timeSeconds * 1000);
  const validPositions = new Set(words.map((word) => word.position));
  const segments = verse.segments
    .filter(
      (segment) =>
        Number.isFinite(segment[0]) &&
        Number.isFinite(segment[1]) &&
        Number.isFinite(segment[2]) &&
        segment[2] >= segment[1] &&
        validPositions.has(segment[0]),
    )
    .sort((a, b) => a[1] - b[1]);
  if (segments.length) {
    // Keep the last spoken word during the natural pause before the next
    // segment. Returning the last segment for every gap makes word mode jump
    // to the end of the ayah and is especially visible in exported frames.
    let previous = segments[0]!;
    if (timeMs < previous[1]) return previous[0];
    for (const segment of segments) {
      if (timeMs < segment[1]) return previous[0];
      if (timeMs < segment[2]) return segment[0];
      previous = segment;
    }
    return previous[0];
  }
  const durationMs = Math.max(1, verse.durationMs || 0);
  const index = Math.min(words.length - 1, Math.floor((timeMs / durationMs) * words.length));
  return words[index]!.position;
}

/** Returns a non-overlapping group of up to four words for synchronized display. */
export function wordPositionsForTime(
  verse: Verse,
  timeSeconds: number,
  groupSize = MAX_GROUP_WORDS,
) {
  const safeGroupSize = Math.max(1, Math.min(MAX_GROUP_WORDS, Math.floor(groupSize)));
  const words = verse.words.length
    ? [...verse.words]
        .filter((word) => word.char_type_name === "word")
        .sort((a, b) => a.position - b.position)
    : verse.text_uthmani
        .split(/\s+/)
        .filter(Boolean)
        .map((_, index) => ({ position: index + 1 }));
  if (!words.length) return [];

  const activePosition = wordPositionForTime(verse, timeSeconds);
  const foundIndex = words.findIndex((word) => word.position === activePosition);
  const activeIndex = foundIndex >= 0 ? foundIndex : 0;
  const groupStart = Math.floor(activeIndex / safeGroupSize) * safeGroupSize;
  return words
    .slice(groupStart, groupStart + safeGroupSize)
    .map((word) => word.position);
}

/** Makes sure the selected web fonts are actually rasterised before drawing. */
export async function ensureFontsReady(settings: ReelSettings) {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts) return;
  const jobs = [
    `400 120px "${HAFS_FONT_FAMILY}"`,
    `400 64px "${LATIN_FONTS[settings.latinFont].family}"`,
  ];
  await Promise.all(
    jobs.map((f) => fonts.load(f, "بِسْمِ ٱللَّهِ ۝١ Say").catch(() => undefined)),
  );
  await fonts.ready.catch(() => undefined);
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  media: HTMLImageElement | HTMLVideoElement,
  w: number,
  h: number,
) {
  const mw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const mh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (!mw || !mh) return;
  const scale = Math.max(w / mw, h / mh);
  const dw = mw * scale;
  const dh = mh * scale;
  ctx.drawImage(media, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function gradientBackground(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#12241f");
  g.addColorStop(0.5, "#0f1b2a");
  g.addColorStop(1, "#1d1a10");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

type Line = { tokens: (Token & { width: number })[]; width: number };

function layoutTokens(
  ctx: CanvasRenderingContext2D,
  tokens: Token[],
  maxWidth: number,
  spaceWidth: number,
  arabicFont: string,
  markerFont: string,
): Line[] {
  const lines: Line[] = [];
  let line: Line = { tokens: [], width: 0 };
  for (const t of tokens) {
    ctx.font = t.marker ? markerFont : arabicFont;
    const width = ctx.measureText(t.text).width;
    const next = line.tokens.length ? line.width + spaceWidth + width : width;
    if (next > maxWidth && line.tokens.length) {
      lines.push(line);
      line = { tokens: [{ ...t, width }], width };
    } else {
      line.tokens.push({ ...t, width });
      line.width = next;
    }
  }
  if (line.tokens.length) lines.push(line);
  return lines;
}

function wrapPlain(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      out.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}

export function drawFrame(ctx: CanvasRenderingContext2D, input: FrameInput) {
  const { verse, activeWord, settings, background } = input;
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  if (input.clear !== false) ctx.clearRect(0, 0, w, h);
  gradientBackground(ctx, w, h);
  if (background) drawCover(ctx, background, w, h);

  // readability scrim
  const scrim = ctx.createLinearGradient(0, 0, 0, h);
  const s = Math.max(0, Math.min(1, settings.scrim));
  scrim.addColorStop(0, `rgba(0,0,0,${s})`);
  scrim.addColorStop(0.5, `rgba(0,0,0,${s * 0.35})`);
  scrim.addColorStop(1, `rgba(0,0,0,${s * 1.4})`);
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, w, h);

  if (!verse) return;

  const scale = w / 400; // preview box reference width
  const arabicPx = settings.arabicSize * scale;
  const transPx = settings.translationSize * scale;
  const boxW = (settings.width / 100) * w;
  const boxX = (settings.x / 100) * w;
  let y = (settings.y / 100) * h;

  ctx.save();
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  if (settings.glow) {
    ctx.shadowColor = "rgba(0,0,0,0.9)";
    ctx.shadowBlur = 10 * (w / 1080);
    ctx.shadowOffsetY = 4 * (w / 1080);
  }

  const arabicFont = `${arabicPx}px ${arabicStack(settings.font)}`;
  const markerFont = `${arabicPx * settings.markerScale}px ${MARKER_STACK}`;

  ctx.font = arabicFont;
  const spaceWidth = ctx.measureText("\u00A0").width || arabicPx * 0.25;

  const tokens = verseTokens(verse, settings);
  const groupPositions =
    settings.displayMode === "group"
      ? new Set(wordPositionsForTime(verse, input.playbackTime ?? 0))
      : undefined;
  const visiblePosition =
    settings.displayMode === "word"
      ? wordPositionForTime(verse, input.playbackTime ?? 0)
      : activeWord;
  const renderTokens =
    settings.displayMode === "word"
      ? tokens.filter((token) => token.position === visiblePosition)
      : settings.displayMode === "group"
        ? tokens.filter((token) => groupPositions?.has(token.position))
      : tokens;
  const lines = layoutTokens(ctx, renderTokens, boxW, spaceWidth, arabicFont, markerFont);
  const lineHeight = arabicPx * settings.lineHeight;

  for (const line of lines) {
    const slack = boxW - line.width;
    const offset =
      settings.align === "center" ? slack / 2 : settings.align === "left" ? slack : 0;
    // right-to-left: draw from the right edge of the line box
    let x = boxX + boxW - offset;
    for (const token of line.tokens) {
      ctx.font = token.marker ? markerFont : arabicFont;
      const isHighlighted = settings.highlightWords && token.position === activeWord;
      ctx.fillStyle = token.marker
        ? settings.textColor
        : isHighlighted
          ? settings.highlightColor
          : settings.textColor;
      ctx.globalAlpha = isHighlighted ? 1 : settings.textOpacity;
      const dy = token.marker ? arabicPx * (1 - settings.markerScale) * 0.5 : 0;
      ctx.fillText(token.text, x - token.width, y + dy);
      x -= token.width + spaceWidth;
    }
    y += lineHeight;
  }

  if (settings.showTranslation && verse.translation) {
    y += transPx * 0.9;
    ctx.font = `${transPx}px ${latinStack(settings.latinFont)}`;
    ctx.fillStyle = settings.translationColor;
    ctx.globalAlpha = settings.translationOpacity;
    ctx.direction = "ltr";
    ctx.textAlign =
      settings.align === "center" ? "center" : settings.align === "left" ? "left" : "right";
    const tx =
      settings.align === "center" ? boxX + boxW / 2 : settings.align === "left" ? boxX : boxX + boxW;
    for (const line of wrapPlain(ctx, verse.translation, boxW)) {
      ctx.fillText(line, tx, y);
      y += transPx * 1.45;
    }
    ctx.textAlign = "left";
    ctx.direction = "rtl";
  }

  if (settings.showLabels) {
    const pad = 0.045 * w;
    const labelPx = Math.max(transPx * 0.78, 14 * scale);
    ctx.globalAlpha = 0.88;
    ctx.globalAlpha = settings.labelOpacity;
    ctx.textBaseline = "alphabetic";
    if (input.reciterName) {
      ctx.font = `${labelPx}px ${latinStack(settings.latinFont)}`;
      ctx.fillStyle = settings.textColor;
      ctx.textAlign = "left";
      ctx.fillText(input.reciterName, pad, h - pad);
    }
    if (input.surahName) {
      ctx.font = `${labelPx * 1.15}px ${arabicStack(settings.font)}`;
      ctx.fillStyle = settings.textColor;
      ctx.textAlign = "right";
      ctx.fillText(input.surahName, w - pad, h - pad);
    }
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}
