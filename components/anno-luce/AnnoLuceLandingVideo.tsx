const VIDEO_ID = "sRLl9H6pox0";
const VIDEO_TITLE = "ANNO LUCE stima quanto pagherai la corrente";

export function AnnoLuceLandingVideo() {
  return (
    <div className="w-full sm:mx-auto sm:mt-6 sm:max-w-5xl sm:px-6">
      <div className="relative aspect-video overflow-hidden bg-neutral-100 sm:rounded-2xl dark:bg-neutral-900">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}`}
          title={VIDEO_TITLE}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
    </div>
  );
}
