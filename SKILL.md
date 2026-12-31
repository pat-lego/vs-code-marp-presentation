# Course Presenter Engineering Skill

This file is the permanent engineering contract for the VS Code Course Presenter extension. Any agent or developer modifying this repository must follow it. Passing a few unit tests is not sufficient evidence for a presentation feature.

## Course outline and evidence

Exercise the orientation as the first unit in every language and layout. Check the localized manifest title (Course Outline or Plan et outils for INF1099), zero-valued coordinates, empty activity list, absence of demo controls and countdowns, and the transition back to Week 1. Preserve Week 1 for older courses. Verify both light and dark covers with rendered pixel checks. A blank canvas fails regardless of theme. Keep week-00 as the internal coordinate. Verify the picker, header and tab agree. Exercise all appendix pages in each PDF even after liveSlides, check page references in both views and ensure optional material never produces phantom events. The last live page and final PDF page can differ. Use liveSlides for the live counter and bar. Test 100% on the last live slide, then the localized appendix count, absolute PDF page and separate progress in both directions. Keep absolute indices for navigation, cues, diagrams and activities. Retain full-document behavior for older manifests.

Run the course answer review before accepting changes to localized content. Match actual visible inputs, table and field names, ports and answer units against the lecturer's notes. Retain the literal SQL identifiers across translations. Check each illustrated tool and its student link in the PDF. Exclude private answers from all student surfaces.

Check one teaching part per learning objective in every teaching week and language. Confirm the numbered agenda and two-bullet previews agree, including Week 2’s four parts. The exported PDF owns the bottom-left part number and short title, and the bottom-right page number. Verify both remain visible in both layouts. Keep covers and appendices outside the part sequence. After repagination, verify cue alignment, absolute demo and event triggers and live versus appendix counts.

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
- Run the generated student webview in Chrome with the bundled PDF.js, explicit worker URL, real PDF bytes and actual canvas. Inspect pixels for upright orientation and complete coverage against a separately rendered reference. Interrupt the first paint at 2× scale, resize repeatedly and advance rapidly. Only the latest complete page may replace the visible canvas. Check that loading, error and successful display are mutually exclusive. A stubbed renderer or a page count cannot verify the displayed slide.
- Exercise the packaged VSIX in an isolated VS Code profile. Open Week 1 through the sidebar and inspect both screenshots for complete, centered pages after rapid navigation. Switch weeks without closing VS Code. Verify the actual panel positions after each switch, since closing both old panels first can collapse a group. Record which layouts and devices were exercised.
- Demo behavior: mock the child-process boundary and exercise every configured demo phase: `prepare`, `run`, `verify`, `stop` and `cleanup`. Assert command routing, terminal status, output and failures without starting real Docker services in UI tests.
- Packaging: inspect the VSIX contents and ensure all runtime assets, including `media/pdfjs/`, are included. The package command must run the complete test gate first.

### Course matrix requirement

For every course supported by the extension, exhaustive UI coverage must iterate from its `course.json`; never hard-code only the current week. For every unit with a presentation, test:

- every supported presentation language;
- one-screen and two-screen layouts;
- every slide forward and backward;
- student PDF page count versus instructor slide count;
- presentation, lab, quiz and demo availability as declared by the manifest.

For every unit with a demo, test every phase in every supported language and screen layout. The current INF1099 run is the reference level: 60 presentation sessions, 2,256 slide states, 68 demo sessions and 340 mocked demo phases.

### Commands

Run these from the repository root:

