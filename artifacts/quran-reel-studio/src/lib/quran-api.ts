const BASE = "https://api.quran.com/api/v4";
const QUL_BASE = "https://qul.tarteel.ai/api/v1";

export type Chapter = {
  id: number;
  name_simple: string;
  name_arabic: string;
  verses_count: number;
};

export type Reciter = {
  id: number;
  reciter_name: string;
  style?: string | null;
};

export type QulReciter = {
  id: number;
  name: string;
  reciter_name: string;
  style?: string | null;
  hasSegments: boolean;
  segmentsCount: number;
  /** Other QUL ids for the same reciter, tried when the primary copy lacks word timing. */
  variantIds?: number[];
};


export type Word = {
  position: number;
  text_uthmani: string;
  char_type_name: string;
  /** Per-word English translation (from quran.com), when available. */
  translation?: string;
};

export type Verse = {
  id: number;
  verse_key: string;
  verse_number: number;
  text_uthmani: string;
  words: Word[];
  translation: string;
  audioUrl: string | null;
  /** [wordPosition, startMs, endMs] relative to this ayah's display window */
  segments: [number, number, number][];
  durationMs: number;
  /** Set for continuous full-surah recitations (QUL). */
  trackUrl?: string;
  /** Absolute cut points of the clip inside the surah file, in ms. */
  trackStartMs?: number;
  trackEndMs?: number;
  /** Total duration of the surah file, in ms. */
  trackDurationMs?: number;
  /** Start of this ayah's window relative to the clip start, in ms. */
  offsetMs?: number;

};

/** Trusted English translations available on quran.com. */
export const TRANSLATIONS: { id: number; label: string }[] = [
  { id: 20, label: "Saheeh International" },
  { id: 85, label: "M.A.S. Abdel Haleem" },
  { id: 84, label: "Mufti Taqi Usmani" },
  { id: 203, label: "Al-Hilali & Khan" },
  { id: 19, label: "M. Pickthall" },
  { id: 22, label: "A. Yusuf Ali" },
  { id: 57, label: "Transliteration" },
];

const API_TIMEOUT_MS = 30_000;
const API_ATTEMPTS = 2;

async function requestJson<T>(url: string, source: "Quran" | "QUL"): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= API_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        const error = new Error(`${source} API error (${res.status})`);
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw error;
        }
        throw error;
      }
      return (await res.json()) as T;
    } catch (error) {
      lastError = error;
      if (attempt < API_ATTEMPTS) {
        await new Promise((resolve) => window.setTimeout(resolve, 500 * attempt));
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }
  if (lastError instanceof DOMException && lastError.name === "AbortError") {
    throw new Error(`انتهت مهلة الاتصال بمصدر ${source}. أعد المحاولة.`);
  }
  throw lastError instanceof Error ? lastError : new Error(`تعذّر الاتصال بمصدر ${source}.`);
}

async function getJson<T>(path: string): Promise<T> {
  return requestJson<T>(`${BASE}${path}`, "Quran");
}

async function getQulJson<T>(path: string): Promise<T> {
  return requestJson<T>(`${QUL_BASE}${path}`, "QUL");
}

export async function fetchChapters(): Promise<Chapter[]> {
  const data = await getJson<{ chapters: Chapter[] }>("/chapters?language=en");
  return data.chapters;
}

export async function fetchReciters(): Promise<Reciter[]> {
  const data = await getJson<{ recitations: Reciter[] }>("/resources/recitations?language=en");
  return data.recitations;
}

type QulReciterResponse = {
  id: number;
  name: string;
  style?: string | null;
  has_segments?: boolean;
  segments_count?: number;
};

/** A recitation is only offered when QUL has timing rows for every ayah. */
const FULL_TIMING_SEGMENTS = 6236;

/**
 * QUL advertises `segments_count: 6236` (one row per ayah) even for copies that
 * ship ayah-level timing only, with an empty word `segments` array. These ids
 * were verified against /audio/surah_segments to return real word-level rows.
 */
const WORD_TIMING_RECITATION_IDS = new Set([
  1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 13, 14, 65, 159, 161, 164, 170, 172, 173, 174, 175, 176, 177, 179,
]);

