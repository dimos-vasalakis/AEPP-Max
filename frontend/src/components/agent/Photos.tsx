import Image from "next/image";

/**
 * A row of photo thumbnails: the ones attached to the message being written (with ×
 * to take one off), or the ones a sent message carried. `alt` stays empty: click
 * breadcrumbs (Sentry) quote it, and the photo is the student's.
 */
export function PhotoStrip({
  photos,
  onRemove,
}: {
  photos: string[];
  onRemove?: (index: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {photos.map((src, i) => (
        <span key={i} className="relative">
          {/* Unoptimized: data URLs, already shrunk in the browser (lib/media/image.ts). */}
          <Image
            src={src}
            alt=""
            width={48}
            height={48}
            unoptimized
            className="h-12 w-12 rounded border border-border object-cover"
          />
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(i)}
              aria-label="Αφαίρεση φωτογραφίας"
              className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-border bg-panel text-[10px] leading-none text-muted hover:text-text"
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

export function PaperclipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

export function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4" />
    </svg>
  );
}
