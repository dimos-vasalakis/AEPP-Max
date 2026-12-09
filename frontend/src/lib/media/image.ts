/** Photos for the agent: shrunk in the browser before they're sent (backend schemas/agent.py). */

/** Photos in one message, as the backend's MAX_IMAGES. */
export const MAX_IMAGES = 3;
/** Longest side in pixels: enough to read a page of the book, about 1k tokens. */
export const MAX_SIDE = 1600;
const QUALITY = 0.85;

/** The size to draw a `width`×`height` image at: never larger than it is. */
export function fitSize(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** The image as a JPEG data URL at most MAX_SIDE across, turned the way the camera
 *  held it. Rejects what the browser can't decode (HEIC outside Safari, a PDF). */
export async function shrinkImage(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height } = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    // JPEG has no transparency: a PNG's clear parts would turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", QUALITY);
  } finally {
    bitmap.close();
  }
}

/** The images to attach from a paste: a screenshot or a copied photo. Not when the
 *  clipboard has text: Word, Excel and OneNote add a picture of the text they copy,
 *  and the student meant the text. */
export function pastedImages(data: { files: ArrayLike<File>; getData(type: string): string }): File[] {
  if (data.getData("text/plain")) return [];
  return Array.from(data.files).filter((f) => f.type.startsWith("image/"));
}
