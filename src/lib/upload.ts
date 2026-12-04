/** Photos people can upload (logo, items, stylists). The storage bucket enforces the same rules. */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const IMAGE_ACCEPT = IMAGE_TYPES.join(",");
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/** A reason the file cannot be uploaded, or null when it is fine. */
export function imageProblem(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Use a JPG, PNG, WebP or GIF photo.";
  if (file.size > IMAGE_MAX_BYTES) return "Photo is too big. Use one under 2 MB.";
  return null;
}

/** A safe file extension for the photo's type. */
export function imageExt(file: File) {
  return { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[file.type] ?? "jpg";
}
