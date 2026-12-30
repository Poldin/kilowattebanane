"use client";

import { Play, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const VIDEO_ID = "sRLl9H6pox0";
const VIDEO_TITLE = "STIMA LUCE stima quanto pagherai la corrente";
const PREVIEW_SRC = "/stima-luce/landing-video-preview.jpg";
const YOUTUBE_HOST = "https://www.youtube-nocookie.com";
const YOUTUBE_API_SRC = "https://www.youtube.com/iframe_api";
const AUTOPLAY_TIMEOUT_MS = 4500;
const USER_REVEAL_TIMEOUT_MS = 900;
const PLAYING_STATE = 1;
const IFRAME_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";

type YouTubePlayer = {
  playVideo?: () => void;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  getPlayerState?: () => number;
  destroy?: () => void;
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
  iframe.setAttribute("allow", IFRAME_ALLOW);
  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
}

function callPlayer(player: YouTubePlayer | null, method: "playVideo" | "mute" | "unMute") {
  const fn = player?.[method];
  if (typeof fn === "function") fn.call(player);
}

function fallbackEmbedSrc(withSound: boolean) {
  const params = new URLSearchParams({
    autoplay: "1",
    playsinline: "1",
    rel: "0",
    modestbranding: "1",
  });
  if (!withSound) params.set("mute", "1");
  return `${YOUTUBE_HOST}/embed/${VIDEO_ID}?${params.toString()}`;
}

export function AnnoLuceLandingVideo() {
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const autoplayTimerRef = useRef<number | null>(null);
  const revealTimerRef = useRef<number | null>(null);
  const generationRef = useRef(0);
  const readyRef = useRef(false);
  const loadingRef = useRef(false);
  const startWithSoundRef = useRef(false);
  const userActivatedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [fallbackEmbed, setFallbackEmbed] = useState(false);

  const clearAutoplayTimer = useCallback(() => {
    if (autoplayTimerRef.current == null) return;
    window.clearTimeout(autoplayTimerRef.current);
    autoplayTimerRef.current = null;
  }, []);

  const clearRevealTimer = useCallback(() => {
    if (revealTimerRef.current == null) return;
    window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = null;
  }, []);

  const revealPlayer = useCallback(() => {
    clearRevealTimer();
    setRevealed(true);
  }, [clearRevealTimer]);

  const destroyPlayer = useCallback(() => {
    generationRef.current += 1;
    readyRef.current = false;
    loadingRef.current = false;
    clearAutoplayTimer();
    clearRevealTimer();
    playerRef.current?.destroy?.();
    playerRef.current = null;
    mountRef.current?.replaceChildren();
  }, [clearAutoplayTimer, clearRevealTimer]);

  const startPlayer = useCallback(
    (withSound: boolean) => {
      const mount = mountRef.current;
      if (!mount || loadingRef.current || playerRef.current) return;

      const generation = generationRef.current + 1;
      generationRef.current = generation;
      readyRef.current = false;
      loadingRef.current = true;
      startWithSoundRef.current = withSound;
      mount.replaceChildren();
      const host = document.createElement("div");
      host.className = "h-full w-full";
      mount.appendChild(host);

      const isCurrent = () => generationRef.current === generation;

      void loadYouTubeApi()
        .then((YT) => {
          if (!isCurrent()) return;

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
                if (!isCurrent()) return;
                readyRef.current = true;
                decoratePlayerFrame(mount);
                if (startWithSoundRef.current) callPlayer(event.target, "unMute");
                else callPlayer(event.target, "mute");
                callPlayer(event.target, "playVideo");
                if (userActivatedRef.current) revealPlayer();
              },
              onStateChange: (event) => {
                if (!isCurrent()) return;
                if (event.data === PLAYING_STATE) {
                  clearAutoplayTimer();
                  setPlaying(true);
                  setMuted(event.target.isMuted?.() ?? !startWithSoundRef.current);
                  if (userActivatedRef.current) revealPlayer();
                }
              },
              onAutoplayBlocked: () => {
                if (!isCurrent()) return;
                clearAutoplayTimer();
                setPlaying(false);
                if (userActivatedRef.current) revealPlayer();
              },
              onError: () => {
                if (!isCurrent()) return;
                clearAutoplayTimer();
                setPlaying(false);
                if (userActivatedRef.current) revealPlayer();
              },
            },
          });

          if (startMuted) {
            autoplayTimerRef.current = window.setTimeout(() => {
              if (!isCurrent()) return;
              const player = playerRef.current;
              if (player?.getPlayerState?.() === PLAYING_STATE) return;
              setPlaying(false);
            }, AUTOPLAY_TIMEOUT_MS);
          }
        })
        .catch(() => {
          if (!isCurrent()) return;
          loadingRef.current = false;
          setPlaying(false);
          if (userActivatedRef.current) {
            setFallbackEmbed(true);
            revealPlayer();
          }
        });
    },
    [clearAutoplayTimer, revealPlayer],
  );

  useEffect(() => {
    if (!prefersReducedMotion()) startPlayer(false);
    return () => destroyPlayer();
  }, [startPlayer, destroyPlayer]);

  function handlePlay() {
    userActivatedRef.current = true;
    startWithSoundRef.current = true;
    setMuted(false);

    if (fallbackEmbed) {
      revealPlayer();
      return;
    }

    if (readyRef.current) {
      callPlayer(playerRef.current, "unMute");
      callPlayer(playerRef.current, "playVideo");
      revealPlayer();
      return;
    }

    if (!loadingRef.current && !playerRef.current) startPlayer(true);

    if (mountRef.current?.querySelector("iframe")) {
      revealPlayer();
      return;
    }

    clearRevealTimer();
    revealTimerRef.current = window.setTimeout(() => {
      revealPlayer();
    }, USER_REVEAL_TIMEOUT_MS);
  }

  function handleUnmute() {
    if (!readyRef.current) return;
    callPlayer(playerRef.current, "unMute");
    setMuted(false);
  }

  const showPreview = !revealed && !playing;

  return (
    <div className="w-full sm:mx-auto sm:mt-6 sm:max-w-5xl sm:px-6">
      <div className="relative aspect-video overflow-hidden bg-neutral-100 sm:rounded-2xl dark:bg-neutral-900">
        {fallbackEmbed ? (
          <iframe
            src={fallbackEmbedSrc(true)}
            title={VIDEO_TITLE}
            allow={IFRAME_ALLOW}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : (
          <div
            ref={mountRef}
            className={`absolute inset-0 h-full w-full ${showPreview ? "pointer-events-none" : ""}`}
            aria-hidden={showPreview}
          />
        )}
        {showPreview ? (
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
        ) : null}
        {playing && muted && !fallbackEmbed ? (
          <button
            type="button"
            onClick={handleUnmute}
            className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-neutral-900/90 px-3 py-2 text-sm font-medium text-yellow-50 shadow-lg transition-opacity hover:opacity-90 dark:bg-neutral-100/90 dark:text-neutral-900"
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
