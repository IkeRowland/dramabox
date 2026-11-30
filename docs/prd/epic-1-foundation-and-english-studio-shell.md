# Epic 1 Foundation and English studio shell

A member can open DramaBox, create an organization, and stand in the English studio before any model is called. The shell includes every later stage in its empty or blocked state, plus the job row and the credit balance that every later charge will use. This epic delivers a deployable application, a test command, and tenant isolation.

### Story 1.1 Scaffold the web application

As a developer,
I want a Next.js, TypeScript, and Tailwind application with a local test command,
so that later stories run inside one deployable app.

#### Acceptance Criteria

1. The repository contains a Next.js App Router application using TypeScript and Tailwind, and it builds locally.
2. A health route returns a success response without calling MuAPI, Modal, or Paystack.
3. `npm test` runs and passes at least one test.
4. No Huobao Drama source, prompt, or skill file is imported.
5. README states the local commands for install, test, and dev, and does not contain provider secrets.

### Story 1.2 Sign in and sign out

As a creator,
I want to sign in and sign out,
so that my studio is tied to my account.

#### Acceptance Criteria

1. A person can create an account, sign in, and sign out with Supabase Auth.
2. An unauthenticated visitor who opens a project URL is sent to sign in.
3. The session survives a refresh.
4. An automated test covers the unauthenticated redirect without a live browser vendor account beyond the local Supabase test setup.

### Story 1.3 Create an organization and invite a member

As an organization owner,
I want a workspace and the ability to invite one member,
so that a team shares one studio and one bill.

#### Acceptance Criteria

1. The first signed-in user can create one organization and becomes its owner.
2. The owner can invite a member by email and remove that member.
3. Row-level security prevents a member of another organization from reading this organization's rows.
4. An automated test proves that cross-organization read is denied.
5. The owner and the member are the only roles in this release.

### Story 1.4 Create a project with a locked aspect ratio

As a creator,
I want to name a project, choose a visual style, and lock 16:9 or 9:16,
so that every later frame is composed for the delivery format.

#### Acceptance Criteria

1. New Project asks for name, visual style, and aspect ratio, then opens the project.
2. After creation, the aspect ratio is visible and cannot be edited.
3. The launcher lists the project with status, style, aspect ratio, and zero counts for characters, scenes, and episodes.
4. An empty launcher has one primary action, New Project.
5. The visual style is stored as an organization prompt fragment. It is not sent to a model in this story.

### Story 1.5 Open the studio on a season and an episode

As a creator,
I want a season, an episode list, and the studio rail,
so that I can see the whole path before any stage generates.

#### Acceptance Criteria

1. A new project starts with one season and one episode. The member can add another episode to that season.
2. The project page has Episodes and Asset Library tabs. The asset library is empty and explains that extraction comes after a locked script.
3. The studio rail shows Raw content, AI rewrite, Asset production, Video production, and Merge and export.
4. Raw content can be opened. Rewrite, assets, video, and merge show a blocked state that names the missing prerequisite and links back.
5. The top bar shows the episode title, model tier placeholders, resolution, tasks, and the credit balance. It does not ask for an API key.
6. Refresh keeps the member on the same episode.

### Story 1.6 Record jobs and sandbox credits

As an organization owner,
I want every future generation to have a job row and a sandbox balance,
so that later stages can charge, block, and recover without inventing billing twice.

#### Acceptance Criteria

1. The data model can store a job with organization, episode, stage, status, provider cost, credit charge, and output location.
2. A new organization receives a sandbox credit balance that is labeled sandbox in the top bar.
3. The tasks drawer lists jobs for the episode, newest first, including an empty state.
4. An organization setting stores a concurrency cap. The default is greater than zero and is shown in Settings.
5. An automated test can insert a job and read it back only as a member of that organization.
6. No live Paystack charge exists in this story.

### Story 1.7 Settings for members, theme, and banned words

As an organization owner,
I want settings for members, theme, and banned words,
so that studio preferences exist before the first script save.

#### Acceptance Criteria

1. Settings includes members, theme (light, dark, system), visual styles, and a banned-word list.
2. Settings does not include provider keys, a storage path, or an in-app updater.
3. Banned words can be added and removed. They are not applied to a script until Epic 2.
4. Theme choice persists for the member.