/**
 * Surah-by-surah QUL recitations that carry complete word timing. One MP3 per
 * surah keeps the recitation continuous, so no ayah files are stitched.
 */
export async function fetchQulReciters(): Promise<QulReciter[]> {
  const data = await getQulJson<{ recitations: QulReciterResponse[] }>("/audio/surah_recitations");
  const eligible = data.recitations
    .filter(
      (item) =>
        item.name?.trim() &&
        item.id > 0 &&
        item.has_segments === true &&
        (item.segments_count ?? 0) >= FULL_TIMING_SEGMENTS &&
        WORD_TIMING_RECITATION_IDS.has(item.id),
    )

    .map((item) => ({
      id: item.id,
      name: item.name.trim(),
      reciter_name: arabicReciterName(item.name),
      style: item.style ?? null,
      hasSegments: true,
      segmentsCount: item.segments_count ?? 0,
      variantIds: [] as number[],
    }));

  // QUL lists the same reciter several times (translation overdubs, streaming
  // mirrors, archived copies). Collapse them to one row per display name,
  // preferring the plain recitation over the derived variants. Duplicate ids are
  // kept as fallbacks: some QUL copies advertise full timing but ship ayah-level
  // rows only (e.g. Yasser ad-Dussary id 97 has no word segments while the
  // Murattal copy id 174 does), so playback falls back to a working variant.
  const isDerived = (name: string) => /\bwith\b|\bstreaming\b|\barchived\b|translation/i.test(name);
  const byDisplayName = new Map<string, (typeof eligible)[number][]>();
  for (const reciter of eligible) {
    const bucket = byDisplayName.get(reciter.reciter_name);
    if (bucket) bucket.push(reciter);
    else byDisplayName.set(reciter.reciter_name, [reciter]);
  }

  const collapsed = [...byDisplayName.values()].map((bucket) => {
    const ordered = [...bucket].sort((a, b) => {
      const derived = Number(isDerived(a.name)) - Number(isDerived(b.name));
      if (derived !== 0) return derived;
      return a.id - b.id;
    });
    const primary = ordered[0]!;
    return { ...primary, variantIds: ordered.slice(1).map((item) => item.id) };
  });

  return collapsed.sort((a, b) => a.reciter_name.localeCompare(b.reciter_name, "ar"));
}


