"use client";

import { Play, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const VIDEO_ID = "sRLl9H6pox0";
const VIDEO_TITLE = "ANNO LUCE stima quanto pagherai la corrente";
const PREVIEW_SRC = "/anno-luce/landing-video-preview.jpg";
const YOUTUBE_HOST = "https://www.youtube-nocookie.com";
const YOUTUBE_API_SRC = "https://www.youtube.com/iframe_api";
const AUTOPLAY_TIMEOUT_MS = 4500;
const PLAYING_STATE = 1;

type YouTubePlayer = {
  playVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getPlayerState: () => number;
  destroy: () => void;
};

type YouTubeNamespace = {
  Player: new (
    element: HTMLElement,
    options: {
      host?: string;
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YouTubePlayer }) => void;
        onStateChange?: (event: { data: number; target: YouTubePlayer }) => void;
        onAutoplayBlocked?: (event: { target: YouTubePlayer }) => void;
        onError?: () => void;
      };
    },
  ) => YouTubePlayer;
};

declare global {
  interface Window {
    YT?: YouTubeNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApiPromise: Promise<YouTubeNamespace> | null = null;

function loadYouTubeApi(): Promise<YouTubeNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error("YouTube API unavailable"));
    };

    if (!document.querySelector(`script[src="${YOUTUBE_API_SRC}"]`)) {
      const script = document.createElement("script");
      script.src = YOUTUBE_API_SRC;
      script.async = true;
      script.onerror = () => {
        youtubeApiPromise = null;
        reject(new Error("YouTube API failed to load"));
      };
      document.head.appendChild(script);
    }
  });

  return youtubeApiPromise;
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function decoratePlayerFrame(mount: HTMLElement) {
  const iframe = mount.querySelector("iframe");
  if (!iframe) return;
  iframe.title = VIDEO_TITLE;
  iframe.className = "absolute inset-0 h-full w-full border-0";
  iframe.setAttribute("allowfullscreen", "");
  iframe.setAttribute(
    "allow",
    "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen",
  );
  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
}

export function AnnoLuceLandingVideo() {
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const autoplayTimerRef = useRef<number | null>(null);
  const startWithSoundRef = useRef(false);
  const loadingRef = useRef(false);
  const cancelledRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  const clearAutoplayTimer = useCallback(() => {
    if (autoplayTimerRef.current == null) return;
    window.clearTimeout(autoplayTimerRef.current);
    autoplayTimerRef.current = null;
  }, []);

  const destroyPlayer = useCallback(() => {
    cancelledRef.current = true;
    loadingRef.current = false;
    clearAutoplayTimer();
    playerRef.current?.destroy();
    playerRef.current = null;
    mountRef.current?.replaceChildren();
  }, [clearAutoplayTimer]);

  const startPlayer = useCallback(
    (withSound: boolean) => {
      const mount = mountRef.current;
      if (!mount || loadingRef.current || playerRef.current) return;

      cancelledRef.current = false;
      loadingRef.current = true;
      startWithSoundRef.current = withSound;
      mount.replaceChildren();
      const host = document.createElement("div");
      host.className = "h-full w-full";
      mount.appendChild(host);

      void loadYouTubeApi()
        .then((YT) => {
          if (cancelledRef.current) return;

          const startMuted = !startWithSoundRef.current;
          playerRef.current = new YT.Player(host, {
            host: YOUTUBE_HOST,
            videoId: VIDEO_ID,
            width: "100%",
            height: "100%",
            playerVars: {
              autoplay: 1,
              mute: startMuted ? 1 : 0,
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
              controls: 1,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (event) => {
                if (cancelledRef.current) return;
                decoratePlayerFrame(mount);
                if (startMuted) event.target.mute();
                else event.target.unMute();
                event.target.playVideo();
              },
              onStateChange: (event) => {
                if (cancelledRef.current) return;
                if (event.data === PLAYING_STATE) {
                  clearAutoplayTimer();
                  setPlaying(true);
                  setMuted(event.target.isMuted());
                }
              },
              onAutoplayBlocked: () => {
                if (cancelledRef.current) return;
                clearAutoplayTimer();
                setPlaying(false);
              },
              onError: () => {
                if (cancelledRef.current) return;
                clearAutoplayTimer();
                setPlaying(false);
              },
            },
          });

          if (startMuted) {
            autoplayTimerRef.current = window.setTimeout(() => {
              const player = playerRef.current;
              if (cancelledRef.current || player?.getPlayerState() === PLAYING_STATE) {
                return;
              }
              setPlaying(false);
            }, AUTOPLAY_TIMEOUT_MS);
          }
        })
        .catch(() => {
          if (!cancelledRef.current) {
            loadingRef.current = false;
            setPlaying(false);
          }
        });
    },
    [clearAutoplayTimer],
  );

  useEffect(() => {
    cancelledRef.current = false;
    if (!prefersReducedMotion()) startPlayer(false);
    return () => destroyPlayer();
  }, [startPlayer, destroyPlayer]);

  function handlePlay() {
    startWithSoundRef.current = true;
    setMuted(false);
    const player = playerRef.current;
    if (player) {
      player.unMute();
      player.playVideo();
      return;
    }
    startPlayer(true);
  }

  function handleUnmute() {
    playerRef.current?.unMute();
    setMuted(false);
  }

  return (
    <div className="w-full sm:mx-auto sm:mt-6 sm:max-w-5xl sm:px-6">
      <div className="relative aspect-video overflow-hidden bg-neutral-100 sm:rounded-2xl dark:bg-neutral-900">
        <div
          ref={mountRef}
          className={`absolute inset-0 h-full w-full ${playing ? "" : "pointer-events-none"}`}
          aria-hidden={!playing}
        />
        {playing ? null : (
          <button
            type="button"
            onClick={handlePlay}
            aria-label={`Riproduci il video: ${VIDEO_TITLE}`}
            className="absolute inset-0 z-10 flex items-center justify-center"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={PREVIEW_SRC}
              alt=""
              width={1280}
              height={720}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-neutral-900/90 text-yellow-50 shadow-lg sm:h-20 sm:w-20 dark:bg-neutral-100/90 dark:text-neutral-900">
              <Play className="ml-0.5 h-7 w-7 fill-current sm:h-8 sm:w-8" aria-hidden />
            </span>
          </button>
        )}
        {playing && muted ? (
          <button
            type="button"
            onClick={handleUnmute}
            className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-neutral-900/90 px-3 py-2 text-sm font-medium text-yellow-50 shadow-lg transition-opacity hover:opacity-90 dark:bg-neutral-100/90 dark:text-neutral-900"
          >
            <Volume2 className="h-4 w-4" aria-hidden />
            Attiva audio
          </button>
        ) : null}
        <span className="sr-only">{VIDEO_TITLE}</span>
      </div>
    </div>
  );
}
