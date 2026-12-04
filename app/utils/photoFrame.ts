// Photo reframing (manual pan / zoom / mirror to line frames up across sessions): stored as a
// percent offset + scale + flip on the photo row and applied as a CSS transform wherever the
// photo renders — non-destructive, the original pixels are untouched. Shared by the photos page
// (compare, timelapse, the reframe tool) and the compound dossier's frames (audit #44 item 69),
// so a frame lined up once is lined up everywhere.

interface Framed {
  frameOffsetX: number
  frameOffsetY: number
  frameScale: number
  frameFlip: boolean
}

/** Panned or zoomed. The flip is not framing: it corrects a mirror selfie. */
export function isPhotoReframed(photo: Framed): boolean {
  return photo.frameOffsetX !== 0 || photo.frameOffsetY !== 0 || photo.frameScale !== 1
}

// The flip goes last so it mirrors about the image's own centre, after the pan: dragging right
// in the reframe tool still moves a flipped photo right.
export function photoFrameTransform(offsetX: number, offsetY: number, scale: number, flip: boolean): string {
  return `translate(${offsetX}%, ${offsetY}%) scale(${scale})${flip ? ' scaleX(-1)' : ''}`
}

// Always returns the same key set so the style binding stays assignable to
// `Record<string, string>` (PhotoCompareSlider's before/after style props).
export function photoFrameStyle(photo: Framed | null): Record<string, string> {
  if (!photo || (!isPhotoReframed(photo) && !photo.frameFlip)) return { transform: 'none' }
  return { transform: photoFrameTransform(photo.frameOffsetX, photo.frameOffsetY, photo.frameScale, photo.frameFlip) }
}
