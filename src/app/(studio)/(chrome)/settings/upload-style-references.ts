import { addStyleReference } from "./actions";
import { referenceKindForFile, reviewReferenceSelection } from "../../../../lib/styles/reference-limits";

export async function uploadStyleReferences(input: {
  styleId: string;
  imageCount: number;
  clipCount: number;
  role: string;
  takeNote: string;
  leaveNote: string;
  rightsConfirmed: boolean;
  sourceUrl: string;
  files: File[];
}): Promise<string | null> {
  const review = reviewReferenceSelection({
    required: false,
    imageCount: input.imageCount,
    clipCount: input.clipCount,
    sourceUrl: input.sourceUrl,
    files: input.files,
  });
  if (review) return review;

  const usable = input.files.filter((file) => file.size > 0);
  let saved = 0;
  for (const file of usable) {
    const kind = referenceKindForFile(file.type);
    if (kind === null) return "Choose an image or a clip.";
    const data = new FormData();
    data.set("styleId", input.styleId);
    data.set("referenceKind", kind);
    data.set("referenceRole", input.role);
    data.set("takeNote", input.takeNote);
    data.set("leaveNote", input.leaveNote);
    if (input.rightsConfirmed) data.set("rightsConfirmed", "yes");
    data.set("referenceFile", file);
    const result = await addStyleReference(null, data);
    if (result?.message) {
      return saved > 0 ? `${result.message} Some references were saved.` : result.message;
    }
    saved += 1;
  }

  if (input.sourceUrl.trim() !== "") {
    const data = new FormData();
    data.set("styleId", input.styleId);
    data.set("referenceKind", "url");
    data.set("referenceRole", input.role);
    data.set("takeNote", input.takeNote);
    data.set("leaveNote", input.leaveNote);
    if (input.rightsConfirmed) data.set("rightsConfirmed", "yes");
    data.set("sourceUrl", input.sourceUrl.trim());
    const result = await addStyleReference(null, data);
    if (result?.message) {
      return saved > 0 ? `${result.message} Some references were saved.` : result.message;
    }
  }

  return null;
}
