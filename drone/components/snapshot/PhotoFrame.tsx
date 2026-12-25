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

function PhotoImageInner({ photo, alt, sizes, eager = false, className = "", onNaturalSize }: ImageProps) {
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
      className={`photo-in ${className}`}
      onLoad={(e) => onNaturalSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      onError={() => setSource((s) => (s === "optimized" ? "original" : "failed"))}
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
}

/**
 * One photo, shown whole at its own aspect ratio inside whatever box the layout
 * provides. The overlay states only what the upload said: which drone, when, and
 * where. There is no detection box, species or confidence to draw — the photos
 * carry no classifier output.
 */
export function PhotoFrame({ photo, callsign, sizes, hud = "full", eager = false, selected = false, className = "", onPictureClick }: FrameProps) {
  // The decoded picture is the authority on its shape (it accounts for EXIF rotation); until it loads, go by what the phone reported.
  const [natural, setNatural] = useState<{ id: string; ratio: number } | null>(null);
  const reported = photo.width && photo.height ? photo.width / photo.height : null;
  const ratio = (natural?.id === photo.id ? natural.ratio : null) ?? reported ?? 4 / 3;

  return (
    <div className={`stage ${className}`}>
      <div
        className={`frame overflow-hidden rounded-md bg-black ${selected ? "ring-2 ring-text" : ""}`}
        style={{ "--ar": ratio } as CSSProperties}
        onClick={onPictureClick}
      >
        <PhotoImage
          photo={photo}
          alt={`${callsign} ${formatDateUTC(photo.capturedAt)} ${formatTimeUTC(photo.capturedAt)}`}
          sizes={sizes}
          eager={eager}
          className="absolute inset-0 h-full w-full object-contain"
          onNaturalSize={(w, h) => {
            if (w > 0 && h > 0) setNatural({ id: photo.id, ratio: w / h });
          }}
        />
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
