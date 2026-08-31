import { Suspense } from "react";
import QuranReelApp from "@/components/quran-reel-app";

function StudioLoading() {
  return (
    <div
      dir="rtl"
      lang="ar"
      className="flex min-h-[100dvh] items-center justify-center bg-background px-6 text-center"
    >
      <div className="w-full max-w-xs space-y-4">
        <div className="mx-auto h-12 w-12 animate-pulse rounded-2xl bg-primary/15" />
        <div className="h-3 animate-pulse rounded-full bg-secondary" />
        <div className="mx-auto h-2 w-32 animate-pulse rounded-full bg-secondary" />
        <p className="text-xs text-muted-foreground">جارٍ فتح الاستوديو…</p>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<StudioLoading />}>
      <div dir="rtl" lang="ar">
        <QuranReelApp />
      </div>
    </Suspense>
  );
}