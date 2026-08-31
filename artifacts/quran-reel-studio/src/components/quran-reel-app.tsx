import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { TooltipProvider } from '@/components/ui/tooltip';
import { BookOpenText, Check, Database, Download, FileAudio, FileVideo, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { CanvasPreview } from '@/components/reel/CanvasPreview';
import { ControlsSidebar, PlaybackBar } from '@/components/reel/ControlsSidebar';
import {
  arabicReciterName,
  fetchChapterData,
  fetchChapters,
  fetchQulChapterData,
  fetchQulChapters,
  fetchQulReciters,
  fetchReciters,
  type Chapter,
  type QulReciter,
  type Reciter,
} from '@/lib/quran-api';
import { useReelAudio } from '@/lib/use-reel-audio';
import { downloadBlob, exportMp3, exportReelOnServer } from '@/lib/export-video';
import { uploadBackgroundToCloudinary } from '@/lib/cloudinary-upload';
import { DEFAULT_SETTINGS, type BackgroundMedia, type ReelSettings } from '@/lib/reel-types';
import { loadPersistedState, savePersistedState } from '@/lib/reel-persistence';

import { ExportScene, type ExportPayload } from '@/components/reel/ExportScene';

const queryClient = new QueryClient();
type AudioSource = "quran.com" | "qul";
type DataRequest = {
  source: AudioSource;
  chapterId: number;
  reciterId: number;
  qulReciterId: number;
  translationId: number;
  fromAyah: number;
  toAyah: number;
  nonce: number;
};
const EMPTY_CHAPTERS: Chapter[] = [];
const EMPTY_RECITERS: Reciter[] = [];
const EMPTY_QUL_RECITERS: QulReciter[] = [];
const MAX_BACKGROUND_FILE_BYTES = 700 * 1024 * 1024;
const MAX_VIDEO_DURATION_SECONDS = 10 * 60;

function Home() {
  const restored = useRef(loadPersistedState());
  const [settings, setSettingsState] = useState<ReelSettings>(restored.current.settings);
  const setSettings = useCallback(
    (patch: Partial<ReelSettings> | ((prev: ReelSettings) => Partial<ReelSettings>)) =>
      setSettingsState((current) => ({
        ...current,
        ...(typeof patch === "function" ? patch(current) : patch),
      })),
    [],
  );
  const [chapterId, setChapterId] = useState(restored.current.chapterId);
  const [reciterId, setReciterId] = useState(restored.current.reciterId);
  const [audioSource, setAudioSource] = useState<AudioSource>(restored.current.audioSource as AudioSource);
  const [qulReciterId, setQulReciterId] = useState(restored.current.qulReciterId);
  const [translationId, setTranslationId] = useState(restored.current.translationId);
  const [fromAyah, setFromAyah] = useState(restored.current.fromAyah);
  const [toAyah, setToAyah] = useState(restored.current.toAyah);

  const [background, setBackground] = useState<BackgroundMedia>(null);
  const [exporting, setExporting] = useState(false);
  const [exportingMp3, setExportingMp3] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [readyDownload, setReadyDownload] = useState<{ blob: Blob; filename: string } | null>(null);
  const [uploadingBackground, setUploadingBackground] = useState(false);
  const [requestNonce, setRequestNonce] = useState(0);
  const [dataRequest, setDataRequest] = useState<DataRequest | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const chaptersQuery = useQuery({
    queryKey: ["chapters", audioSource],
    queryFn: audioSource === "qul" ? fetchQulChapters : fetchChapters,
  });
  const recitersQuery = useQuery({ queryKey: ["reciters"], queryFn: fetchReciters });
  const qulRecitersQuery = useQuery({
    queryKey: ["qul-reciters"],
    queryFn: fetchQulReciters,
  });
  const qulReciter = qulRecitersQuery.data?.find(
    (item) => item.id === qulReciterId,
  );
  const versesQuery = useQuery({
    queryKey: [
      "verses",
      dataRequest?.source,
      dataRequest?.chapterId,
      dataRequest?.reciterId,
      dataRequest?.qulReciterId,
      dataRequest?.translationId,
      dataRequest?.fromAyah,
      dataRequest?.toAyah,
      dataRequest?.nonce,
    ],
    enabled: !!dataRequest,
    queryFn: () =>
      dataRequest?.source === "qul"
        ? fetchQulChapterData(
            dataRequest.chapterId,
            qulRecitersQuery.data?.find((item) => item.id === dataRequest.qulReciterId)!,
            dataRequest.translationId,
            dataRequest.fromAyah,
            dataRequest.toAyah,
          )
        : fetchChapterData(dataRequest!.chapterId, dataRequest!.reciterId, dataRequest!.translationId),
  });
  const chapter = chaptersQuery.data?.find((item) => item.id === chapterId);
  const reciter = recitersQuery.data?.find((item) => item.id === reciterId);
  const activeReciter = audioSource === "qul" ? qulReciter : reciter;
  const activeReciterName = activeReciter
    ? audioSource === "qul"
      ? activeReciter.reciter_name
      : arabicReciterName(activeReciter.reciter_name)
    : undefined;
  const versesCount = chapter?.verses_count ?? versesQuery.data?.length ?? 0;

  const lastChapterRef = useRef(chapterId);
  useEffect(() => {
    if (!versesCount) return;
    if (lastChapterRef.current === chapterId) {
      // first run after restoring saved state: keep the saved ayah range
      setFromAyah((prev) => Math.min(Math.max(1, prev), versesCount));
      setToAyah((prev) => Math.min(Math.max(1, prev), versesCount));
      return;
    }
    lastChapterRef.current = chapterId;
    setFromAyah(1);
    setToAyah(Math.min(versesCount, 1));
  }, [chapterId, versesCount]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      savePersistedState({
        settings,
        chapterId,
        reciterId,
        audioSource,
        qulReciterId,
        translationId,
        fromAyah,
        toAyah,
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [settings, chapterId, reciterId, audioSource, qulReciterId, translationId, fromAyah, toAyah]);


  const dataReady = !!dataRequest &&
    dataRequest.source === audioSource &&
    dataRequest.chapterId === chapterId &&
    dataRequest.reciterId === reciterId &&
    dataRequest.qulReciterId === qulReciterId &&
    dataRequest.translationId === translationId &&
    dataRequest.fromAyah === fromAyah &&
    dataRequest.toAyah === toAyah;
  const selectedVerses = useMemo(
    () =>
      (dataReady ? versesQuery.data ?? [] : []).filter(
        (verse) => verse.verse_number >= fromAyah && verse.verse_number <= toAyah,
      ),
    [dataReady, versesQuery.data, fromAyah, toAyah],
  );
  const onAudioError = useCallback((message: string) => {
    toast.error(message.includes("reciter") ? "تعذّر تشغيل التلاوة. جرّب قارئاً آخر." : "ملف الصوت لهذه الآية غير متاح.");
  }, []);
  const audio = useReelAudio({ verses: selectedVerses, onError: onAudioError });
  const requiredDuration = useMemo(
    () => selectedVerses.reduce((total, verse) => total + (verse.durationMs || 0) / 1000, 0),
    [selectedVerses],
  );
  useEffect(() => {
    if (chaptersQuery.error) toast.error("تعذّر تحميل قائمة السور.");
    if (recitersQuery.error) toast.error("تعذّر تحميل القرّاء.");
    if (qulRecitersQuery.error) toast.error("تعذّر تحميل قائمة قراء QUL.");
    if (versesQuery.error) toast.error("تعذّر تحميل الآيات أو التلاوة.");
  }, [
    chaptersQuery.error,
    recitersQuery.error,
    qulRecitersQuery.error,
    versesQuery.error,
  ]);

  const handleUpload = useCallback(async (file: File) => {
    if (uploadingBackground) {
      toast.info("انتظر حتى يكتمل رفع الخلفية الحالية.");
      return;
    }
    const isVideo =
      file.type.toLowerCase().startsWith("video/") ||
      /\.(mp4|mov|webm|m4v)$/i.test(file.name);
    const isImage =
      file.type.toLowerCase().startsWith("image/") ||
      /\.(jpg|jpeg|png|webp)$/i.test(file.name);
    if (!isVideo && !isImage) {
      toast.error("اختر صورة JPG أو PNG أو WebP، أو فيديو MP4.");
      return;
    }
    if (file.size > MAX_BACKGROUND_FILE_BYTES) {
      toast.error("حجم الملف أكبر من الحد المسموح (٧٠٠ ميغابايت).");
      return;
    }
    const previousBackground = background;
    const url = URL.createObjectURL(file);
    let detectedDuration: number | undefined;
    if (isVideo) {
      try {
        detectedDuration = await readVideoDuration(url);
      } catch (error) {
        URL.revokeObjectURL(url);
        toast.error(error instanceof Error ? error.message : "تعذّر قراءة مدة خلفية الفيديو.");
        return;
      }
      if (detectedDuration > MAX_VIDEO_DURATION_SECONDS + 0.25) {
        URL.revokeObjectURL(url);
        toast.error("مدة خلفية الفيديو يجب ألا تتجاوز ١٠ دقائق.");
        return;
      }
    }
    setBackground((previous) => {
      if (previous) URL.revokeObjectURL(previous.url);
      return {
        kind: isVideo ? "video" : "image",
        url,
        name: file.name,
        duration: detectedDuration,
      };
    });
    setUploadingBackground(true);
    try {
      const uploaded = await uploadBackgroundToCloudinary(file);
      setBackground((current) =>
        current?.url === url
          ? {
              ...current,
              url: uploaded.secureUrl,
              duration: uploaded.duration ?? current.duration,
            }
          : current,
      );
      URL.revokeObjectURL(url);
      toast.success("تم رفع خلفية المقطع وتجهيزها للتصدير.");
    } catch (error) {
      setBackground((current) => (current?.url === url ? previousBackground : current));
      URL.revokeObjectURL(url);
      toast.error(error instanceof Error ? error.message : "تعذّر رفع الخلفية.");
    } finally {
      setUploadingBackground(false);
    }
  }, [background, uploadingBackground]);

  const stageArabic = (value: string) =>
    value === "Preparing export" ? "تجهيز التصدير" :
     value === "Starting export" ? "بدء التصدير" :
    value === "Downloading recitation" ? "تحميل التلاوة" :
    value === "Loading renderer" ? "تهيئة محرّك الفيديو" :
    value === "Rendering video" ? "تركيب المقطع" :
    value === "Finalizing video" ? "اللمسات الأخيرة" :
    value === "Downloading MP4" ? "تنزيل الفيديو" :
    value === "Export failed" ? "فشل التصدير" : value;

  const handleExport = async () => {
    if (!selectedVerses.length) {
      toast.error("اختر آية واحدة على الأقل قبل التصدير.");
      return;
    }
    audio.setPlaying(false);
    setExporting(true);
    setReadyDownload(null);
    setProgress(0);
    setStage("Preparing export");
    try {
       const blob = await exportReelOnServer({
        verses: selectedVerses,
        settings,
          backgroundUrl: background?.url,
         backgroundKind: background?.kind,
          backgroundName: background?.name,
          backgroundDuration: background?.duration,
        surahName: chapter?.name_arabic,
        reciterName: activeReciterName,
         onProgress: (nextProgress, nextStage) => {
           setProgress(nextProgress);
           setStage(nextStage);
         },
      });
       setProgress(1);
       const filename = `quran-reel-${chapter?.name_simple ?? chapterId}-${fromAyah}-${toAyah}-${settings.aspect.replace(":", "x")}-${settings.quality}.${settings.videoFormat}`;
       setReadyDownload({ blob, filename });
       downloadBlob(blob, filename);
      toast.success("اكتمل التصدير، وسيبدأ التنزيل الآن.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      toast.error(
        message.includes("supported")
          ? "المتصفح لا يدعم تصدير الفيديو. استخدم أحدث إصدار من Chrome أو Edge."
          : message.includes("dimensions")
            ? "فشل التحقق من أبعاد الفيديو المصدّر. أعد المحاولة بجودة أقل، وسيظل المقاس مطابقًا للمعاينة."
            : message && message !== "Server export failed."
              ? message
              : "تعذّر تصدير المقطع. تحقّق من الاتصال وحاول مرة أخرى.",
      );
    } finally {
      setExporting(false);
      setStage("");
      audio.restart();
    }
  };

  const handleFetchData = () => {
    if (audioSource === "qul" && !qulReciter) {
      toast.error("اختر قارئًا من QUL أولًا.");
      return;
    }
    audio.setPlaying(false);
    setReadyDownload(null);
    setRequestNonce((value) => {
      const nonce = value + 1;
      setDataRequest({
        source: audioSource,
        chapterId,
        reciterId,
        qulReciterId,
        translationId,
        fromAyah,
        toAyah,
        nonce,
      });
      return nonce;
    });
  };

  const handleExportMp3 = async () => {
    if (!selectedVerses.length) {
      toast.error("اختر آية واحدة على الأقل قبل تنزيل الصوت.");
      return;
    }
    setExportingMp3(true);
    try {
      const blob = await exportMp3(selectedVerses);
      downloadBlob(blob, `quran-audio-${chapter?.name_simple ?? chapterId}-${fromAyah}-${toAyah}.mp3`);
      toast.success("تم تجهيز الصوت بجودته الأصلية العالية.");
    } catch {
      toast.error("تعذّر تجهيز ملف MP3. تحقّق من الاتصال وحاول مرة أخرى.");
    } finally {
      setExportingMp3(false);
    }
  };

  const setRange = useCallback((from: number, to: number) => {
    setFromAyah(from);
    setToAyah(to);
  }, []);
  const { ensureGraph: audioEnsureGraph, setPlaying: audioSetPlaying, playing: audioPlaying } = audio;
  const togglePlay = useCallback(() => {
    audioEnsureGraph();
    audioSetPlaying(!audioPlaying);
  }, [audioEnsureGraph, audioSetPlaying, audioPlaying]);

  const dataLoading =
    chaptersQuery.isLoading ||
    recitersQuery.isLoading ||
    qulRecitersQuery.isLoading;
  const versesLoading = !!dataRequest && (versesQuery.isLoading || versesQuery.isFetching);

  return (
    <div className="studio-grid min-h-[100dvh] bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-[68px] max-w-[1440px] flex-wrap items-center gap-3 px-3 py-2 sm:h-[76px] sm:flex-nowrap sm:gap-4 sm:px-7 sm:py-0">
          <div className="flex items-center gap-3">
            <div className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
              <BookOpenText className="size-5" strokeWidth={1.8} />
              <span className="absolute -bottom-1 -left-1 size-3 rounded-full border-2 border-background bg-accent" />
            </div>
            <div>
              <p className="font-serif text-xl font-bold leading-none tracking-tight">مِشْكاة</p>
              <p className="mt-1 text-[10px] font-semibold tracking-[0.2em] text-muted-foreground">استوديو المقاطع القرآنية</p>
            </div>
          </div>
          <div className="mr-auto hidden items-center gap-2 text-xs text-muted-foreground md:flex">
            <span className="size-2 rounded-full bg-[#668b70]" />
            <span>كل أدواتك في مكان واحد</span>
          </div>
          <div className="flex items-center gap-2">
             <div className="hidden items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-xs text-muted-foreground sm:flex">
               <Sparkles className="size-3.5 text-accent-foreground" />
               <span>تصدير ثابت على السيرفر</span>
             </div>
            <Button data-testid="button-export-mp3" variant="outline" onClick={handleExportMp3} disabled={exporting || exportingMp3 || versesLoading} className="hidden h-10 gap-2 rounded-xl px-3 sm:flex">
              {exportingMp3 ? <Loader2 className="size-4 animate-spin" /> : <FileAudio className="size-4" />}
              <span>MP3</span>
            </Button>
             <Button data-testid="button-export-video" onClick={handleExport} disabled={exporting || exportingMp3 || versesLoading || uploadingBackground} className="h-10 gap-2 rounded-xl px-4 shadow-md shadow-primary/15">
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              <span>{exporting ? `${stageArabic(stage)} ${Math.round(progress * 100)}٪` : "تصدير المقطع"}</span>
            </Button>
             {readyDownload && !exporting && (
               <Button
                 data-testid="button-download-ready"
                 variant="outline"
                 onClick={() => downloadBlob(readyDownload.blob, readyDownload.filename)}
                 className="h-10 gap-2 rounded-xl border-accent/50 px-3 text-accent-foreground"
               >
                 <Download className="size-4" />
                 <span>تنزيل MP4</span>
               </Button>
             )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pb-28 pt-6 sm:px-7 sm:pt-8">
        <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="animate-rise-in">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
              <span className="h-px w-8 bg-accent" />
              <span>بداية هادئة، أثر باقٍ</span>
            </div>
            <h1 className="safe-text font-serif text-3xl font-bold tracking-tight text-primary sm:text-4xl">اصنع مقطعاً يليق بالآية</h1>
            <p className="mt-2 max-w-xl text-sm leading-7 text-muted-foreground">اختر السورة والتلاوة والخلفية، ثم نسّق كلماتك في مساحة تحترم النص وتمنح صوت القارئ حضوره.</p>
          </div>
          <div className="hidden items-center gap-3 text-left text-xs text-muted-foreground sm:flex" dir="rtl">
            <div className="rounded-xl border border-border bg-card px-3 py-2">
              <span className="block text-[10px] font-semibold text-muted-foreground">المقاس</span>
              <span className="mt-0.5 block font-semibold text-foreground">{settings.aspect}</span>
            </div>
            <div className="rounded-xl border border-border bg-card px-3 py-2">
              <span className="block text-[10px] font-semibold text-muted-foreground">الآيات</span>
              <span className="mt-0.5 block font-semibold text-foreground">{selectedVerses.length || "—"}</span>
            </div>
          </div>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_410px] xl:gap-10">
          <section className="animate-rise-in [animation-delay:100ms]">
            <div className="relative flex min-h-[440px] flex-col items-center justify-center overflow-hidden rounded-[22px] border border-primary/15 bg-[#182a29] px-3 py-5 shadow-2xl shadow-primary/10 sm:min-h-[720px] sm:rounded-[28px] sm:px-10 sm:py-8">
              <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: "radial-gradient(circle at 50% 0%, rgba(234,195,101,.14), transparent 36%), linear-gradient(135deg, transparent 49%, rgba(255,255,255,.025) 50%, transparent 51%)", backgroundSize: "auto, 22px 22px" }} />
              <div className="relative z-10 mb-5 flex w-full max-w-[580px] items-center justify-between text-[11px] text-white/55">
                <span className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-accent" /> معاينة مباشرة</span>
                <span className="rounded-full border border-white/15 px-2.5 py-1">{settings.aspect}</span>
              </div>
              {!dataReady && !versesLoading ? (
                 <div className="relative z-10 flex w-full max-w-[360px] flex-col items-center justify-center rounded-[22px] border border-white/10 bg-white/5 px-8 text-center text-white" style={{ aspectRatio: settings.aspect.replace(":", " / ") }}>
                  <Database className="mb-4 size-8 text-accent" />
                  <p className="font-semibold">المعاينة جاهزة بعد جلب البيانات</p>
                  <p className="mt-2 text-xs leading-6 text-white/60">
                    اختر إعدادات السورة والقارئ والمدى، ثم اضغط «جلب البيانات بالكامل».
                  </p>
                </div>
              ) : versesLoading ? (
                 <div className="relative z-10 flex w-full max-w-[360px] items-center justify-center rounded-[22px] border border-white/10 bg-white/5" style={{ aspectRatio: settings.aspect.replace(":", " / ") }}>
                  <div className="w-40 space-y-3 text-center">
                    <div className="mx-auto h-10 w-10 animate-pulse rounded-full bg-accent/20" />
                    <div className="h-2 animate-pulse rounded-full bg-white/10" />
                    <div className="mx-auto h-2 w-24 animate-pulse rounded-full bg-white/10" />
                    <p className="pt-2 text-xs text-white/50">جارٍ تجهيز الآيات…</p>
                  </div>
                </div>
              ) : versesQuery.error ? (
                 <div className="relative z-10 flex w-full max-w-[360px] flex-col items-center justify-center rounded-[22px] border border-rose-200/20 bg-rose-950/20 px-8 text-center text-white" style={{ aspectRatio: settings.aspect.replace(":", " / ") }}>
                  <FileVideo className="mb-4 size-8 text-accent" />
                  <p className="font-semibold">تعذّر تحميل هذه السورة</p>
                  <p className="mt-2 text-xs leading-6 text-white/60">
                    {versesQuery.error instanceof Error
                      ? versesQuery.error.message
                      : "تحقّق من اتصالك بالإنترنت ثم أعد المحاولة."}
                  </p>
                </div>
              ) : (
                <CanvasPreview
                  verse={audio.current}
                  activeWord={audio.activeWord}
                  settings={settings}
                  setSettings={setSettings}
                  background={background}
                   playbackTime={audio.verseTime}
                  videoRef={videoRef}
                  imageRef={imageRef}
                  surahName={chapter?.name_arabic}
                   reciterName={activeReciterName}
                />
              )}
              <div className="relative z-10 mt-5 flex w-full max-w-[580px] items-center gap-3 text-[11px] text-white/50">
                 <span className="shrink-0">استخدم الأسهم الأربعة لضبط موضع النص</span>
                <span className="animate-pulse-line h-px flex-1 bg-gradient-to-l from-accent/70 to-transparent" />
                <span className="shrink-0">١</span>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card/70 px-4 py-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-2"><Check className="size-3.5 text-[#668b70]" /> النص العربي محفوظ بوضوح</span>
               <span className="hidden sm:inline">تزامن الكلمات اختياري</span>
              <span>
                {dataLoading
                  ? "جارٍ الاتصال بالمصدر…"
                  : audioSource === "qul"
                    ? "بيانات QUL"
                    : "بيانات Quran.com"}
              </span>
            </div>
          </section>

          <ControlsSidebar
            chapters={chaptersQuery.data ?? EMPTY_CHAPTERS}
            reciters={recitersQuery.data ?? EMPTY_RECITERS}
             qulReciters={qulRecitersQuery.data ?? EMPTY_QUL_RECITERS}
             audioSource={audioSource}
             setAudioSource={setAudioSource}
            loading={dataLoading || versesQuery.isFetching}
              fetchingData={versesLoading}
              dataReady={dataReady && !versesQuery.error}
              onFetchData={handleFetchData}
            chapterId={chapterId}
            setChapterId={setChapterId}
            fromAyah={fromAyah}
            toAyah={toAyah}
            setRange={setRange}
            versesCount={versesCount}
            reciterId={reciterId}
            setReciterId={setReciterId}
             qulReciterId={qulReciterId}
             setQulReciterId={setQulReciterId}
            translationId={translationId}
            setTranslationId={setTranslationId}
            settings={settings}
            setSettings={setSettings}
            onUpload={handleUpload}
             backgroundName={uploadingBackground ? "جارٍ رفع الخلفية…" : background?.name}
            playing={audio.playing}
            togglePlay={togglePlay}
            restart={audio.restart}
          />
        </div>
      </main>

      <PlaybackBar
        playing={audio.playing}
        togglePlay={togglePlay}
        restart={audio.restart}
        time={audio.time}
        duration={audio.duration}
        seek={audio.seek}
        volume={audio.volume}
        setVolume={audio.setVolume}
      />

      {exporting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/35 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-primary text-accent">
              <Loader2 className="size-6 animate-spin" />
            </div>
            <h2 className="font-serif text-2xl font-bold text-primary">نحضّر مقطعك</h2>
            <p className="mt-2 text-sm text-muted-foreground">يُرجى إبقاء هذه الصفحة مفتوحة حتى يكتمل التصدير.</p>
            <div className="mt-6 h-2 overflow-hidden rounded-full bg-secondary">
              <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(3, progress * 100)}%` }} />
            </div>
            <div className="mt-3 flex justify-between text-xs text-muted-foreground">
              <span>{stageArabic(stage) || "بدء التصدير"}</span>
              <span>{Math.round(progress * 100)}٪</span>
            </div>
          </div>
        </div>
      )}
      <audio ref={audio.audioRef} preload="auto" crossOrigin="anonymous" {...audio.handlers} />
    </div>
  );
}

function readVideoDuration(url: string) {
  return new Promise<number>((resolve, reject) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      const duration = probe.duration;
      probe.src = "";
      if (Number.isFinite(duration) && duration > 0) resolve(duration);
      else reject(new Error("تعذّر قراءة مدة خلفية الفيديو."));
    };
    probe.onerror = () => reject(new Error("تعذّر قراءة مدة خلفية الفيديو."));
    probe.src = url;
  });
}


function App() {
  const exportPayload = (window as Window & { __QURAN_EXPORT_PAYLOAD__?: ExportPayload }).__QURAN_EXPORT_PAYLOAD__;
  if (exportPayload) {
    return (
      <ExportScene
        payload={{
          ...exportPayload,
          settings: { ...DEFAULT_SETTINGS, ...exportPayload.settings },
        }}
      />
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ErrorBoundary>
          <Home />
        </ErrorBoundary>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
