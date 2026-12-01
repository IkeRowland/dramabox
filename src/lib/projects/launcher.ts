import type { Episode } from "../domain/episode";
import type { JobStatus } from "../domain/job";
import type { AspectRatio } from "../domain/project";

export type LauncherStatus = "not-started" | "in-progress" | "completed";

export type LauncherFilter = "all" | LauncherStatus;

export type LauncherSort = "updated" | "name";

export type EpisodeSignal = {
  status: Episode["status"];
  script: string;
  jobStatuses: JobStatus[];
};

export type LauncherProject = {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  styleName: string;
  episodeCount: number;
  characterCount: number;
  sceneCount: number;
  coverPath: string | null;
  createdAt: string;
  status: LauncherStatus;
};

export type StylePreset = {
  id: string;
  name: string;
  promptFragment: string;
};

export type CreateProjectBody = {
  name: string;
  visualStyleName: string;
  promptFragment: string;
  aspectRatio: AspectRatio;
};

export const launcherCopy = {
  title: "Projects",
  promise: "From an idea to a short drama. The studio does the production work.",
  newProject: "New project",
  search: "Search projects",
  emptyOrg: "Create the first project",
  dialogTitle: "New project",
  dialogSubtitle: "You will land in the project and choose an episode.",
  projectName: "Project name",
  projectNamePlaceholder: "For example, The night train",
  visualStyle: "Visual style",
  aspectRatio: "Aspect ratio",
  aspectHelp: "Locked after creation. Every still and video uses it.",
  noStyles: "Add a visual style in Settings before creating a project.",
  cancel: "Cancel",
  create: "Create project",
  aspectLandscape: "16:9 landscape",
  aspectPortrait: "9:16 portrait",
  stylesUnavailable: "Visual styles unavailable",
} as const;

export const filterLabels: Record<LauncherFilter, string> = {
  all: "All",
  "not-started": "Not started",
  "in-progress": "In progress",
  completed: "Completed",
};

export const filterOptions: LauncherFilter[] = [
  "all",
  "not-started",
  "in-progress",
  "completed",
];

export const sortLabels: Record<LauncherSort, string> = {
  updated: "Recently updated",
  name: "Name",
};

const episodeStatuses = new Set<Episode["status"]>(["draft", "locked", "done"]);

const jobStatuses = new Set<JobStatus>([
  "queued",
  "running",
  "succeeded",
  "failed",
  "blocked",
  "recoverable",
]);

function rowsOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

function isAspectRatio(value: unknown): value is AspectRatio {
  return value === "16:9" || value === "9:16";
}

function isEpisodeStatus(value: unknown): value is Episode["status"] {
  return typeof value === "string" && episodeStatuses.has(value as Episode["status"]);
}

function isJobStatus(value: unknown): value is JobStatus {
  return typeof value === "string" && jobStatuses.has(value as JobStatus);
}

function relatedName(value: unknown): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object" || !("name" in row)) return null;
  const name = (row as { name: unknown }).name;
  if (typeof name !== "string" || name.trim() === "") return null;
  return name;
}

export function episodeSignalsFromSeasons(seasons: unknown): EpisodeSignal[] {
  const signals: EpisodeSignal[] = [];
  for (const season of rowsOf(seasons)) {
    if (!season || typeof season !== "object" || !("episodes" in season)) continue;
    for (const episode of rowsOf((season as { episodes: unknown }).episodes)) {
      if (!episode || typeof episode !== "object") continue;
      const record = episode as { status?: unknown; script?: unknown; jobs?: unknown };
      if (!isEpisodeStatus(record.status)) continue;
      const jobStatusesForEpisode: JobStatus[] = [];
      for (const job of rowsOf(record.jobs)) {
        if (!job || typeof job !== "object" || !("status" in job)) continue;
        const status = (job as { status: unknown }).status;
        if (isJobStatus(status)) jobStatusesForEpisode.push(status);
      }
      signals.push({
        status: record.status,
        script: typeof record.script === "string" ? record.script : "",
        jobStatuses: jobStatusesForEpisode,
      });
    }
  }
  return signals;
}

/**
 * Completed wins when every episode is done, including episodes that also
 * have a script. Otherwise a finished project would stay in progress.
 * An empty episode list is not started: "every episode is done" needs one.
 */
export function deriveProjectStatus(episodes: EpisodeSignal[]): LauncherStatus {
  if (episodes.length > 0 && episodes.every((episode) => episode.status === "done")) {
    return "completed";
  }

  const inProgress = episodes.some((episode) => {
    if (episode.script.trim() !== "") return true;
    if (episode.status === "locked") return true;
    return episode.jobStatuses.some((status) => status !== "succeeded");
  });
  if (inProgress) return "in-progress";

  const notStarted =
    episodes.every((episode) => episode.status === "draft") &&
    episodes.every((episode) => episode.script.trim() === "");
  if (notStarted) return "not-started";

  return "in-progress";
}

