/**
 * Camera photos on phones are often 4–8 MB. Shrink them to a JPEG (longest side 1280 px) before upload,
 * so rider photos and delivery proofs upload fast on mobile data and stay under the server's size limit.
 */
export type PreparedPhoto = { mimeType: "image/jpeg" | "image/png" | "image/webp"; dataBase64: string; previewUrl: string };

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(file);
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("This file is not a photo we can read. Please take a JPG or PNG photo."));
    image.src = url;
  });
}

export async function preparePhoto(file: File, maxSide = 1280): Promise<PreparedPhoto> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a photo.");
  const original = await readAsDataUrl(file);
  try {
    const image = await loadImage(original);
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL("image/jpeg", 0.82);
    return { mimeType: "image/jpeg", dataBase64: jpeg.split(",")[1] || "", previewUrl: jpeg };
  } catch {
    // Fallback: send the original if it is a supported type.
    const mimeType = (["image/jpeg", "image/png", "image/webp"].includes(file.type) ? file.type : "image/jpeg") as PreparedPhoto["mimeType"];
    if (file.size > 5 * 1024 * 1024) throw new Error("Photo is too large. Please take a smaller photo.");
    return { mimeType, dataBase64: original.split(",")[1] || "", previewUrl: original };
  }
}