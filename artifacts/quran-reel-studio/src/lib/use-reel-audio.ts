import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Verse } from "./quran-api";
import { wordPositionForTime } from "./reel-render";

type Options = {
  verses: Verse[];
  onError?: (message: string) => void;
};

export function useReelAudio({ verses, onError }: Options) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const destRef = useRef<MediaStreamAudioDestinationNode | null>(null);

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [verseTime, setVerseTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [activeWord, setActiveWord] = useState(0);
  const advancingRef = useRef(false);

  /**
   * QUL selections play a single continuous slice of the full surah recording,
   * so there is no per-ayah source switching and no silent seams.
   */
  const track = useMemo(() => {
    const first = verses[0];
    if (!first?.trackUrl || first.trackStartMs === undefined || first.trackEndMs === undefined) {
      return null;
    }
    return {
      url: first.trackUrl,
      startSec: first.trackStartMs / 1000,
      endSec: first.trackEndMs / 1000,
      offsets: verses.map((verse) => (verse.offsetMs ?? 0) / 1000),
    };
  }, [verses]);

  // reset when the verse selection changes
  useEffect(() => {
    setIndex(0);
    setTime(0);
    setVerseTime(0);
    setActiveWord(0);
    setPlaying(false);
    advancingRef.current = false;
    const el = audioRef.current;
    if (el) el.pause();
  }, [verses]);

  const current = verses[Math.min(index, Math.max(verses.length - 1, 0))];
  const sourceUrl = track ? track.url : current?.audioUrl;

  // load the source (once per clip in continuous mode)
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !sourceUrl) return;
    if (el.src !== sourceUrl) {
      el.src = sourceUrl;
      el.load();
    }
    if (track) {
      const seekToStart = () => {
        if (Math.abs(el.currentTime - track.startSec) > 0.05) el.currentTime = track.startSec;
      };
      if (el.readyState >= 1) seekToStart();
      else el.addEventListener("loadedmetadata", seekToStart, { once: true });
      setDuration(Math.max(0, track.endSec - track.startSec));
    } else {
      setDuration(0);
    }
    advancingRef.current = false;
  }, [sourceUrl, track]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.volume = volume;
  }, [volume]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      void el.play().catch(() => {
        setPlaying(false);
        onError?.("Audio could not be played. Try another reciter.");
      });
    } else {
      el.pause();
    }
  }, [playing, index, onError]);

  const onTimeUpdate = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    if (track) {
      const total = Math.max(0, track.endSec - track.startSec);
      setDuration(total);
      if (el.currentTime < track.startSec - 0.5) {
        el.currentTime = track.startSec;
        return;
      }
      if (el.currentTime >= track.endSec) {
        el.pause();
        setPlaying(false);
        setTime(total);
        el.currentTime = track.startSec;
        return;
      }
      const elapsed = Math.min(total, Math.max(0, el.currentTime - track.startSec));
      setTime(elapsed);
      let nextIndex = 0;
      for (let i = 0; i < track.offsets.length; i++) {
        if (elapsed + 0.001 >= track.offsets[i]!) nextIndex = i;
      }
      setIndex(nextIndex);
      const local = elapsed - (track.offsets[nextIndex] ?? 0);
      setVerseTime(local);
      const verse = verses[nextIndex];
      if (verse) setActiveWord(wordPositionForTime(verse, local));
      return;
    }
    if (!current) return;
    const sourceDuration = Number.isFinite(el.duration)
      ? Math.max(0, el.duration)
      : Math.max(0, (current.durationMs || 0) / 1000);
    setDuration(sourceDuration);
    setTime(Math.min(el.currentTime, sourceDuration || el.currentTime));
    setVerseTime(el.currentTime);
    setActiveWord(wordPositionForTime(current, el.currentTime));
  }, [current, track, verses]);

  const onEnded = useCallback(() => {
    if (track) {
      setPlaying(false);
      return;
    }
    if (advancingRef.current) return;
    advancingRef.current = true;
    setActiveWord(0);
    setTime((current?.durationMs || 0) / 1000);
    if (index < verses.length - 1) {
      setTime(0);
      setVerseTime(0);
      setIndex((i) => i + 1);
    } else {
      setPlaying(false);
    }
  }, [current?.durationMs, index, verses.length, track]);

  const ensureGraph = useCallback(() => {
    const el = audioRef.current;
    if (!el) return null;
    if (!ctxRef.current) {
      const AudioCtx = window.AudioContext ?? (window as any).webkitAudioContext;
      const ctx: AudioContext = new AudioCtx();
      const src = ctx.createMediaElementSource(el);
      const dest = ctx.createMediaStreamDestination();
      src.connect(ctx.destination);
      src.connect(dest);
      ctxRef.current = ctx;
      destRef.current = dest;
    }
    void ctxRef.current.resume();
    return destRef.current;
  }, []);

  const seek = useCallback(
    (t: number) => {
      const el = audioRef.current;
      if (!el) return;
      if (track) {
        const total = Math.max(0, track.endSec - track.startSec);
        const clamped = Math.min(total, Math.max(0, t));
        el.currentTime = track.startSec + clamped;
        setTime(clamped);
        return;
      }
      el.currentTime = t;
      setTime(t);
    },
    [track],
  );

  const restart = useCallback(() => {
    const el = audioRef.current;
    setIndex(0);
    setTime(0);
    setVerseTime(0);
    setActiveWord(0);
    if (el) el.currentTime = track ? track.startSec : 0;
  }, [track]);

  return {
    audioRef,
    index,
    setIndex,
    current,
    playing,
    setPlaying,
    time,
    verseTime,
    duration,
    volume,
    setVolume,
    activeWord,
    continuous: !!track,
    restart,
    ensureGraph,
    handlers: {
      onTimeUpdate,
      onEnded,
      onLoadedMetadata: () => {
        if (track) {
          setDuration(Math.max(0, track.endSec - track.startSec));
          return;
        }
        const sourceDuration = audioRef.current?.duration ?? 0;
        setDuration(Math.max(0, sourceDuration));
      },
      onError: () => onError?.("Audio file unreachable for this ayah."),
    },
    seek,
  };
}
