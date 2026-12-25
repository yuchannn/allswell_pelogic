"use client";

import { getImageProps } from "next/image";
import { useState, type CSSProperties } from "react";
import { useLocale } from "@/components/console/LocaleContext";
import { formatBearing, formatDateUTC, formatLat, formatLon, formatTimeUTC } from "@/lib/format";
import type { PhotoRecord } from "@/lib/photos/types";

/** The JPEG exactly as uploaded. */
export function photoUrl(id: string): string {
  return `/api/photos/${id}/image`;
}

interface ImageProps {
  photo: PhotoRecord;
  alt: string;
  /** How wide the picture is on screen, as an `<img sizes>` value — lets the browser ask for a rendition no larger than needed */
  sizes: string;
  /** Load immediately instead of when scrolled into view */
  eager?: boolean;
  className?: string;
  onNaturalSize?: (width: number, height: number) => void;
  /** The picture has loaded, or has definitively failed to */
  onSettled?: () => void;
}

/**
 * A stored photo, shown through the image optimizer: the phone's full-size JPEG
 * is resized on the ground station to about the size it occupies on screen (and
 * turned upright per its EXIF orientation), so a wall of many-megapixel photos
 * stays light for the TV's browser. If the optimizer fails the original is used.
 */
export function PhotoImage(props: ImageProps) {
  // keyed so the fallback state below starts afresh for every photo
  return <PhotoImageInner key={props.photo.id} {...props} />;
}

function PhotoImageInner({ photo, alt, sizes, eager = false, className = "", onNaturalSize, onSettled }: ImageProps) {
  const { t } = useLocale();
  const [source, setSource] = useState<"optimized" | "original" | "failed">("optimized");

  if (source === "failed") {
    return (
      <div className={`flex items-center justify-center bg-panel-2 p-1 text-center text-2xs text-muted ${className}`} role="img" aria-label={alt}>
        {t("imageUnavailable")}
      </div>
    );
  }

  const original = photoUrl(photo.id);
  const { props } = getImageProps({
    src: original,
    alt,
    width: photo.width ?? 1600,
    height: photo.height ?? 1200,
    sizes,
    loading: eager ? "eager" : "lazy",
  });
  const attrs = source === "optimized" ? props : { ...props, src: original, srcSet: undefined, sizes: undefined };

  return (
    // eslint-disable-next-line @next/next/no-img-element -- this is next/image's own output (getImageProps), with a fallback next/image cannot express
    <img
      {...attrs}
      alt={alt}
      draggable={false}
      className={className}
      onLoad={(e) => {
        onNaturalSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
        onSettled?.();
      }}
      onError={() => {
        if (source === "original") onSettled?.();
        setSource(source === "optimized" ? "original" : "failed");
      }}
    />
  );
}

interface FrameProps {
  photo: PhotoRecord;
  callsign: string;
  sizes: string;
  /** `full` = camera overlay with drone, capture time and position; `none` = bare picture (thumbnails) */
  hud?: "full" | "none";
  eager?: boolean;
  selected?: boolean;
  /** Sizes the box the photo is fitted into */
  className?: string;
  /** Clicks on the picture itself, as opposed to the empty room around it */
  onPictureClick?: React.MouseEventHandler<HTMLDivElement>;
  /** A newer photo to load out of sight, ready to take over this frame without a flicker (see useSettledLatest) */
  next?: PhotoRecord | null;
  /** `photo` or `next` has finished loading */
  onSettled?: (photo: PhotoRecord) => void;
}

/**
 * One photo, shown whole at its own aspect ratio inside whatever box the layout
 * provides. The overlay states only what the upload said: which drone, when, and
 * where. There is no detection box, species or confidence to draw — the photos
 * carry no classifier output.
 */
export function PhotoFrame({ photo, callsign, sizes, hud = "full", eager = false, selected = false, className = "", onPictureClick, next = null, onSettled }: FrameProps) {
  // The decoded picture is the authority on its shape (it accounts for EXIF rotation); until it loads, go by what the phone reported.
  const [natural, setNatural] = useState<Record<string, number>>({});
  const reported = photo.width && photo.height ? photo.width / photo.height : null;
  const ratio = natural[photo.id] ?? reported ?? 4 / 3;

  // `next` is mounted hidden beside `photo`, under its own key: when it becomes `photo`, the very same
  // element — already decoded — simply turns visible.
  const pictures = next && next.id !== photo.id ? [photo, next] : [photo];

  return (
    <div className={`stage ${className}`}>
      <div
        className={`frame overflow-hidden rounded-md bg-black ${selected ? "ring-2 ring-text" : ""}`}
        style={{ "--ar": ratio } as CSSProperties}
        onClick={onPictureClick}
      >
        {pictures.map((p) => (
          <PhotoImage
            key={p.id}
            photo={p}
            alt={p === photo ? `${callsign} ${formatDateUTC(p.capturedAt)} ${formatTimeUTC(p.capturedAt)}` : ""}
            sizes={sizes}
            eager={eager || p !== photo}
            className={`absolute inset-0 h-full w-full object-contain ${p === photo ? "" : "invisible"}`}
            onNaturalSize={(w, h) => {
              if (w > 0 && h > 0) setNatural((prev) => ({ ...(photo.id in prev ? { [photo.id]: prev[photo.id] } : {}), [p.id]: w / h }));
            }}
            onSettled={() => onSettled?.(p)}
          />
        ))}
        {hud === "full" && <Hud photo={photo} callsign={callsign} />}
      </div>
    </div>
  );
}

const CORNERS: CSSProperties[] = [
  { top: "0.6em", left: "0.6em", borderTopWidth: "0.1em", borderLeftWidth: "0.1em" },
  { top: "0.6em", right: "0.6em", borderTopWidth: "0.1em", borderRightWidth: "0.1em" },
  { bottom: "0.6em", left: "0.6em", borderBottomWidth: "0.1em", borderLeftWidth: "0.1em" },
  { bottom: "0.6em", right: "0.6em", borderBottomWidth: "0.1em", borderRightWidth: "0.1em" },
];

/** Camera overlay, kept in English like an EO camera's own on-screen display. Sized in `em` of a frame-relative font. */
function Hud({ photo, callsign }: { photo: PhotoRecord; callsign: string }) {
  const camera = [
    photo.altM !== null ? `ALT ${Math.round(photo.altM)}m` : null,
    photo.headingDeg !== null ? `HDG ${formatBearing(photo.headingDeg)}` : null,
  ].filter(Boolean);
  return (
    <div className="hud pointer-events-none absolute inset-0 select-none" aria-hidden="true">
      {CORNERS.map((style, i) => (
        <span key={i} className="hud-corner" style={style} />
      ))}
      <div className="absolute inset-x-[2em] top-[0.9em] flex flex-wrap justify-between gap-x-[1.2em]">
        <span>
          <span className="font-bold">{callsign}</span> <span className="hud-dim">SYS {photo.systemId}</span>
        </span>
        <span className="font-bold">
          {formatDateUTC(photo.capturedAt)} {formatTimeUTC(photo.capturedAt)}
        </span>
      </div>
      <div className="absolute inset-x-[2em] bottom-[0.9em]">
        <div>{photo.position ? `${formatLat(photo.position.lat, 2)} ${formatLon(photo.position.lon, 2)}` : <span className="hud-dim">NO POSITION</span>}</div>
        {camera.length > 0 && <div className="hud-dim">{camera.join("  ")}</div>}
      </div>
    </div>
  );
}
