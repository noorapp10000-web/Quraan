import {
  ChevronDown,
  Image as ImageIcon,
  Languages,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Type,
  Volume2,
  Database,
} from "lucide-react";
import { memo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TRANSLATIONS,
  arabicReciterName,
  type Chapter,
  type QulReciter,
  type Reciter,
} from "@/lib/quran-api";
import {
  ASPECTS,
  QUALITY,
  LATIN_FONTS,
  HAFS_FONT_FAMILY,
  latinStack,
  type AspectKey,
  type DisplayMode,
  type LatinFontKey,
  type MarkerStyle,
  type QualityKey,
  type VideoFormat,
  type ReelSettings,
  type TextAlign,
} from "@/lib/reel-types";

type Props = {
  chapters: Chapter[];
  reciters: Reciter[];
  qulReciters: QulReciter[];
  audioSource: "quran.com" | "qul";
  setAudioSource: (v: "quran.com" | "qul") => void;
  loading: boolean;
  fetchingData: boolean;
  dataReady: boolean;
  onFetchData: () => void;
  chapterId: number;
  setChapterId: (v: number) => void;
  fromAyah: number;
  toAyah: number;
  setRange: (from: number, to: number) => void;
  versesCount: number;
  reciterId: number;
  setReciterId: (v: number) => void;
  qulReciterId: number;
  setQulReciterId: (v: number) => void;
  translationId: number;
  setTranslationId: (v: number) => void;
  settings: ReelSettings;
  setSettings: (patch: Partial<ReelSettings>) => void;
  onUpload: (file: File) => void;
  backgroundName?: string | undefined;
  playing: boolean;
  togglePlay: () => void;
  restart: () => void;
};

type PlaybackProps = {
  playing: boolean;
  togglePlay: () => void;
  restart: () => void;
  time: number;
  duration: number;
  seek: (t: number) => void;
  volume: number;
  setVolume: (v: number) => void;
};