export function projectFromRow(row: unknown): LauncherProject | null {
  if (!row || typeof row !== "object") return null;
  const record = row as {
    id?: unknown;
    name?: unknown;
    aspect_ratio?: unknown;
    cover_path?: unknown;
    created_at?: unknown;
    visual_styles?: unknown;
    seasons?: unknown;
  };
  if (typeof record.id !== "string" || typeof record.name !== "string") return null;
  if (record.name.trim() === "" || !isAspectRatio(record.aspect_ratio)) return null;
  if (typeof record.created_at !== "string" || record.created_at.trim() === "") return null;

  const episodes = episodeSignalsFromSeasons(record.seasons);
  const coverPath =
    typeof record.cover_path === "string" && record.cover_path.trim() !== ""
      ? record.cover_path
      : null;

  return {
    id: record.id,
    name: record.name,
    aspectRatio: record.aspect_ratio,
    styleName: relatedName(record.visual_styles) ?? "Visual style unavailable",
    episodeCount: episodes.length,
    characterCount: 0,
    sceneCount: 0,
    coverPath,
    createdAt: record.created_at,
    status: deriveProjectStatus(episodes),
  };
}

export function coverUsesPlaceholder(coverPath: string | null): boolean {
  return coverPath == null || coverPath.trim() === "";
}

export function projectCountLine(project: Pick<
  LauncherProject,
  "characterCount" | "sceneCount" | "episodeCount"
>): string {
  return `${project.characterCount} characters · ${project.sceneCount} scenes · ${project.episodeCount} episodes`;
}

export function formatProjectDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  // UTC keeps the server render and the browser on the same calendar day.
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function visibleProjects(
  projects: LauncherProject[],
  options: { query: string; filter: LauncherFilter; sort: LauncherSort },
): LauncherProject[] {
  const query = options.query.trim().toLowerCase();
  const filtered = projects.filter((project) => {
    if (options.filter !== "all" && project.status !== options.filter) return false;
    if (query !== "" && !project.name.toLowerCase().includes(query)) return false;
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((left, right) => {
    if (options.sort === "name") {
      const byName = left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
      return byName !== 0 ? byName : left.id.localeCompare(right.id);
    }
    const byDate = Date.parse(right.createdAt) - Date.parse(left.createdAt);
    if (byDate !== 0 && !Number.isNaN(byDate)) return byDate;
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
  });
  return sorted;
}

export function emptyResultMessage(filter: LauncherFilter): string {
  return `No projects are ${filterLabels[filter]}.`;
}

export function launcherStats(projects: LauncherProject[], visualStyleCount: number) {
  return {
    projects: projects.length,
    inProgress: projects.filter((project) => project.status === "in-progress").length,
    visualStyles: visualStyleCount,
  };
}

export function activeStylePresets(rows: unknown): StylePreset[] {
  const parsed: Array<StylePreset & { position: number | null }> = [];
  for (const row of rowsOf(rows)) {
    if (!row || typeof row !== "object") continue;
    const record = row as {
      id?: unknown;
      name?: unknown;
      prompt_fragment?: unknown;
      position?: unknown;
      retired_at?: unknown;
    };
    if (record.retired_at != null) continue;
    if (typeof record.id !== "string") continue;
    if (typeof record.name !== "string" || record.name.trim() === "") continue;
    if (typeof record.prompt_fragment !== "string" || record.prompt_fragment.trim() === "") {
      continue;
    }
    parsed.push({
      id: record.id,
      name: record.name,
      promptFragment: record.prompt_fragment,
      position: typeof record.position === "number" ? record.position : null,
    });
  }

  parsed.sort((left, right) => {
    if (left.position == null && right.position == null) {
      return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
    }
    if (left.position == null) return 1;
    if (right.position == null) return -1;
    if (left.position !== right.position) return left.position - right.position;
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
  });

  return parsed.map(({ id, name, promptFragment }) => ({ id, name, promptFragment }));
}

export function canCreateProject(name: string, style: StylePreset | null): boolean {
  return (
    name.trim() !== "" &&
    style != null &&
    style.name.trim() !== "" &&
    style.promptFragment.trim() !== ""
  );
}

/** Insert body for the existing project API. Updates do not use this shape. */
export function buildCreateProjectBody(input: {
  name: string;
  style: StylePreset;
  aspectRatio: AspectRatio;
}): CreateProjectBody {
  return {
    name: input.name.trim(),
    visualStyleName: input.style.name,
    promptFragment: input.style.promptFragment,
    aspectRatio: input.aspectRatio,
  };
}
