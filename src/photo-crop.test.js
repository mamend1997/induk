import assert from "node:assert/strict";
import test from "node:test";
import { getPortraitCropRect } from "./photo-crop.js";

test("centers a 3:4 crop inside landscape and portrait photos", () => {
  const landscapeCrop = getPortraitCropRect(1600, 900);
  assert.equal(landscapeCrop.width / landscapeCrop.height, 3 / 4);
  assert.equal(landscapeCrop.x, 462.5);
  assert.equal(landscapeCrop.y, 0);

  const portraitCrop = getPortraitCropRect(900, 1600);
  assert.equal(portraitCrop.width / portraitCrop.height, 3 / 4);
  assert.equal(portraitCrop.x, 0);
  assert.equal(portraitCrop.y, 200);
});

test("zoom keeps the crop ratio and center while clamping zoom to 3x", () => {
  const crop = getPortraitCropRect(1200, 1600, 2);
  assert.equal(crop.width / crop.height, 3 / 4);
  assert.equal(crop.x, 300);
  assert.equal(crop.y, 400);
  assert.deepEqual(getPortraitCropRect(1200, 1600, 5), getPortraitCropRect(1200, 1600, 3));
});
