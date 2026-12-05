"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { markFavorite, unmarkFavorite } from "../../app/(studio)/(chrome)/projects/favorite-actions";
import { SecondaryButton } from "../ui/SecondaryButton";

export function FavoriteToggle({
  assetId,
  promptPackId,
  favorite,
}: {
  assetId?: string;
  promptPackId?: string;
  favorite: boolean;
}) {
  const router = useRouter();
  const [marked, setMarked] = useState(favorite);
  const [seen, setSeen] = useState(favorite);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (favorite !== seen && !pending) {
    setSeen(favorite);
    setMarked(favorite);
  }

  async function toggle() {
    if (pending) return;
    const body = assetId ? { assetId } : promptPackId ? { promptPackId } : null;
    if (!body) return;
    setPending(true);
    setError("");
    const result = marked ? await unmarkFavorite(body) : await markFavorite(body);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setMarked(!marked);
    router.refresh();
  }

  const label = marked ? "Remove favorite" : "Favorite";

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <SecondaryButton
        type="button"
        size="compact"
        disabled={pending}
        aria-pressed={marked}
        onClick={() => void toggle()}
      >
        {pending ? "Saving favorite…" : label}
      </SecondaryButton>
      {error !== "" ? (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
