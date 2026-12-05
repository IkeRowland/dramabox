export const maxReferenceImages = 20;
export const maxReferenceClips = 3;

export const referenceFileAccept =
  "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const clipTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export function referenceKindForFile(type: string): "image" | "clip" | null {
  if (imageTypes.has(type)) return "image";
  if (clipTypes.has(type)) return "clip";
  return null;
}

export function tooManyReferenceImagesMessage(): string {
  return `A visual style can keep ${maxReferenceImages} reference images.`;
}

export function tooManyReferenceClipsMessage(): string {
  return `A visual style can keep ${maxReferenceClips} reference clips.`;
}

export function referenceUploadHint(): string {
  return `Up to ${maxReferenceImages} images and ${maxReferenceClips} clips. Develop uses a reference only after you confirm you may use it.`;
}

export function referenceLimitMessage(
  existingImages: number,
  existingClips: number,
  incomingImages: number,
  incomingClips: number,
): string | null {
  if (existingImages + incomingImages > maxReferenceImages) return tooManyReferenceImagesMessage();
  if (existingClips + incomingClips > maxReferenceClips) return tooManyReferenceClipsMessage();
  return null;
}

export function reviewReferenceSelection(input: {
  required: boolean;
  imageCount: number;
  clipCount: number;
  sourceUrl: string;
  files: File[];
}): string | null {
  const usable = input.files.filter((file) => file.size > 0);
  let images = 0;
  let clips = 0;
  for (const file of usable) {
    const kind = referenceKindForFile(file.type);
    if (kind === null) return "Choose an image or a clip.";
    if (kind === "image") images += 1;
    else clips += 1;
  }
  const limited = referenceLimitMessage(input.imageCount, input.clipCount, images, clips);
  if (limited) return limited;
  if (usable.length === 0 && input.sourceUrl.trim() === "") {
    return input.required ? "Choose an image, a clip, or enter a link." : null;
  }
  return null;
}
