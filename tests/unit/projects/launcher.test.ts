import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { LauncherProject, StylePreset } from "../../../src/lib/projects/launcher";
import {
  activeStylePresets,
  buildCreateProjectBody,
  canCreateProject,
  deriveProjectStatus,
  emptyResultMessage,
  filterLabels,
  formatProjectDate,
  launcherCopy,
  launcherStats,
  projectCountLine,
  projectFromRow,
  sortLabels,
  visibleProjects,
} from "../../../src/lib/projects/launcher";

const style: StylePreset = {
  id: "style-1",
  name: "Ink wash",
  promptFragment: "flat ink wash, no text",
  lookLine: "A flat ink wash.",
  description: "The wash stays flat. The paper stays warm. The line stays dry.",
  pictures: [],
};

function project(overrides: Partial<LauncherProject> = {}): LauncherProject {
  return {
    id: "project-1",
    name: "Night train",
    aspectRatio: "16:9",
    styleName: "Ink wash",
    episodeCount: 1,
    characterCount: 0,
    sceneCount: 0,
    coverPath: null,
    createdAt: "2026-08-24T12:00:00.000Z",
    trashedAt: null,
    status: "not-started",
    ...overrides,
  };
}

test("derived status follows draft, script, lock, job, and done", () => {
  expect(deriveProjectStatus([])).toBe("not-started");
  expect(
    deriveProjectStatus([{ status: "draft", script: "  ", jobStatuses: [] }]),
  ).toBe("not-started");
  expect(
    deriveProjectStatus([{ status: "draft", script: "", jobStatuses: ["succeeded"] }]),
  ).toBe("not-started");
  expect(
    deriveProjectStatus([{ status: "draft", script: "INT. PLATFORM", jobStatuses: [] }]),
  ).toBe("in-progress");
  expect(deriveProjectStatus([{ status: "locked", script: "", jobStatuses: [] }])).toBe(
    "in-progress",
  );
  expect(
    deriveProjectStatus([{ status: "draft", script: "", jobStatuses: ["failed"] }]),
  ).toBe("in-progress");
  expect(
    deriveProjectStatus([
      { status: "done", script: "Scene 1", jobStatuses: ["failed"] },
      { status: "done", script: "", jobStatuses: ["succeeded"] },
    ]),
  ).toBe("completed");
  expect(
    deriveProjectStatus([
      { status: "done", script: "", jobStatuses: [] },
      { status: "draft", script: "", jobStatuses: [] },
    ]),
  ).toBe("in-progress");
});

test("a project row keeps counts at zero and derives status without a status column", () => {
  const parsed = projectFromRow({
    id: "p1",
    name: "Night train",
    aspect_ratio: "9:16",
    cover_path: "",
    created_at: "2026-08-24T12:00:00.000Z",
    visual_styles: { name: "Ink wash" },
    seasons: {
      episodes: {
        status: "draft",
        script: "",
        jobs: [{ status: "queued" }, { status: "succeeded" }],
      },
    },
  });

  expect(parsed).toMatchObject({
    aspectRatio: "9:16",
    styleName: "Ink wash",
    episodeCount: 1,
    characterCount: 0,
    sceneCount: 0,
    coverPath: null,
    status: "in-progress",
  });
  expect(parsed).not.toHaveProperty("updatedAt");
  expect(projectCountLine(parsed!)).toBe("0 characters · 0 scenes · 1 episodes");
});

test("search, status filters, and created_at sort change the visible cards", () => {
  const projects = [
    project({ id: "older", name: "Alpha", createdAt: "2026-01-02T12:00:00.000Z" }),
    project({
      id: "newer",
      name: "Beta night",
      createdAt: "2026-03-04T12:00:00.000Z",
      status: "completed",
    }),
    project({
      id: "middle",
      name: "Night market",
      createdAt: "2026-02-02T12:00:00.000Z",
      status: "in-progress",
    }),
  ];

  expect(visibleProjects(projects, { query: "NIGHT", filter: "all", sort: "name" }).map((item) => item.id)).toEqual([
    "newer",
    "middle",
  ]);
  expect(
    visibleProjects(projects, { query: "", filter: "in-progress", sort: "updated" }).map((item) => item.id),
  ).toEqual(["middle"]);
  expect(
    visibleProjects(projects, { query: "", filter: "all", sort: "updated" }).map((item) => item.id),
  ).toEqual(["newer", "middle", "older"]);
  expect(visibleProjects(projects, { query: "ink", filter: "all", sort: "name" })).toEqual([]);
  expect(emptyResultMessage("completed")).toBe("No projects are Completed.");
  expect(emptyResultMessage("trash")).toBe("Trash is empty.");
  expect(
    visibleProjects(
      [
        ...projects,
        project({
          id: "gone",
          name: "Gone night",
          trashedAt: "2026-08-01T12:00:00.000Z",
          status: "completed",
        }),
      ],
      { query: "", filter: "trash", sort: "name" },
    ).map((item) => item.id),
  ).toEqual(["gone"]);
  expect(
    visibleProjects(
      [project({ id: "gone", trashedAt: "2026-08-01T12:00:00.000Z" })],
      { query: "", filter: "all", sort: "name" },
    ),
  ).toEqual([]);
  expect(launcherStats([project({ id: "gone", trashedAt: "2026-08-01T12:00:00.000Z", status: "in-progress" })], 1)).toEqual({
    projects: 0,
    inProgress: 0,
    visualStyles: 1,
  });
  expect(formatProjectDate("2026-08-24T12:00:00.000Z")).toBe("Aug 24");
  expect(launcherStats(projects, 4)).toEqual({ projects: 3, inProgress: 1, visualStyles: 4 });
});

