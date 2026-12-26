# Course Presenter Engineering Skill

This file is the permanent engineering contract for the VS Code Course Presenter extension. Any agent or developer modifying this repository must follow it. Passing a few unit tests is not sufficient evidence for a presentation feature.

## Definition of done

A change is complete only when:

1. Existing behavior is preserved by regression tests.
2. The new behavior is covered at the correct boundary: core logic, mocked VS Code API, generated webview DOM, PDF renderer, and package artifact as applicable.
3. The relevant course matrix has been exercised in both supported languages and both supported screen layouts.
4. `npm run package` passes, because packaging is an enforced test gate.
5. The installed VSIX is updated when the user asks for installation, and the repository commit is pushed when repository changes are in scope.

## Testing expectations

Every new feature must include tests before it is described as working.

### Required test layers

- Core logic: test exported parsing, normalization, path safety, layout and demo-plan functions with valid, invalid and boundary inputs.
- VS Code boundary: use `test/support/mock-vscode.js` to mock panels, webviews, commands, editor columns, workspace state, terminals and errors. Do not require a real VS Code window for deterministic tests.
- Webview behavior: execute generated instructor HTML with the JSDOM harness in `test/support/extension-harness.js`. Exercise real DOM events such as button clicks and host messages. Test that outbound messages occur exactly once and that host updates do not echo back.
- PDF behavior: use PDF.js to load a real PDF document. Every student PDF in a course matrix must load and have the same page count as its instructor slide deck.
- Student webview boot: test the exact generated presentation HTML contract, including the bundled PDF.js source, inline PDF bytes, an explicit vendored worker URL through GlobalWorkerOptions.workerSrc, canvas rendering, initialization timeout and visible error path. A mocked panel test alone is not evidence that the student presentation can leave its loading state.
- Demo behavior: mock the child-process boundary and exercise every configured demo phase: `preflight`, `prepare`, `run`, `verify` and `cleanup`. Assert command routing, terminal status, output and failures without starting real Docker services in UI tests.
- Packaging: inspect the VSIX contents and ensure all runtime assets, including `media/pdfjs/`, are included. The package command must run the complete test gate first.

### Course matrix requirement

For every course supported by the extension, exhaustive UI coverage must iterate from its `course.json`; never hard-code only the current week. For every unit with a presentation, test:

- every supported presentation language;
- one-screen and two-screen layouts;
- every slide forward and backward;
- student PDF page count versus instructor slide count;
- presentation, lab, quiz and demo availability as declared by the manifest.

For every unit with a demo, test every phase in every supported language and screen layout. The current INF1099 run is the reference level: 56 presentation sessions, 1,240 slide states, 32 demo sessions and 160 mocked demo phases.

### Commands

Run these from the repository root:

```text
npm run test:ui       # focused mocked VS Code and DOM tests
npm test              # complete Node test suite
npm run check         # source and bundled PDF.js syntax checks
npm run test:all      # check plus complete test suite
npm run package      # test:all, then build the VSIX
```

Do not lower the matrix, skip failing tests, or replace an integration assertion with a string-only assertion without documenting why.

## UI functionality coverage

The extension currently provides:

- a Course Presenter Activity Bar icon and course-root selection;
- a course/week/language/resource sidebar with explicit lab, quiz and demo availability;
- a remembered one-screen layout with presentation above notes;
- a remembered two-screen layout with presentation and notes in separate editor groups;
- synchronized student PDF pages and instructor notes;
- Previous, Next, arrow-key and space-bar navigation;
- demo checkpoint warnings before the configured slide;
- visible demo lifecycle controls and a named VS Code terminal;
- Docker/Compose/port preflight errors and managed demo cleanup;
- Mermaid source, compact diagram preview and English talk track;
- portable coordinate deep links for automation and command-palette use.

Every item in this list needs a regression test when changed.

### Visual design contract

The sidebar is a professional instructor tool, not a default HTML form. Keep the visual system:

- theme-aware through VS Code color variables;
- free of native white form controls in dark themes;
- built from clear hierarchy, grouped cards and a single primary action;
- accessible with visible focus states, semantic labels and reduced-motion support;
- keeps the current slide note above optional demo controls; large demo runbooks must be collapsed until requested or until the configured checkpoint;
- tested for its structural and CSS contracts whenever the UI changes.

### Instructor note contract

Instructor notes are a quick speaking aid, not a second presentation. Each slide must have its own slide-specific note with no more than three content lines:

1. Focus — the exact topic of this slide;
2. Emphasize — one useful point taken from this slide;
3. Ask, Check or Demo — one action tied to this slide.

Do not add generic session context, repeated transitions or a generic Demo line to every slide. Demo is allowed only when the slide itself is a demo checkpoint. Generated notes must be checked for non-empty content, English-only text, line count and duplicate slide notes.

## i18n expectations

- Student presentation language is resolved from the manifest and must be tested for every language record.
- English and French student Markdown, PDFs, labs and quizzes remain separate resources.
- Instructor speaker notes are English-only, regardless of whether the student deck is English or French.
- A language change must not reuse the previous language's PDF, instructor deck, objective, lab or quiz.
- Course-visible localized titles and objectives must exist in both language records where the course is bilingual.
- Plugin chrome is currently English. Do not claim that the plugin UI is bilingual unless it is implemented and tested as such.

## Folder structure expectations

```text
src/core.js                 # pure manifest, coordinate and demo logic
src/extension.js            # VS Code activation, panels, terminal and webviews
media/course-presenter.svg  # Activity Bar icon
media/pdfjs/                # vendored runtime PDF.js modules and license
test/core.test.js           # core behavior
test/extension-assets.test.js
test/pdf-renderer.test.js
test/ui-harness.test.js     # focused mocked UI tests
test/course-ui-exhaustive.test.js
test/support/mock-vscode.js
test/support/extension-harness.js
test/fixtures/course/       # self-contained UI fixture
```

Keep runtime assets inside the extension. Do not make the installed plugin depend on the developer's `node_modules`, a CDN, a shell, or a checked-out course repository.

## How to build and install

```text
npm install
npm run test:all
npm run package
  code --install-extension vs-code-marp-presentation-0.4.1.vsix --force
```

The VSIX is a build artifact and is ignored by Git. Reload VS Code after replacing an installed build.

## How to extend

1. Read this file and the existing tests before changing behavior.
2. Add or update a pure core function when the behavior can be expressed without VS Code.
3. Add a mocked VS Code test for panel, command, layout, terminal or workspace behavior.
4. Add a DOM test for every user-facing webview event and host-message path.
5. Add course-matrix coverage for every affected language, unit, slide and demo phase.
6. Update the README and this skill file when the public workflow or contract changes.
7. Run `npm run package`, inspect the VSIX file list, install it, and report the exact test counts and commit.

Do not add a new feature by editing only the generated HTML and then relying on a screenshot review. The test harness must make the behavior repeatable for the next course and the next agent.