const arabicDigits = (value: string) => value.replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)] ?? digit);
const fmt = (s: number) => arabicDigits(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section-card rounded-[1.35rem] border p-4 sm:p-5">
      <h3 className="mb-4 flex items-center gap-2 text-sm font-extrabold tracking-tight text-primary">
        <span className="h-4 w-1 rounded-full bg-accent" />
        {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

type StepperProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  formatValue?: (value: number) => string;
  testId: string;
  onChange: (value: number) => void;
};

const StepperControl = memo(function StepperControl({
  label,
  value,
  min,
  max,
  step,
  suffix = "",
  formatValue,
  testId,
  onChange,
}: StepperProps) {
  const precision = Math.max(0, `${step}`.split(".")[1]?.length ?? 0);
  const displayValue = formatValue ? formatValue(value) : value.toFixed(precision);
  const update = (direction: -1 | 1) => {
    const next = Math.min(max, Math.max(min, Number((value + direction * step).toFixed(precision))));
    onChange(next);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label>{label}</Label>
          <div
            className="stepper-control flex h-10 items-center rounded-xl border border-border bg-background/70 p-0.5 shadow-sm shadow-primary/5"
          dir="ltr"
          aria-label={label}
        >
          <button
            type="button"
            data-testid={`button-decrease-${testId}`}
            aria-label={`تقليل ${label}`}
            title={`تقليل ${label}`}
            disabled={value <= min}
            onClick={() => update(-1)}
             className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent/15 hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Minus className="size-3.5" strokeWidth={2.5} />
          </button>
          <output
            data-testid={`value-${testId}`}
             className="min-w-[3.8rem] px-1 text-center font-mono text-xs font-bold tabular-nums text-foreground"
            aria-live="polite"
          >
            {displayValue}
            {suffix}
          </output>
          <button
            type="button"
            data-testid={`button-increase-${testId}`}
            aria-label={`زيادة ${label}`}
            title={`زيادة ${label}`}
            disabled={value >= max}
            onClick={() => update(1)}
             className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent/15 hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-3.5" strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </div>
  );
});

function grouped<T extends string>(defs: Record<T, { label: string; group: string }>) {
  const map = new Map<string, T[]>();
  (Object.keys(defs) as T[]).forEach((key) => {
    const g = defs[key].group;
    map.set(g, [...(map.get(g) ?? []), key]);
  });
  return [...map.entries()];
}

const LATIN_GROUPS = grouped(LATIN_FONTS);
const COLOR_PALETTE = [
  "#ffffff", "#f8f4e8", "#e8dcc5", "#d4b483", "#f5c451", "#d99b2b",
  "#b86b35", "#8b451f", "#ef4444", "#e87979", "#f97316", "#fbbf24",
  "#84cc16", "#4d9f70", "#2f6b56", "#0f4c3a", "#0b2f2a", "#164e63",
  "#2563eb", "#60a5fa", "#6366f1", "#8b5cf6", "#c084fc", "#db2777",
  "#f9a8d4", "#1f2937", "#374151", "#6b7280", "#9ca3af", "#111827",
  // ——— المزيد ———
  "#fffbeb", "#fef3c7", "#fde68a", "#facc15", "#eab308", "#ca8a04",
  "#a16207", "#713f12", "#ffedd5", "#fed7aa", "#fdba74", "#fb923c",
  "#ea580c", "#9a3412", "#7c2d12", "#fee2e2", "#fecaca", "#fca5a5",
  "#f87171", "#dc2626", "#b91c1c", "#7f1d1d", "#fce7f3", "#fbcfe8",
  "#f472b6", "#ec4899", "#be185d", "#831843", "#f3e8ff", "#e9d5ff",
  "#d8b4fe", "#a855f7", "#9333ea", "#7e22ce", "#581c87", "#ede9fe",
  "#ddd6fe", "#a78bfa", "#7c3aed", "#6d28d9", "#4c1d95", "#e0e7ff",
  "#c7d2fe", "#a5b4fc", "#818cf8", "#4f46e5", "#4338ca", "#312e81",
  "#dbeafe", "#bfdbfe", "#93c5fd", "#3b82f6", "#1d4ed8", "#1e3a8a",
  "#e0f2fe", "#bae6fd", "#7dd3fc", "#38bdf8", "#0284c7", "#075985",
  "#cffafe", "#a5f3fc", "#67e8f9", "#22d3ee", "#0891b2", "#155e75",
  "#ccfbf1", "#99f6e4", "#5eead4", "#2dd4bf", "#0d9488", "#115e59",
  "#d1fae5", "#a7f3d0", "#6ee7b7", "#34d399", "#059669", "#065f46",
  "#dcfce7", "#bbf7d0", "#86efac", "#4ade80", "#16a34a", "#166534",
  "#ecfccb", "#d9f99d", "#bef264", "#a3e635", "#65a30d", "#3f6212",
  "#fef9c3", "#fef08a", "#fde047", "#fbbf24", "#78350f", "#f5f5f4",
  "#e7e5e4", "#d6d3d1", "#a8a29e", "#78716c", "#57534e", "#292524",
  "#0c4a6e", "#0f172a", "#1e293b", "#475569", "#94a3b8", "#000000",
];

const VISIBLE_COLORS = 30;

type ColorKey = "textColor" | "highlightColor" | "translationColor";

function ColorPickerRow({
  colorKey,
  label,
  value,
  onChange,
}: {
  colorKey: ColorKey;
  label: string;
  value: string;
  onChange: (color: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const colors = expanded ? COLOR_PALETTE : COLOR_PALETTE.slice(0, VISIBLE_COLORS);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-muted-foreground">{value}</span>
          <input
            data-testid={`input-color-${colorKey}`}
            type="color"
            value={value}
            aria-label={`لون ${label}`}
            onChange={(e) => onChange(e.target.value)}
            className="size-7 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
          />
        </div>
      </div>
      <div className="rounded-lg border border-border/70 bg-background/40 p-2">
        <div className="grid grid-cols-10 gap-1.5">
          {colors.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`${label}: ${color}`}
              title={color}
              onClick={() => onChange(color)}
              className="size-5 rounded-full border border-black/10 shadow-sm transition hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          data-testid={`toggle-colors-${colorKey}`}
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-bold text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          {expanded ? "ألوان أقل" : `ألوان أكثر (+${COLOR_PALETTE.length - VISIBLE_COLORS})`}
          <ChevronDown className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      </div>
    </div>
  );
}


export { PlaybackBar };

export const ControlsSidebar = memo(function ControlsSidebar(p: Props) {
  const ayahOptions = Array.from({ length: p.versesCount || 0 }, (_, i) => i + 1);
  const displayOptions: [DisplayMode, string][] =
    p.audioSource === "qul"
      ? [
          ["full", "الآية كاملة + تظليل أثناء التلاوة"],
          ["word", "كلمة بكلمة — كلمة واحدة على الشاشة"],
          ["group", "حتى ٤ كلمات ب٤ كلمات — حسب المتبقي"],
        ]
      : [
          ["full", "الآية كاملة + تظليل أثناء التلاوة"],
          ["word", "كلمة بكلمة — كلمة واحدة على الشاشة"],
          ["group", "حتى ٤ كلمات ب٤ كلمات — حسب المتبقي"],
        ];

  return (
    <aside className="w-full space-y-4 lg:w-[380px] lg:shrink-0">
      <Section title="الآية والتلاوة">
        {p.loading && (
          <div data-testid="status-loading-data" className="flex items-center gap-2 rounded-lg bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-foreground" /> جارٍ تحديث بيانات التلاوة…
          </div>
        )}
         <div className="space-y-1.5">
          <Label>مصدر التلاوة</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant={p.audioSource === "quran.com" ? "default" : "secondary"}
              data-testid="button-source-quran"
               aria-pressed={p.audioSource === "quran.com"}
               className="choice-button"
              onClick={() => p.setAudioSource("quran.com")}
            >
              Quran.com
            </Button>
            <Button
              type="button"
              size="sm"
              variant={p.audioSource === "qul" ? "default" : "secondary"}
              data-testid="button-source-qul"
               aria-pressed={p.audioSource === "qul"}
               className="choice-button"
              onClick={() => p.setAudioSource("qul")}
            >
              QUL
            </Button>
          </div>
          {p.audioSource === "qul" && (
            <p className="rounded-lg border border-accent/25 bg-accent/10 px-3 py-2 text-[10px] leading-5 text-muted-foreground">
              كل قارئ ظاهر هنا مصدره QUL. سيتم التحقق من الصوت وتوقيت كل كلمة عند جلب المدى المختار.
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label>السورة</Label>
          <Select value={String(p.chapterId)} onValueChange={(v) => p.setChapterId(Number(v))}>
            <SelectTrigger data-testid="select-surah">
              <SelectValue placeholder="اختر السورة" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {p.chapters.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.id} · {c.name_arabic}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>من الآية</Label>
            <Select
              value={String(p.fromAyah)}
              onValueChange={(v) => p.setRange(Number(v), Math.max(p.toAyah, Number(v)))}
            >
              <SelectTrigger data-testid="select-ayah-from">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {ayahOptions.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>إلى الآية</Label>
            <Select
              value={String(p.toAyah)}
              onValueChange={(v) => p.setRange(Math.min(p.fromAyah, Number(v)), Number(v))}
            >
              <SelectTrigger data-testid="select-ayah-to">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {ayahOptions.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="flex items-center justify-between gap-3">
            <span>القارئ</span>
            {p.audioSource === "qul" && p.qulReciters.length > 0 && (
              <span className="text-[10px] font-medium text-muted-foreground">
                {arabicDigits(String(p.qulReciters.length))} قارئًا
              </span>
            )}
          </Label>
          {p.audioSource === "quran.com" ? (
            <Select value={String(p.reciterId)} onValueChange={(v) => p.setReciterId(Number(v))}>
              <SelectTrigger data-testid="select-reciter" className="font-quran-ui">
                <SelectValue placeholder="اختر القارئ" />
              </SelectTrigger>
              <SelectContent className="max-h-72 font-quran-ui">
                {p.reciters.map((r) => (
                  <SelectItem key={r.id} value={String(r.id)}>
                    {arabicReciterName(r.reciter_name)}
                    {r.style ? ` — ${r.style === "Murattal" ? "مرتل" : "مجوّد"}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Select
              value={String(p.qulReciterId)}
              onValueChange={(value) => p.setQulReciterId(Number(value))}
            >
              <SelectTrigger data-testid="select-qul-reciter" className="font-quran-ui">
                <SelectValue placeholder="اختر القارئ" />
              </SelectTrigger>
              <SelectContent className="max-h-72 font-quran-ui">
                {p.qulReciters.map((r) => (
                  <SelectItem
                    key={r.id}
                    value={String(r.id)}
                    disabled={!r.hasSegments}
                    className="py-2"
                  >
                    <span className="flex min-w-0 flex-col items-start gap-0.5 text-right">
                      <span className="font-quran-ui text-[15px] font-medium leading-[1.7] text-foreground">
                        {r.reciter_name}
                      </span>
                      <span className="font-quran-ui text-[10px] leading-[1.6] text-muted-foreground">
                        {r.hasSegments
                          ? "توقيت الكلمات متاح — يُتحقق منه عند الجلب"
                          : "التوقيت غير متاح"}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="space-y-1.5">
          <Label className="flex items-center gap-2">
            <Languages className="h-3.5 w-3.5" /> الترجمة
          </Label>
          <Select
            value={String(p.translationId)}
            onValueChange={(v) => p.setTranslationId(Number(v))}
          >
            <SelectTrigger data-testid="select-translation">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {TRANSLATIONS.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.id === 57 ? "نقل صوتي" : t.id === 20 ? "صحيح إنترناشونال" : t.id === 131 ? "د. مصطفى خطاب — القرآن الواضح" : t.id === 85 ? "م. أ. عبد الحليم" : t.id === 84 ? "مفتي تقي عثماني" : t.id === 203 ? "الهلالي وخان" : t.id === 19 ? "م. بيكثول" : "أ. يوسف علي"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="rounded-xl border border-accent/25 bg-accent/10 p-3">
          <Button
            type="button"
            data-testid="button-fetch-data"
            onClick={p.onFetchData}
            disabled={p.loading || p.fetchingData}
            className="h-11 w-full gap-2 rounded-xl shadow-sm shadow-primary/10"
          >
            {p.fetchingData ? <Loader2 className="size-4 animate-spin" /> : <Database className="size-4" />}
            <span>{p.fetchingData ? "جارٍ جلب الآيات والتوقيت…" : "جلب البيانات بالكامل"}</span>
          </Button>
          <p className="mt-2 text-[10px] leading-5 text-muted-foreground">
            اختر السورة والقارئ والمدى أولاً، ثم اجلب البيانات مرة واحدة لتجهيز المعاينة والصوت والتوقيت.
          </p>
          {p.dataReady && !p.fetchingData && (
            <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-primary">
              <span className="size-1.5 rounded-full bg-[#668b70]" />
              البيانات الحالية مطابقة لاختياراتك
            </p>
          )}
        </div>
      </Section>

      <Section title="الخلفية">
           <label data-testid="input-background-media" className="upload-zone group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-secondary/35 px-4 py-7 text-center text-sm text-muted-foreground transition hover:border-accent hover:bg-accent/10 hover:text-foreground">
           <span className="flex size-11 items-center justify-center rounded-xl bg-accent/15 text-accent-foreground transition group-hover:scale-105 group-hover:bg-accent/25">
             <ImageIcon className="h-5 w-5" />
           </span>
          <span>{p.backgroundName ?? "أضف صورة أو فيديو للخلفية"}</span>
           <span className="text-[10px] text-muted-foreground/80">JPG · PNG · MP4، حتى ٧٠٠ ميغابايت · فيديو حتى ١٠ دقائق</span>
          <input
            type="file"
             accept="image/jpeg,image/png,image/webp,video/mp4"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) p.onUpload(file);
              e.target.value = "";
            }}
          />
        </label>
        <div className="space-y-1.5">
          <Label>نسبة العرض</Label>
          <div className="grid grid-cols-4 gap-2">
            {(Object.keys(ASPECTS) as AspectKey[]).map((key) => (
              <Button
                key={key}
                type="button"
                 variant={p.settings.aspect === key ? "default" : "secondary"}
                size="sm"
                data-testid={`button-aspect-${key.replace(":", "-")}`}
                 aria-pressed={p.settings.aspect === key}
                 className="choice-button"
                onClick={() => p.setSettings({ aspect: key })}
              >
                {key}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>جودة التصدير</Label>
           <div className="grid grid-cols-2 gap-2">
            {(Object.keys(QUALITY) as QualityKey[]).map((key) => (
              <Button
                key={key}
                type="button"
                variant={p.settings.quality === key ? "default" : "secondary"}
                size="sm"
                data-testid={`button-quality-${key}`}
                 aria-pressed={p.settings.quality === key}
                 className="choice-button"
                onClick={() => p.setSettings({ quality: key })}
              >
                 {key === "1440p" ? "2K" : "Full HD"}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>صيغة الفيديو</Label>
           <div className="grid grid-cols-1 gap-2">
             {(["mp4"] as VideoFormat[]).map((format) => (
              <Button
                key={format}
                type="button"
                variant={p.settings.videoFormat === format ? "default" : "secondary"}
                size="sm"
                data-testid={`button-format-${format}`}
                 aria-pressed={p.settings.videoFormat === format}
                 className="choice-button"
                onClick={() => p.setSettings({ videoFormat: format })}
              >
                {format.toUpperCase()}
              </Button>
            ))}
          </div>
          <p className="text-[10px] leading-5 text-muted-foreground">
            الصيغة المختارة تستخدم نفس مستوى الجودة أعلاه.
          </p>
        </div>
         <StepperControl
           label="تعتيم الخلفية"
           value={p.settings.scrim}
           min={0}
           max={0.85}
           step={0.05}
           suffix="٪"
           formatValue={(v) => String(Math.round(v * 100))}
           testId="scrim"
           onChange={(v) => p.setSettings({ scrim: v })}
         />
      </Section>

      <Section title="الخط والتنسيق">
        <div className="space-y-1.5">
          <Label className="flex items-center gap-2">
            <Type className="h-3.5 w-3.5" /> خط القرآن الكريم
          </Label>
          <div
            data-testid="select-arabic-font"
            className="flex items-center justify-between gap-3 rounded-xl border border-accent/50 bg-accent/10 px-3 py-2.5"
          >
            <span className="text-sm font-semibold text-foreground">مصحف حفص — مجمع الملك فهد</span>
            <span dir="rtl" className="text-lg text-accent-foreground" style={{ fontFamily: HAFS_FONT_FAMILY }}>
              قُلْ هُوَ ٱللَّهُ
            </span>
          </div>
          <p className="text-[10px] leading-5 text-muted-foreground">
            خط ثابت مطابق لنمط المصحف، ويُستخدم في المعاينة والتصدير.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="flex items-center gap-2">
            <Type className="h-3.5 w-3.5" /> خط الترجمة · {Object.keys(LATIN_FONTS).length} خياراً
          </Label>
          <Select
            value={p.settings.latinFont}
            onValueChange={(v) => p.setSettings({ latinFont: v as LatinFontKey })}
          >
            <SelectTrigger data-testid="select-translation-font" style={{ fontFamily: latinStack(p.settings.latinFont) }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              {LATIN_GROUPS.map(([group, keys]) => (
                <SelectGroup key={group}>
                  <SelectLabel>{group === "Clean Sans" ? "بسيط وواضح" : group === "Elegant Serif" ? "سيريف أنيق" : group === "Display" ? "عرض" : "يدوي"}</SelectLabel>
                  {keys.map((f) => (
                    <SelectItem key={f} value={f}>
                      <span style={{ fontFamily: latinStack(f) }}>{LATIN_FONTS[f].label}</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>

        <StepperControl
          label="حجم النص العربي"
          value={p.settings.arabicSize}
          min={18}
          max={90}
          step={1}
          suffix="px"
          testId="arabic-size"
          onChange={(v) => p.setSettings({ arabicSize: v })}
        />
        <StepperControl
          label="تباعد السطور"
          value={p.settings.lineHeight}
          min={1.2}
          max={3}
          step={0.05}
          testId="line-height"
          onChange={(v) => p.setSettings({ lineHeight: v })}
        />
        <StepperControl
          label="حجم الترجمة"
          value={p.settings.translationSize}
          min={10}
          max={40}
          step={1}
          suffix="px"
          testId="translation-size"
          onChange={(v) => p.setSettings({ translationSize: v })}
        />
        <StepperControl
          label="عرض النص"
          value={p.settings.width}
          min={40}
          max={100}
          step={5}
          suffix="٪"
          testId="text-width"
          onChange={(v) => p.setSettings({ width: v })}
        />
        <StepperControl
          label="شفافية النص"
          value={p.settings.textOpacity}
          min={0.2}
          max={1}
          step={0.05}
          suffix="٪"
          formatValue={(v) => String(Math.round(v * 100))}
          testId="text-opacity"
          onChange={(v) => p.setSettings({ textOpacity: v })}
        />
        <StepperControl
          label="شفافية الترجمة"
          value={p.settings.translationOpacity}
          min={0.2}
          max={1}
          step={0.05}
          suffix="٪"
          formatValue={(v) => String(Math.round(v * 100))}
          testId="translation-opacity"
          onChange={(v) => p.setSettings({ translationOpacity: v })}
        />
        <StepperControl
          label="شفافية اسم السورة والقارئ"
          value={p.settings.labelOpacity}
          min={0.2}
          max={1}
          step={0.05}
          suffix="٪"
          formatValue={(v) => String(Math.round(v * 100))}
          testId="label-opacity"
          onChange={(v) => p.setSettings({ labelOpacity: v })}
        />
        <div className="space-y-1.5">
          <Label>محاذاة النص</Label>
          <div className="grid grid-cols-3 gap-2">
            {(["right", "center", "left"] as TextAlign[]).map((a) => (
              <Button
                key={a}
                type="button"
                size="sm"
                variant={p.settings.align === a ? "default" : "secondary"}
                aria-pressed={p.settings.align === a}
                className="choice-button"
                onClick={() => p.setSettings({ align: a })}
              >
                {a === "right" ? "يمين" : a === "left" ? "يسار" : "وسط"}
              </Button>
            ))}
          </div>
        </div>
      </Section>

      <Section title="علامة نهاية الآية">
        <div className="space-y-1.5">
          <Label>النمط</Label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["ornate", "۝ مزخرفة"],
                ["brackets", "﮲ أقواس"],
                ["none", "إخفاء"],
              ] as [MarkerStyle, string][]
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={p.settings.markerStyle === key ? "default" : "secondary"}
                 aria-pressed={p.settings.markerStyle === key}
                 className="choice-button"
                onClick={() => p.setSettings({ markerStyle: key })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <StepperControl
          label="حجم العلامة"
          value={p.settings.markerScale}
          min={0.5}
          max={1.6}
          step={0.05}
          suffix="×"
          testId="marker-scale"
          onChange={(v) => p.setSettings({ markerScale: v })}
        />
         <p className="text-[10px] leading-5 text-muted-foreground">
           العلامة تتبع لون النص تلقائياً حتى تظل مطابقة للمعاينة والتصدير.
         </p>
      </Section>

      <Section title="طريقة عرض الآية">
        <div className="space-y-1.5">
          <Label>اختر أسلوب ظهور الكلمات</Label>
          <div className="grid grid-cols-1 gap-2">
            {displayOptions.map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={p.settings.displayMode === key ? "default" : "secondary"}
                data-testid={`button-display-mode-${key}`}
                aria-pressed={p.settings.displayMode === key}
                onClick={() => p.setSettings({ displayMode: key })}
                className="choice-button min-h-[3.25rem] justify-start px-3 text-right leading-5"
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="text-[10px] leading-5 text-muted-foreground">
             كلمة بكلمة تعرض كلمة واحدة، و٤ كلمات ب٤ كلمات تعرض مجموعات ثابتة متزامنة مع التلاوة والتصدير.
          </p>
        </div>
      </Section>

      <Section title="الألوان والتأثيرات">
        <div className="grid grid-cols-1 gap-3">
          {(
            [
              ["textColor", "النص"],
              ["highlightColor", "التظليل"],
              ["translationColor", "الترجمة"],
            ] as const
          ).map(([key, label]) => (
            <ColorPickerRow
              key={key}
              colorKey={key}
              label={label}
              value={p.settings[key]}
              onChange={(color) => p.setSettings({ [key]: color })}
            />
          ))}
        </div>
         {(p.audioSource === "quran.com" || p.audioSource === "qul") && (
          <div className="toggle-row flex items-center justify-between rounded-xl border border-border/70 bg-background/45 px-3 py-3 pt-3">
             <Label htmlFor="highlight-toggle">تظليل الكلمات أثناء التلاوة</Label>
             <Switch
               id="highlight-toggle"
               data-testid="switch-highlight-words"
               checked={p.settings.highlightWords}
               onCheckedChange={(v) => p.setSettings({ highlightWords: v })}
             />
           </div>
         )}
         <div className="toggle-row flex items-center justify-between rounded-xl border border-border/70 bg-background/45 px-3 py-3">
          <Label htmlFor="translation-toggle">إظهار الترجمة</Label>
          <Switch
            id="translation-toggle"
            data-testid="switch-show-translation"
            checked={p.settings.showTranslation}
            onCheckedChange={(v) => p.setSettings({ showTranslation: v })}
          />
        </div>
         <div className="toggle-row flex items-center justify-between rounded-xl border border-border/70 bg-background/45 px-3 py-3">
          <Label htmlFor="labels-toggle">اسم السورة والقارئ</Label>
          <Switch
            id="labels-toggle"
            data-testid="switch-show-labels"
            checked={p.settings.showLabels}
            onCheckedChange={(v) => p.setSettings({ showLabels: v })}
          />
        </div>
         <div className="toggle-row flex items-center justify-between rounded-xl border border-border/70 bg-background/45 px-3 py-3">
          <Label htmlFor="glow-toggle" className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5" /> ظلّ ناعم
          </Label>
          <Switch
            id="glow-toggle"
            data-testid="switch-soft-shadow"
            checked={p.settings.glow}
            onCheckedChange={(v) => p.setSettings({ glow: v })}
          />
        </div>
      </Section>

    </aside>
  );
});

const PlaybackBar = memo(function PlaybackBar(p: PlaybackProps) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] items-center gap-2 px-3 py-2 sm:gap-3 sm:px-7 sm:py-2.5">
        <Button
          data-testid="button-play-audio"
          size="icon"
          onClick={p.togglePlay}
          aria-label={p.playing ? "إيقاف مؤقت" : "تشغيل"}
          className="size-9 shrink-0 rounded-full"
        >
          {p.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
        <Button
          data-testid="button-restart-audio"
          size="icon"
          variant="secondary"
          onClick={p.restart}
          aria-label="إعادة التشغيل"
          className="size-9 shrink-0 rounded-full"
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
          {fmt(p.time)}
        </span>
        <Slider
          value={[p.time]}
          min={0}
          max={Math.max(p.duration, 0.1)}
          step={0.05}
          onValueChange={([v = 0]) => p.seek(v)}
          className="min-w-0 flex-1"
        />
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
          {fmt(p.duration || 0)}
        </span>
        <div className="hidden items-center gap-1.5 sm:flex">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <Slider
            value={[p.volume]}
            min={0}
            max={1}
            step={0.01}
            onValueChange={([v = 0]) => p.setVolume(v)}
            className="w-20"
          />
        </div>
      </div>
    </div>
  );
});
