# User Interface Design Goals

### Overall UX Vision

DramaBox is a dark production studio in English. The member always knows the stage, what blocks the next stage, and what a running job is doing. The structure follows `docs/studio-experience.md`: launcher, project, episode studio, assets, three-column video production, and merge. Copy and components are original. Light, dark, and system theme remain available.

### Key Interaction Paradigms

- One primary action on an empty state.
- The next stage names the missing item and links to it.
- Batch spend is confirmed with model, resolution, shot count, duration, and credit cost.
- A continuity or policy failure is a visible blocked row with a reason, not a toast that disappears.
- Recover is offered before generate-again when a finished provider file did not land. Generate-again states that it spends again.
- Refresh restores the member's place and the job states.
- Destructive actions name the object and what else is removed.
- `@Name` and `#Name` are the reference gestures on a shot. A reference with no image or no voice is blocked.

### Core Screens and Views

- Sign in
- Project launcher
- New project
- Project page with season and episode list, and the project asset library
- Studio rail: raw content, AI rewrite, asset production, video production, merge and export
- Tasks drawer
- Settings: members, visual styles, banned words, prompt packs, favorites, credit history, concurrency cap
- Paystack checkout return
- Film player and download

### Accessibility: WCAG AA

WCAG 2.2 AA for the desktop workbench: labels, focus order, contrast, and status text that is not color alone. The three-column studio is not required to reflow to a phone.

### Branding

Dark production studio. The primary action is the same orange used for New Project in the studio spec. No Huobao name, mark, or copied illustration. Organization visual styles affect generated images, not the chrome of the app.

### Target Device and Platforms: Desktop Only

Current desktop Chrome, Edge, Safari, and Firefox. Web responsive behavior is limited to a window that can hold the three-column workbench. Mobile-only and native apps are out of scope.
