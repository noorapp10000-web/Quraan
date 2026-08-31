export type AspectKey = "9:16" | "16:9" | "1:1" | "4:5";

export const ASPECTS: Record<AspectKey, { w: number; h: number; label: string }> = {
  "9:16": { w: 1080, h: 1920, label: "Vertical Reel" },
  "4:5": { w: 1080, h: 1350, label: "Portrait Post" },
  "1:1": { w: 1080, h: 1080, label: "Square" },
  "16:9": { w: 1920, h: 1080, label: "Landscape" },
};

type FontDef = { label: string; family: string; group: string };

/** The only Arabic typeface in the editor: the Hafs script of the King Fahd Complex mushaf. */
export const HAFS_FONT_FAMILY = "KFGQPC Uthmanic Script HAFS";
export const ARABIC_FONTS = {
  hafs: {
    label: "مصحف حفص — مجمع الملك فهد",
    family: HAFS_FONT_FAMILY,
    group: "مصحف حفص",
  },
} satisfies Record<string, FontDef>;

export type FontKey = keyof typeof ARABIC_FONTS;

export const LATIN_FONTS = {
  questrial: { label: "Questrial", family: "Questrial", group: "Clean Sans" },
  inter: { label: "Inter", family: "Inter", group: "Clean Sans" },
  poppins: { label: "Poppins", family: "Poppins", group: "Clean Sans" },
  montserrat: { label: "Montserrat", family: "Montserrat", group: "Clean Sans" },
  raleway: { label: "Raleway", family: "Raleway", group: "Clean Sans" },
  manrope: { label: "Manrope", family: "Manrope", group: "Clean Sans" },
  outfit: { label: "Outfit", family: "Outfit", group: "Clean Sans" },
  urbanist: { label: "Urbanist", family: "Urbanist", group: "Clean Sans" },
  sora: { label: "Sora", family: "Sora", group: "Clean Sans" },
  "space-grotesk": { label: "Space Grotesk", family: "Space Grotesk", group: "Clean Sans" },
  "josefin-sans": { label: "Josefin Sans", family: "Josefin Sans", group: "Clean Sans" },
  nunito: { label: "Nunito", family: "Nunito", group: "Clean Sans" },
  "playfair-display": {
    label: "Playfair Display",
    family: "Playfair Display",
    group: "Elegant Serif",
  },
  "cormorant-garamond": {
    label: "Cormorant Garamond",
    family: "Cormorant Garamond",
    group: "Elegant Serif",
  },
  "dm-serif-display": {
    label: "DM Serif Display",
    family: "DM Serif Display",
    group: "Elegant Serif",
  },
  lora: { label: "Lora", family: "Lora", group: "Elegant Serif" },
  "libre-baskerville": {
    label: "Libre Baskerville",
    family: "Libre Baskerville",
    group: "Elegant Serif",
  },
  merriweather: { label: "Merriweather", family: "Merriweather", group: "Elegant Serif" },
  "roboto-slab": { label: "Roboto Slab", family: "Roboto Slab", group: "Elegant Serif" },
  "eb-garamond": { label: "EB Garamond", family: "EB Garamond", group: "Elegant Serif" },
  oswald: { label: "Oswald", family: "Oswald", group: "Display" },
  "bebas-neue": { label: "Bebas Neue", family: "Bebas Neue", group: "Display" },
  anton: { label: "Anton", family: "Anton", group: "Display" },
  "archivo-black": { label: "Archivo Black", family: "Archivo Black", group: "Display" },
  "dancing-script": { label: "Dancing Script", family: "Dancing Script", group: "Handwritten" },
  "great-vibes": { label: "Great Vibes", family: "Great Vibes", group: "Handwritten" },
  "parisienne": { label: "Parisienne", family: "Parisienne", group: "Handwritten" },
} satisfies Record<string, FontDef>;

export type LatinFontKey = keyof typeof LATIN_FONTS;

const quote = (family: string) => `"${family}"`;

export const arabicStack = (key: FontKey) =>
  quote(ARABIC_FONTS[key].family);

export const latinStack = (key: LatinFontKey) =>
  `${quote(LATIN_FONTS[key].family)}, Inter, system-ui, sans-serif`;

/** The Hafs font also carries the mushaf end-of-ayah markers. */
export const MARKER_STACK = quote(HAFS_FONT_FAMILY);

/** Backwards-compatible alias used by older code paths. */
export const FONTS = ARABIC_FONTS;

export const GOOGLE_FONTS_HREF = `https://fonts.googleapis.com/css2?${[
  ...Object.values(LATIN_FONTS).map((f) => f.family),
]
  .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}`)
  .join("&")}&display=swap`;

export type QualityKey = "1080p" | "1440p";
export type VideoFormat = "mp4";

export const QUALITY: Record<QualityKey, { height: number; label: string }> = {
  "1080p": { height: 1920, label: "1080p" },
  "1440p": { height: 2560, label: "2K" },
};

/** Exact output dimensions used by both the UI and the recorder. */
export const EXPORT_DIMENSIONS: Record<AspectKey, Record<QualityKey, { width: number; height: number }>> = {
  "9:16": {
    "1080p": { width: 1080, height: 1920 },
    "1440p": { width: 1440, height: 2560 },
  },
  "4:5": {
    "1080p": { width: 1080, height: 1350 },
    "1440p": { width: 1440, height: 1800 },
  },
  "1:1": {
    "1080p": { width: 1080, height: 1080 },
    "1440p": { width: 1440, height: 1440 },
  },
  "16:9": {
    "1080p": { width: 1920, height: 1080 },
    "1440p": { width: 2560, height: 1440 },
  },
};

export type MarkerStyle = "ornate" | "brackets" | "none";
export type TextAlign = "center" | "right" | "left";
export type DisplayMode = "full" | "word" | "group";

export type ReelSettings = {
  aspect: AspectKey;
  font: FontKey;
  latinFont: LatinFontKey;
  arabicSize: number;
  translationSize: number;
  lineHeight: number;
  textColor: string;
  textOpacity: number;
  highlightColor: string;
  translationColor: string;
  translationOpacity: number;
  markerStyle: MarkerStyle;
  markerScale: number;
  quality: QualityKey;
  videoFormat: VideoFormat;
  displayMode: DisplayMode;
  highlightWords: boolean;
  showTranslation: boolean;
  showLabels: boolean;
  glow: boolean;
  scrim: number;
  labelOpacity: number;
  align: TextAlign;
  /** overlay box position/size in % of the canvas */
  x: number;
  y: number;
  width: number;
};

export type BackgroundMedia = {
  kind: "image" | "video";
  url: string;
  name: string;
  duration?: number;
} | null;

export const DEFAULT_SETTINGS: ReelSettings = {
  aspect: "9:16",
  font: "hafs",
  latinFont: "questrial",
  arabicSize: 40,
  translationSize: 17,
  lineHeight: 1.9,
  textColor: "#ffffff",
  textOpacity: 1,
  highlightColor: "#f5c451",
  translationColor: "#eae4d6",
  translationOpacity: 1,
  markerStyle: "ornate",
  markerScale: 1,
  quality: "1440p",
  videoFormat: "mp4",
  displayMode: "full",
  highlightWords: true,
  showTranslation: false,
  showLabels: true,
  glow: true,
  scrim: 0.35,
  labelOpacity: 0.9,
  align: "center",
  x: 6,
  y: 40,
  width: 88,
};
