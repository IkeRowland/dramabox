"use client";

import { useRouter } from "next/navigation";
import { IconButton } from "../ui/IconButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { RefreshIcon } from "./icons";

export function ReloadEpisodeButton({
  variant,
  label = "Refresh",
}: {
  variant: "icon" | "footer";
  label?: string;
}) {
  const router = useRouter();

  function reload() {
    router.refresh();
  }

  if (variant === "icon") {
    return (
      <IconButton aria-label={label} onClick={reload}>
        <RefreshIcon />
      </IconButton>
    );
  }

  return (
    <SecondaryButton className="w-full" onClick={reload}>
      Refresh data
    </SecondaryButton>
  );
}