```text
npm run test:ui       # focused mocked VS Code and DOM tests
npm run test:browser  # Chrome or CHROME_PATH and ../courses/INF1099
npm test              # complete Node test suite
npm run check         # source and bundled PDF.js syntax checks
npm run test:all      # check plus complete test suite
npm run package      # test:all, then build the VSIX
npm run test:vscode  # installed VSIX, isolated macOS profile
npm run test:vscode -- --all  # all INF1099 pages and week changes in VS Code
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
- bold instructor-only countdowns for demo.triggerSlide and unit.events, including weeks without managed demos;
- visible demo lifecycle controls and a named VS Code terminal;
- Docker/Compose/port preflight errors and managed demo cleanup;
- student PDF diagrams, instructor source actions and localized talk track;
- portable coordinate deep links for automation and command-palette use.

Every item in this list needs a regression test when changed.

### Visual design contract

The sidebar is a professional instructor tool, not a default HTML form. Keep the visual system:

- theme-aware through VS Code color variables;
- free of native white form controls in dark themes;
- built from clear hierarchy, grouped cards and a single primary action;
- accessible with visible focus states, semantic labels and reduced-motion support;
- keep navigation fixed above the current note and verify both fit at 1096 × 240 CSS pixels. Keep demo details below the note and collapsed until requested or at the checkpoint. Show bold 5, 4, 3, 2, 1 reminders above the note. Mark the event on arrival and clear it afterward. Test overlaps, backward navigation, jumps, weeks without demos and student isolation.
- tested for its structural and CSS contracts whenever the UI changes.

### Instructor note contract

Show the exact Marp note authored for the selected teaching language. Lead with the goal and a concrete teaching point or a bold question and italic answer on separate lines. Render only whole-line Markdown with safe DOM nodes. Check each answer against the student scenario. Render reminders separately above the note. Keep navigation fixed and demo tools below the note.

Do not add generic session context, repeated transitions or a generic Demo line to every slide. Demo is allowed only when the slide itself is a demo checkpoint. Generated notes must be checked for non-empty content, the correct teaching language, line count and duplicate slide notes.

## i18n expectations

- Student presentation language is resolved from the manifest and must be tested for every language record.
- English and French student Markdown, PDFs, labs and quizzes remain separate resources.
- Speaker notes, navigation and built-in event warnings follow the deck language. Read legacy English-only comments for older courses.
- A language change must not reuse the previous language's PDF, instructor deck, objective, lab or quiz.
- Course-visible localized titles and objectives must exist in both language records where the course is bilingual.
- The sidebar and some demo controls remain English. Do not claim that the plugin UI is bilingual unless it is implemented and tested as such.

## Folder structure expectations

```text
src/core.js                 # pure manifest, coordinate and demo logic
src/extension.js            # VS Code activation, panels, terminal and webviews
src/student-renderer.js     # student webview rendering and cancellation
scripts/vscode-smoke.js     # installed extension test
test/browser-renderer.test.js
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
npm run test:vscode
code --install-extension vs-code-marp-presentation-0.10.0.vsix --force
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

## Live rehearsal

Verify separate localized note text and HTTPS source actions for every slide in both layouts. Check that the instructor can expand citations, that navigation resets the list, and that the student view receives neither notes nor links. Treat slide cues and sources as text. Only the host may resolve validated reference IDs.

Test sequential preparation success and failure, including delays before the terminal opens. Verify that a failed bootstrap blocks the editor, a failed editor never yields completion and switching weeks cannot carry a pending phase to the next week. Run `npm run test:vscode -- --all` against the packaged VSIX. With the INF1099 lab ports available, use `npm run test:vscode -- --live-demo` for a separate review Compose project and a real DBeaver window. Inspect the visible terminal, READY line and active database. Clean up that review project and close only its editor.

For every demo, verify the preceding student PDF page contains visible diagram nodes in both languages and layouts. Do not draw static diagram labels as controls in notes. Exercise source, SQL, configuration and OS reveal actions, and verify that code opens in the instructor group. Test both stale review containers and unrelated port conflicts. Rehearsals must use separate host ports, clean up even after a failed assertion, and leave an active classroom untouched. Require zero containers and a successful port check before claiming cleanup.

## Classroom regression checks

Verify Space and Backspace from both webviews in installed VS Code, after clicking buttons and at slide boundaries. Protect editable controls, modified shortcuts and key repeats. Test every item in a unit’s demos array, its localized preview, checkpoint, selector, commands, status and sources. Keep single-demo compatibility. Stop preserves containers and cleanup removes them. Verify the active assignment and quiz resolve to that week and language. Hide SQL actions for lessons without SQL.

