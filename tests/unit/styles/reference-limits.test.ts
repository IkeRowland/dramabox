import { expect, test } from "vitest";
import {
  maxReferenceClips,
  maxReferenceImages,
  reviewReferenceSelection,
} from "../../../src/lib/styles/reference-limits";

function file(type: string): File {
  return new File(["x"], "reference", { type });
}

test("a visual style accepts 20 images and 3 clips", () => {
  const images = Array.from({ length: maxReferenceImages }, () => file("image/png"));
  const clips = Array.from({ length: maxReferenceClips }, () => file("video/mp4"));
  expect(
    reviewReferenceSelection({
      required: true,
      imageCount: 0,
      clipCount: 0,
      sourceUrl: "",
      files: [...images, ...clips],
    }),
  ).toBeNull();
});

test("a 21st image and a 4th clip are refused", () => {
  expect(
    reviewReferenceSelection({
      required: true,
      imageCount: maxReferenceImages,
      clipCount: 0,
      sourceUrl: "",
      files: [file("image/jpeg")],
    }),
  ).toBe("A visual style can keep 20 reference images.");
  expect(
    reviewReferenceSelection({
      required: true,
      imageCount: 0,
      clipCount: maxReferenceClips,
      sourceUrl: "",
      files: [file("video/webm")],
    }),
  ).toBe("A visual style can keep 3 reference clips.");
});

test("an empty reference form asks for an image, a clip, or a link", () => {
  expect(
    reviewReferenceSelection({
      required: true,
      imageCount: 0,
      clipCount: 0,
      sourceUrl: "  ",
      files: [],
    }),
  ).toBe("Choose an image, a clip, or enter a link.");
  expect(
    reviewReferenceSelection({
      required: true,
      imageCount: 0,
      clipCount: 0,
      sourceUrl: "",
      files: [file("application/pdf")],
    }),
  ).toBe("Choose an image or a clip.");
});