/** Arabic display names for the reciters used by Quran.com and QUL. */
export function arabicReciterName(name: string): string {
  const normalized = name
    .replace(/[_`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  const withoutStyle = normalized
    .replace(/\s*-\s*(murattal|mujawwad|muallim)\b.*$/i, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\bwith\b.*$/i, "")
    .replace(/\bstreaming\b/i, "")
    .replace(/\s*\(archived\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const key = withoutStyle.replace(/[^a-z0-9]/g, "");

  const names: Record<string, string> = {
    abdulbasetabdulsamad: "عبد الباسط عبد الصمد",
    abdulbasit: "عبد الباسط عبد الصمد",
    abdulbasitabdulsamad: "عبد الباسط عبد الصمد",
    abdulsamadquranexplorercom: "عبد الصمد",
    abdulrahmanassudais: "عبد الرحمن السديس",
    abdurrahmanassudais: "عبد الرحمن السديس",
    abdurrahmaanasudais: "عبد الرحمن السديس",
    abubakralshatri: "أبو بكر الشاطري",
    abubakrashshaatree: "أبو بكر الشاطري",
    haniarrifai: "هاني الرفاعي",
    hanirifai: "هاني الرفاعي",
    mahmoudkhalilalhusary: "محمود خليل الحصري",
    mahmoudkhaleelalhusary: "محمود خليل الحصري",
    husary: "محمود خليل الحصري",
    hudhaify: "علي بن عبد الرحمن الحذيفي",
    misharirashidalafasy: "مشاري راشد العفاسي",
    alafasy: "مشاري راشد العفاسي",
    mohamedsiddiqalminshawi: "محمد صديق المنشاوي",
    mohammedsiddiqalminshawi: "محمد صديق المنشاوي",
    menshawi: "محمد صديق المنشاوي",
    saudashshuraym: "سعود الشريم",
    saudalshuraim: "سعود الشريم",
    saoodbinibraaheemashshuraym: "سعود بن إبراهيم الشريم",
    mohamedaltablawi: "محمد محمود الطبلاوي",
    mohammadaltablaway: "محمد محمود الطبلاوي",
    maheralmuaiqly: "ماهر المعيقلي",
    abdullahbasfar: "عبد الله بصفر",
    abdullaah3awwaadaljuhaynee: "عبد الله عواد الجهني",
    ahmedibnalialajamy: "أحمد بن علي العجمي",
    ghamadi: "سعد الغامدي",
    saadalghamdi: "سعد الغامدي",
    muhammadayyoub: "محمد أيوب",
    muhammadjibreel: "محمد جبريل",
    mustafaismail: "مصطفى إسماعيل",
    ibrahimakhdar: "إبراهيم الأخضر",
    salahalbudair: "صلاح البدير",
    abdullahmatroud: "عبد الله المطرود",
    muhammadabdulkareem: "محمد عبد الكريم",
    khalifaaltunaiji: "خليفة الطنيجي",
    mahmoudalibanna: "محمود علي البنا",
    salaahabdulrahmanbukhatir: "صلاح عبد الرحمن بخاطر",
    muhsinalqasim: "محسن القاسم",
    ahmedneana: "أحمد نعينع",
    khalidabdullahalqahtanee: "خالد عبد الله القحطاني",
    yasseraldosari: "ياسر الدوسري",
    yasseraddussary: "ياسر الدوسري",
    nasseralqatami: "ناصر القطامي",
    alihajjalsuesy: "علي حجاج السويسي",
    sahlyassin: "سهل ياسين",
    azizalili: "عزيز عليلي",
    yasersalamah: "ياسر سلامة",
    akramalalaqimy: "أكرم العلاقمي",
    alijaber: "علي جابر",
    faresabbad: "فارس عباد",
    aymansowaid: "أيمن سويد",
    karimmansooriiran: "كريم منصوري",
    parhizgar64kbps: "شهریار پرهیزگار",
    ahmadalnufais: "أحمد النفيس",
    saudalshuraim2: "سعود الشريم",
    mahmoudhusary: "محمود خليل الحصري",
    saadghamadi: "سعد الغامدي",
    mostafaismaeel: "مصطفى إسماعيل",
    mohammadaltablawi: "محمد محمود الطبلاوي",
    ahmadnauina: "أحمد نعينع",
    sahlyasin: "سهل ياسين",
    salahbukhatir: "صلاح بخاطر",
    akramalalaqmi: "أكرم العلاقمي",
    alihajjajalsouasi: "علي حجاج السويسي",
    mahmoodalialbana: "محمود علي البنا",
    bandarbaleela: "بندر بليلة",
    muhammadsiddiqalminshawy: "محمد صديق المنشاوي",
    abdullahalijabir: "عبد الله علي جابر",
    abdulbasitabdussamad: "عبد الباسط عبد الصمد",
    abdulbasetabdussamad: "عبد الباسط عبد الصمد",
    abdulrahmanalsudais: "عبد الرحمن السديس",
    misharialafasy: "مشاري راشد العفاسي",
    misharibnrashidalafasy: "مشاري راشد العفاسي",
    mishariibnrashidalafasy: "مشاري راشد العفاسي",
    abdullahawadaljuhani: "عبد الله عواد الجهني",
    khalidaljalil: "خالد الجليل",
    hadytoure: "هادي توريه",
    alijonqori: "علي جان قاري",
    badralturki: "بدر التركي",
    mansouralsalimi1444h: "منصور السالمي",
    mansouralsalimi: "منصور السالمي",
  };

  const arabicName = names[key] ?? withoutStyle.replace(/\b\w/g, (c) => c.toUpperCase());
  const style = normalized.includes("mujawwad")
    ? "مجوّد"
    : normalized.includes("muallim")
      ? "معلّم"
      : normalized.includes("murattal")
        ? "مرتل"
        : "";
  const archived = normalized.includes("archived") ? " — مؤرشف" : "";
  return `${arabicName}${style ? ` — ${style}` : ""}${archived}`;
}

/**
 * Cleans translation markup without altering the wording:
 * footnote <sup> markers are dropped entirely (their digits must never leak
 * into the sentence), remaining tags are stripped, entities decoded.
 */
export function cleanTranslation(raw: string): string {
  return raw
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, "")
    .replace(/<sup\b[^>]*\/>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const absoluteAudio = (url: string) =>
  url.startsWith("http") ? url : url.startsWith("//") ? `https:${url}` : `https://verses.quran.com/${url}`;

type RawWord = {
  position: number;
  text_uthmani: string;
  char_type_name: string;
  translation?: { text?: string } | string;
};

type RawVerse = {
  id: number;
  verse_key: string;
  verse_number: number;
  text_uthmani: string;
  words?: RawWord[];
  translations?: { text: string }[];
  audio?: { url?: string; segments?: number[][]; duration?: number } | null;
};

function wordTranslationText(value: RawWord["translation"]): string | undefined {
  if (!value) return undefined;
  const text = typeof value === "string" ? value : value.text ?? "";
  const cleaned = text.trim();
  return cleaned || undefined;
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Verse number written with Arabic-Indic digits. */
export const ayahMarkerNumber = (n: number) =>
  String(n)
    .split("")
    .map((d) => ARABIC_DIGITS[Number(d)])
    .join("");

/** Ornate end-of-ayah marker (U+06DD) followed by the verse number. */
export const ayahMarker = (n: number) => `\u06DD${ayahMarkerNumber(n)}`;

/**
 * quran.com segments come as [wordIndex, wordPosition, startMs, endMs]
 * (older payloads omit the leading index).
 */
function normaliseSegments(raw: number[][] | undefined): [number, number, number][] {
  return (raw ?? [])
    .map((s) => {
      if (s.length >= 4) return [s[1], s[2], s[3]] as [number, number, number];
      if (s.length === 3) return [s[0], s[1], s[2]] as [number, number, number];
      return null;
    })
    .filter((s): s is [number, number, number] => !!s && s.every((n) => Number.isFinite(n)));
}

export async function fetchChapterData(
  chapterId: number,
  reciterId: number,
  translationId = 20,
): Promise<Verse[]> {
  const { verses } = await getJson<{ verses: RawVerse[] }>(
    `/verses/by_chapter/${chapterId}?words=true&word_fields=text_uthmani&fields=text_uthmani&translations=${translationId}&audio=${reciterId}&per_page=300&language=en`,
  );

  // Keep mirror-hosted and incomplete recitations playable when the verse
  // endpoint omits a URL or timing payload.
  const fallback = new Map(
        (
          await getJson<{
            audio_files: { verse_key: string; url: string; segments?: number[][]; duration?: number }[];
          }>(`/recitations/${reciterId}/by_chapter/${chapterId}?per_page=300&segments=true`).catch(
            () => ({ audio_files: [] }),
          )
        ).audio_files.map((a) => [a.verse_key, a]),
      );

  return verses.map((v) => {
    const fallbackAudio = fallback.get(v.verse_key);
    const audio = v.audio?.url ? { ...fallbackAudio, ...v.audio } : fallbackAudio;
    return {
      id: v.id,
      verse_key: v.verse_key,
      verse_number: v.verse_number,
      text_uthmani: v.text_uthmani,
      words: (v.words ?? [])
        .filter((w) => w.char_type_name === "word")
        .map((w) => ({
          position: w.position,
          text_uthmani: w.text_uthmani,
          char_type_name: w.char_type_name,
          translation: wordTranslationText(w.translation),
        })),
      translation: cleanTranslation(v.translations?.[0]?.text ?? ""),
      audioUrl: audio?.url ? absoluteAudio(audio.url) : null,
      segments: normaliseSegments(audio?.segments),
      durationMs: (audio?.duration ?? 0) * 1000,
    };
  });
}

type QulVerse = {
  id: number;
  verse_key: string;
  verse_number?: number;
  text_uthmani?: string | null;
  words?: { position: number; text?: string; text_uthmani?: string; char_type_name?: string; translation?: { text?: string } | string }[];
  translations?: { text: string }[];
};

type QulSegmentPayload = {
  audio_url?: string | null;
  segments?: (number[] | string[])[];
  duration?: number;
};

function isQulAyahMarker(text: string) {
  return /^[٠-٩0-9]+$/.test(text.trim());
}

function normaliseQulWords(rawWords: QulVerse["words"]): Word[] {
  return (rawWords ?? [])
    .map((word) => ({
      position: Number(word.position),
      text_uthmani: word.text_uthmani ?? word.text ?? "",
      char_type_name: word.char_type_name ?? "word",
      translation: wordTranslationText(word.translation),
    }))
    .filter(
      (word) =>
        Number.isFinite(word.position) &&
        word.text_uthmani &&
        word.char_type_name === "word" &&
        !isQulAyahMarker(word.text_uthmani),
    );
}

/**
 * QUL segments (verified against the live, undocumented endpoint
 * https://qul.tarteel.ai/api/v1/audio/surah_segments/:id?surah=N) are always
 * 3-tuples: [word_position (1-based), start_ms, end_ms]. For surah-by-surah
 * recitations the times are absolute inside the surah MP3, so callers re-base
 * them per ayah window. The >= 4 branch below is defensive only: it mirrors the
 * quran.com 4-tuple shape and has never been observed in a QUL response.
 * Note: this QUL endpoint is unofficial ("public API coming soon"), so the
 * shape can change without notice.
 */
function normaliseQulSegments(raw: QulSegmentPayload["segments"]): [number, number, number][] {
  const normalized: [number, number, number][] = [];
  for (const segment of raw ?? []) {
    const numbers = segment.map(Number);

    const candidate =
      numbers.length >= 4
        ? [numbers[1], numbers[2], numbers[3]]
        : numbers.length === 3
          ? [numbers[0], numbers[1], numbers[2]]
          : null;
    if (
      candidate &&
      candidate[0] > 0 &&
      candidate[1] >= 0 &&
      candidate[2] > candidate[1] &&
      candidate.every((number) => Number.isFinite(number))
    ) {
      normalized.push(candidate as [number, number, number]);
    }
  }
  return normalized.sort((a, b) => a[1] - b[1]);
}

function verseNumberFromKey(verseKey: string, fallback?: number) {
  const parsed = Number(verseKey.split(":")[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

type QulSurahSegments = {
  audio?: { url?: string | null; duration?: number | null };
  segments?: Record<string, { time_from?: number; time_to?: number; segments?: (number[] | string[])[] }>;
};

/** Silence kept before the first word and after the last word of the clip. */
const CLIP_LEAD_IN_MS = 300;
const CLIP_TAIL_MS = 300;

/**
 * QUL publishes one MP3 per surah together with absolute word timings. The reel
 * plays a single continuous slice of that file, so the recitation never breaks
 * between ayahs. Word timings are re-based to each ayah's display window while
 * `trackStartMs`/`trackEndMs` keep the absolute cut points of the clip.
 */
function buildQulVerses(
  chapterId: number,
  verses: QulVerse[],
  surahAudio: QulSurahSegments,
  fromAyah: number,
  toAyah: number,
): Verse[] {


  const trackUrl = surahAudio.audio?.url?.trim();
  if (!trackUrl) {
    throw new Error("لا يوجد تسجيل كامل لهذه السورة عند هذا القارئ.");
  }
  const fileDurationMs = Math.max(0, (surahAudio.audio?.duration ?? 0) * 1000);
  const timing = surahAudio.segments ?? {};

  const expectedNumbers = Array.from(
    { length: Math.max(0, toAyah - fromAyah + 1) },
    (_, index) => fromAyah + index,
  );
  const versesByNumber = new Map(
    verses
      .map((verse) => [verseNumberFromKey(verse.verse_key, verse.verse_number), verse] as const)
      .filter((entry): entry is readonly [number, QulVerse] => !!entry[0]),
  );

  type Prepared = {
    verse: QulVerse;
    number: number;
    words: Word[];
    absolute: [number, number, number][];
    startMs: number;
    endMs: number;
  };

  const prepared: Prepared[] = expectedNumbers.map((number) => {
    const verse = versesByNumber.get(number);
    const entry = timing[`${chapterId}:${number}`];
    if (!verse || !entry) {
      throw new Error(`توقيت الآية ${number} غير متاح عند هذا القارئ.`);
    }
    const words = normaliseQulWords(verse.words);
    // Some rows repeat a word position (long words split in two); merge them
    // and require a timing row for every word of the ayah.
    const merged = new Map<number, [number, number, number]>();
    for (const segment of normaliseQulSegments(entry.segments)) {
      const existing = merged.get(segment[0]);
      if (existing) {
        existing[1] = Math.min(existing[1], segment[1]);
        existing[2] = Math.max(existing[2], segment[2]);
      } else {
        merged.set(segment[0], [segment[0], segment[1], segment[2]]);
      }
    }
    const absolute = words.map((word) => {
      const segment = merged.get(word.position);
      if (!segment) {
        throw new Error(`توقيت كلمات الآية ${number} غير مكتمل عند هذا القارئ.`);
      }
      return segment;
    });
    absolute.sort((a, b) => a[1] - b[1]);
    return {
      verse,
      number,
      words,
      absolute,
      startMs: Math.min(entry.time_from ?? absolute[0]![1], absolute[0]![1]),
      endMs: Math.max(entry.time_to ?? 0, absolute[absolute.length - 1]![2]),
    };
  });

  const first = prepared[0]!;
  const last = prepared[prepared.length - 1]!;
  const clipStartMs = Math.max(0, first.startMs - CLIP_LEAD_IN_MS);
  const clipEndMs = fileDurationMs
    ? Math.min(fileDurationMs, last.endMs + CLIP_TAIL_MS)
    : last.endMs + CLIP_TAIL_MS;

  return prepared.map((item, index) => {
    // Each ayah stays on screen until the next ayah's first word begins, so the
    // clip has one uninterrupted timeline with no artificial gaps.
    const windowStart = index === 0 ? clipStartMs : item.startMs;
    const windowEnd = index === prepared.length - 1 ? clipEndMs : prepared[index + 1]!.startMs;
    const segments = item.absolute.map(
      (segment) =>
        [
          segment[0],
          Math.max(0, segment[1] - windowStart),
          Math.max(0, segment[2] - windowStart),
        ] as [number, number, number],
    );
    const text =
      item.verse.text_uthmani?.trim() || item.words.map((word) => word.text_uthmani).join(" ");
    return {
      id: item.verse.id,
      verse_key: item.verse.verse_key,
      verse_number: item.number,
      text_uthmani: text,
      words: item.words,
      translation: cleanTranslation(item.verse.translations?.[0]?.text ?? ""),
      audioUrl: trackUrl,
      segments,
      durationMs: Math.max(0, windowEnd - windowStart),
      trackUrl,
      trackStartMs: clipStartMs,
      trackEndMs: clipEndMs,
      trackDurationMs: fileDurationMs,
      offsetMs: windowStart - clipStartMs,
    };
  });
}

/**
 * Fetches the verses once, then tries every QUL copy of the reciter until one
 * provides a playable track with complete word timing for the selected range.
 */
export async function fetchQulChapterData(
  chapterId: number,
  reciter: QulReciter,
  translationId = 20,
  fromAyah = 1,
  toAyah = 286,
): Promise<Verse[]> {
  const { verses } = await getQulJson<{ verses: QulVerse[] }>(
    `/chapters/${chapterId}/verses?words=true&translations=${translationId}&from=${fromAyah}&to=${toAyah}&per_page=300`,
  );

  const candidates = [reciter.id, ...(reciter.variantIds ?? [])];
  let lastError: unknown;
  for (const recitationId of candidates) {
    try {
      const surahAudio = await getQulJson<QulSurahSegments>(
        `/audio/surah_segments/${recitationId}?surah=${chapterId}&per_page=300`,
      );
      return buildQulVerses(chapterId, verses, surahAudio, fromAyah, toAyah);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("تعذّر تحضير التوقيت لهذا القارئ.");
}




export async function fetchQulChapters(): Promise<Chapter[]> {
  const data = await getQulJson<{ chapters: Chapter[] }>("/chapters");
  return data.chapters;
}