test("active presets omit retired styles and keep position order", () => {
  expect(
    activeStylePresets([
      { id: "b", name: "Beta", prompt_fragment: "beta look", position: 2, retired_at: null },
      { id: "a", name: "Alpha", prompt_fragment: "alpha look", position: 1, retired_at: null },
      { id: "old", name: "Old", prompt_fragment: "old look", position: 0, retired_at: "2026-01-01" },
      { id: "blank", name: "Blank", prompt_fragment: "  ", look_line: "", description: "", position: 3, retired_at: null },
    ]).map((item) => item.id),
  ).toEqual(["a", "b", "blank"]);
});

test("create body is the insert payload and omits genre, logline, and aspect_ratio", () => {
  expect(canCreateProject("  ", style, "A night on the train.")).toBe(false);
  expect(canCreateProject("Night train", null, "A night on the train.")).toBe(false);
  expect(canCreateProject("Night train", style, "  ")).toBe(false);
  expect(canCreateProject("Night train", style, "A night on the train.")).toBe(true);

  const body = buildCreateProjectBody({
    name: "  Night train  ",
    style,
    aspectRatio: "16:9",
    sourceText: "A night on the train.",
  });
  expect(body).toEqual({
    name: "Night train",
    visualStyleId: "style-1",
    aspectRatio: "16:9",
    sourceText: "A night on the train.",
  });
  expect(Object.keys(body).sort()).toEqual(["aspectRatio", "name", "sourceText", "visualStyleId"]);
  expect(body).not.toHaveProperty("visualStyleName");
  expect(body).not.toHaveProperty("promptFragment");
  expect(body).not.toHaveProperty("genre");
  expect(body).not.toHaveProperty("logline");
  expect(body).not.toHaveProperty("aspect_ratio");
  expect(JSON.stringify(body)).not.toContain("updated_at");
});

test("launcher copy matches the studio labels", () => {
  expect(launcherCopy.title).toBe("Projects");
  expect(launcherCopy.promise).toBe(
    "From an idea to a short drama. The studio does the production work.",
  );
  expect(launcherCopy.emptyOrg).toBe("Create the first project");
  expect(launcherCopy.dialogSubtitle).toBe("You will land in the project and choose an episode.");
  expect(launcherCopy.aspectHelp).toBe("Locked after creation. Every still and video uses it.");
  expect(filterLabels).toEqual({
    all: "All",
    "not-started": "Not started",
    "in-progress": "In progress",
    completed: "Completed",
    trash: "Trash",
  });
  expect(sortLabels).toEqual({ updated: "Recently updated", name: "Name" });
});

test("the launcher canvas and dialog stay on the studio contract", () => {
  const page = readFileSync("src/app/(studio)/(chrome)/projects/page.tsx", "utf8");
  const redirectPage = readFileSync("src/app/(studio)/(chrome)/projects/new/page.tsx", "utf8");
  const card = readFileSync("src/components/projects/ProjectCard.tsx", "utf8");
  const dialog = readFileSync("src/components/projects/NewProjectDialog.tsx", "utf8");
  const launcher = readFileSync("src/components/projects/ProjectLauncher.tsx", "utf8");
  const logic = readFileSync("src/lib/projects/launcher.ts", "utf8");

  expect(page).not.toContain("max-w-3xl");
  expect(page).toContain("jobs(status)");
  expect(page).not.toContain("updated_at");
  expect(redirectPage).toContain('redirect("/projects?new=1")');
  expect(redirectPage).not.toContain("genre");
  expect(redirectPage).not.toContain("logline");
  expect(card).toContain("StatusChip");
  expect(card).toContain('type="checkbox"');
  expect(card).toContain("Select {project.name}");
  expect(card).toContain('href={`/projects/${project.id}`}');
  expect(dialog).toContain("w-[440px]");
  expect(dialog).toContain("buildCreateProjectBody");
  expect(dialog).toContain("launcherCopy.sourceLabel");
  expect(dialog).toContain("launcherCopy.uploadNovel");
  expect(dialog).toContain(".txt,.md,.docx,.pdf");
  expect(logic).toContain("Paste episodes or a novel");
  expect(logic).toContain("Upload a novel");
  expect(dialog).toContain("selected.promptFragment");
  expect(dialog).toContain("Description not ready.");
  expect(dialog).toContain("Pictures not ready.");
  expect(dialog).toContain("Prompt ");
  expect(dialog).not.toContain("storage_path");
  expect(dialog).not.toContain("visualStyleName");
  expect(dialog).not.toContain("genre");
  expect(dialog).not.toContain("logline");
  expect(dialog).not.toContain("aspect_ratio");
  expect(dialog).not.toContain(".update(");
  expect(dialog).not.toContain("api key");
  expect(launcher).toContain("launcherCopy.emptyOrg");
  const menus = readFileSync("src/components/projects/TrashMenus.tsx", "utf8");
  expect(launcher).toContain("launcherListMessage");
  expect(launcher).toContain("filterLabels.all");
  expect(menus).toContain("Trash selected");
  expect(menus).toContain("Select all");
  expect(menus).toContain("Empty trash");
  expect(logic).toContain("Create the first project");
  expect(logic).toContain("No projects are");
  expect(logic).not.toContain("updated_at");
  expect(logic).not.toContain("huobao");
});