Check the student PDF link targets at both screen sizes. Check real pointer hits and keyboard focus, clear links on navigation and render errors, and allow only HTTPS links from student pages. Check the next diagram has no leftover controls. Confirm the independent PDF page count after every Marp rebuild.

## Selected demo release checks

Keep every demo in its own `student/demos/week-NN/<demo>` directory with a complete, documented five-step workflow. Give every student Python function a docstring, keep each Python file at most 100 lines and make each archive runnable outside the checkout. Show all five commands, the expected result and troubleshooting advice in both languages. Put the student diagram directly before each checkpoint.

Test the sidebar counts for zero, one and multiple demos. Exercise the selector, file list, commands, results, error guidance and terminal directory for each demo. In an installed VSIX, switch through the three Week 1 folders in an existing workspace. Verify the presenter replaces only its own demo root, reveals it and keeps the PDF and notes open. Use `npm run test:vscode -- --packages` in the plugin repository.

Export every demo, compare its ZIP contents with the student allowlist and reject traversal, links and overwrites. Rehearse extracted packages from INF1099 with `python3 -Bu tooling/scripts/rehearse_packages.py`. Set `INF1099_EXPORTED_ZIPS` to a directory of presenter ZIPs to check exact file contents. Verify before Run must fail. Run and verify twice. Stop must preserve data and make verification fail. Clean up must remove only that demo’s disposable services and volumes. Use isolated test projects and ports.

## Live classroom release test

Run `npm run test:vscode -- --live-all` in the plugin repository on macOS with Docker, DBeaver, Python 3.10+ and the current packaged VSIX. This opens an isolated VS Code profile, installs the VSIX and selects each demo checkpoint. The default is English on one screen. It exports through the UI, presses Prepare, Run, Verify, Stop and Clean up, then checks Compose resources and terminal receipts. Do not reuse a running test project. To repeat one demo, append its ID, for example `week-04-restore`.

In the printed test profile, `exports` holds copies of the actual ZIPs from Downloads. Keep the per-phase logs and verification screenshots. Check the SQL editor file against the selected demo and the database port against the published port. Close only the test DBeaver workspaces when finished.

For the student pass, set `INF1099_EXPORTED_ZIPS` to this exports directory and run `python3 -Bu tooling/scripts/rehearse_packages.py` from INF1099. Set `INF1099_STUDENT_PORTS=1` in a clean environment to use the exact student ports and project names. The runner refuses existing project resources, including saved volumes. It verifies archive contents, extracts to a fresh directory, checks expected rejections before Run and after Stop, runs twice and checks cleanup. Never substitute a second build of the ZIP for this test. Report UI and standalone results separately from mocks and layout checks.

### Live language and display checks

Set `PRESENTER_LANGUAGE` to `en` or `fr` and `PRESENTER_LAYOUT` to `one-screen` or `two-screen` before running `npm run test:vscode -- --live-all`. Run one combination at a time. The four combinations use the same isolated Docker ports. Keep the results for each run in its own test profile.

For a dual-screen class, select **Two screens** and present. If the PDF is beside the notes, use **Move Editor into New Window** on the Student PDF tab and move that window to the second display. Check that only the PDF is visible there. Keep the notes and terminal on the instructor display.

The macOS dual-display test requires two extended displays and permission to position the test window through System Events. The test host uses the VS Code command for detaching the student editor. It moves only the test instance's Student PDF window. Check both screen rectangles, slide number and absence of private controls after every action. Retain the display logs and both Verify screenshots. The side-by-side editor test alone cannot establish display separation.

For each checkpoint, check translated controls, matching teacher notes, expected results, troubleshooting, the exported file list, DBeaver where applicable and the five Docker actions. Compare ZIP contents across all four combinations. Distinguish language-specific teaching material from shell output and the English VS Code interface.
