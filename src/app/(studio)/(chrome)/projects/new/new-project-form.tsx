"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../../../../lib/api";

type CreatedProject = {
  id: string;
};

function messageFor(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "error" in error &&
    typeof error.error === "object" &&
    error.error !== null &&
    "message" in error.error &&
    typeof error.error.message === "string" &&
    error.error.message.trim() !== ""
  ) {
    return error.error.message;
  }
  return "That project could not be created.";
}

export function NewProjectForm() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const submitted = new FormData(form);
    setMessage(null);
    setPending(true);

    try {
      const created = await api<CreatedProject>("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          name: String(submitted.get("name") ?? ""),
          visualStyleName: String(submitted.get("visualStyleName") ?? ""),
          promptFragment: String(submitted.get("promptFragment") ?? ""),
          aspectRatio: String(submitted.get("aspectRatio") ?? ""),
          genre: String(submitted.get("genre") ?? ""),
          logline: String(submitted.get("logline") ?? ""),
        }),
      });
      router.push(`/projects/${created.id}`);
    } catch (error) {
      setMessage(messageFor(error));
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-4">
      <label htmlFor="project-name" className="flex flex-col gap-1 text-sm font-medium">
        Project name
        <input
          id="project-name"
          name="name"
          type="text"
          required
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
        />
      </label>
      <label htmlFor="visual-style-name" className="flex flex-col gap-1 text-sm font-medium">
        Visual style
        <input
          id="visual-style-name"
          name="visualStyleName"
          type="text"
          required
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
        />
      </label>
      <label htmlFor="prompt-fragment" className="flex flex-col gap-1 text-sm font-medium">
        Prompt fragment
        <textarea
          id="prompt-fragment"
          name="promptFragment"
          required
          rows={4}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Aspect ratio</legend>
        <label className="flex items-center gap-2 text-sm font-normal">
          <input type="radio" name="aspectRatio" value="16:9" required />
          16:9
        </label>
        <label className="flex items-center gap-2 text-sm font-normal">
          <input type="radio" name="aspectRatio" value="9:16" required />
          9:16
        </label>
      </fieldset>
      <label htmlFor="project-genre" className="flex flex-col gap-1 text-sm font-medium">
        Genre (optional)
        <input
          id="project-genre"
          name="genre"
          type="text"
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
        />
      </label>
      <label htmlFor="project-logline" className="flex flex-col gap-1 text-sm font-medium">
        Logline (optional)
        <input
          id="project-logline"
          name="logline"
          type="text"
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
        />
      </label>
      {message ? (
        <p role="alert" className="text-sm">
          {message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60"
      >
        {pending ? "Creating project…" : "Create project"}
      </button>
    </form>
  );
}
