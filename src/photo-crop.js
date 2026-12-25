const PHOTO_ASPECT_RATIO = 3 / 4;

export function getPortraitCropRect(imageWidth, imageHeight, zoom = 1) {
  if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight) || imageWidth <= 0 || imageHeight <= 0) {
    throw new RangeError("Dimensi foto tidak valid.");
  }
  const boundedZoom = Math.max(1, Math.min(3, Number(zoom) || 1));
  const width = Math.min(imageWidth, imageHeight * PHOTO_ASPECT_RATIO) / boundedZoom;
  const height = width / PHOTO_ASPECT_RATIO;
  return {
    x: (imageWidth - width) / 2,
    y: (imageHeight - height) / 2,
    width,
    height,
  };
}
