# Course Presenter for VS Code

This VS Code extension provides a reusable presenter workflow for database and technical courses:

- the student-facing view embeds a PDF generated from the English or French Marp deck;
- the instructor view shows speaker notes in the selected language from a separate instructor Marp deck;
- Previous, Next, the arrow keys and the space bar move both views to the same slide;
- the instructor notes are HTML comments, so they do not appear in the student PDF.
- a course manifest lets the instructor select a week from a friendly course/week/language picker;
- the instructor view explains the configured demo, warns before its checkpoint slide, and can run its safe, argument-based lifecycle;
- a Course Presenter icon appears in the VS Code Activity Bar and renders the current week's resources.

Tool names on the setup slides link to installation guides. Click a linked name in the student pane, or focus it with Tab and press Enter. The presenter uses HTTPS links embedded in the student PDF. Private references stay in the notes pane.

The extension does not generate PDFs. Generate the student PDF with Marp first, then select that PDF and the matching instructor Markdown file when the command opens the file pickers.

## Open the course outline

Choose **Course Outline** or **Plan et outils** at the top of the week picker, select the language, click **Start class**, then **Present**. This orientation covers the schedule, grading and tools. It has no graded resources or live demo. In INF1099 present pages 1–15 in 20 minutes, then open Week 1. Pages 16–35 are optional diagrams. Each weekly PDF has its own illustrated appendix. Follow the page numbers in the notes.

Deep links accept `INF1099:week-00:fr` and `INF1099:0:en`. The command prompt suggests the orientation when present. Older manifests can still start at Week 1.

## Normal instructor flow

The coordinate syntax is a deep-link and automation interface, not the normal classroom UI. For a part-time instructor preparing a class:

1. Clone the `courses` repository and open it in VS Code.
2. Open the Course Presenter icon in the Activity Bar.
3. Choose **Choose cloned courses folder** and select the repository root.
4. Select the class week and presentation language, then choose **Start class**.
5. Review the objective and resource card. It explicitly marks Presentation, Lab, Assignment, Quiz and Demo as available or not applicable.
6. Choose **Present**. The student PDF and localized instructor notes open in the selected layout.
7. Use **Previous** and **Next** or the arrow keys in Instructor Notes. Space advances when focus is on the note. **Demo tools** sits below the current note. A bold reminder above your notes counts down from **Demo in 5 slides** to **Demo in 1 slide**. On arrival you see **Demo checkpoint**. The reminder follows your position when you move backward or skip ahead. Students never see it.
8. Open Demo tools on the diagram slide to prepare the selected example while students study the diagram.

Use **Space** to advance and **Backspace** to return with the PDF or instructor pane focused. Arrow keys and buttons stay available. Focused form controls and keyboard-activated controls retain their usual behavior. The instructor sees a goal and a teaching point, or a **question** followed by an *answer*. Use whole-line Markdown emphasis inside the private Marp comment.

## Working with a demonstration

The sidebar shows the number of demos. **Present** opens the slides. In Instructor Notes, expand **Demo tools** and check the selected title. You can pick another demo before its checkpoint. The student slide shows the commands and the next slide illustrates the data flow.

- **Export demo ZIP** saves the selected student files to Downloads and reveals the archive. A second export creates a numbered copy. Share that single ZIP. Each INF1099 ZIP contains both language guides.
- **Open demo in VS Code** adds the selected folder to the current workspace and reveals it in Explorer. Opening another demo replaces the folder added by the presenter during this session. Existing user folders stay open.
- **Open terminal** starts in that demo’s folder. Inspect `lesson.py` and its SQL if present. The notes list the commands, files, expected result and troubleshooting guidance.

### Run the same example as the students

Extract one ZIP and open a terminal in the extracted directory. Use Docker with Compose and Python 3.10 or newer. On Windows replace `python3` with `py -3`. The presenter buttons run the same five steps in a visible terminal.

| Button | Command | What to check |
| --- | --- | --- |
| Prepare | `python3 demo.py prepare` | Docker, configuration and ports are checked before the required services start. |
| Run demo | `python3 demo.py run` | Compare the output with the expected result. |
| Verify demo | `python3 demo.py verify` | Confirm that the run succeeded on the current services. |
| Stop | `python3 demo.py stop` | Keep the containers and data for later. |
| Clean up | `python3 demo.py cleanup` | Delete this demo’s containers, network and disposable volumes. |

Stop the current demo before switching to another that needs the same port. If a port is busy, check which service owns it. Cleanup leaves other projects alone. Keep any work you need outside the disposable database. For SQL demos with an editor step, the instructor’s Prepare action also opens DBeaver. Students can run the ZIP without DBeaver or the course repository.

### Screen layout

VS Code extensions cannot reliably discover how many physical displays are attached to the operating system. Course Presenter therefore remembers an explicit layout choice in the sidebar:

- **Two screens — presentation / notes** arranges the student presentation and instructor notes in two editor groups. Move the Student PDF group to the projector or second display if needed.
- **One screen — presentation above notes** changes VS Code to a two-row editor layout, with the student presentation in the top group and instructor notes below it.

This choice is part of the class setup, so it does not need to be reselected every time.

## Course-coordinate mode

Add a `course.json` file at the root of a course repository. The manifest separates reusable metadata from file names:

```json
{
  "schemaVersion": 1,
  "course": { "id": "INF1099", "title": "Database Administration" },
  "layout": { "teacher": "teacher", "student": "student", "tooling": "tooling" },
  "units": {
    "week-03": {
      "title": { "en": "Users, roles and permissions", "fr": "Utilisateurs, rôles et permissions" },
      "presentation": {
        "en": { "studentPdf": "student/pdf/en/week_03/student.pdf", "studentMarkdown": "student/source/en/week_03/student.md", "instructorMarkdown": "teacher/source/en/week_03/instructor.md" },
        "fr": { "studentPdf": "student/pdf/fr/week_03/student.pdf", "studentMarkdown": "student/source/fr/week_03/student.md", "instructorMarkdown": "teacher/source/fr/week_03/instructor.md" }
      },
      "demos": []
    }
  }
}
```

The extension supports `course:week`, `course:week-03`, and an optional language suffix such as `INF1099:week-03:fr`. It resolves the PDF, instructor deck and demo plan from the manifest, validates that paths remain inside the course root, shows the exact run steps, and runs commands without a shell. Python resolves to `python3` on macOS/Linux and `py -3` on Windows. A unit may set `"demo": null` when it has no live demonstration. Coordinates remain useful for command-palette shortcuts, documentation and future automation, but instructors do not need to type one to start a class.

The manifest's `layout` object gives the extension the audience-first roots: `teacher/` for instructor-only content, `student/` for student-facing content including `student/pdf/`, and `tooling/` for portable demos and scripts. Resource paths remain explicit, so the extension can also support a course with different folder names by reading its `layout` values.

Open the Course Presenter icon in the Activity Bar and use the week picker described above. The sidebar shows the weekly objective and whether Presentation, Lab, Quiz and Demo are available. The Presentation button opens the synchronized PDF and localized notes views. The sidebar reports the demo count. Choose a demo in Instructor Notes.

The same flow is available from `Marp Presentation: Present Course Coordinate` in the Command Palette.

The current INF1099 course manifest is at `course.json` in the course repository.

## Demo manifest contract

Each unit declares a `demos` array. Use `[]` for a unit without demos. See `INF1099/course.json`, `units.week-01.demos` for three complete examples.

- Give each demo a unique `id`, `managedProject`, one-based `triggerSlide`, `services` and `tools`. Localize the title, description, expected result and troubleshooting text in `translations.fr`.
- Set `folder` to a dedicated course-relative directory such as `student/demos/week-01/01-connection`. List each student file relative to that directory in `files`. Exclude teacher material, secrets, symlinks, caches and generated run receipts.
- `sourceFiles` paths are course-relative. `phases` contains `prepare`, `run`, `verify`, `stop` and `cleanup`. Each phase holds an array of labeled commands. Student commands execute in `folder`. Mark optional instructor helpers with `instructor: true` to execute from the course root and keep them outside the ZIP.
- Match the slide commands to the student steps. For example, use this entry in `phases` for Run.

~~~json
"run": [{"label": "run", "command": {"runtime": "python", "script": "demo.py", "arguments": ["run"]}}]
~~~

## Slide and appendix counters

Set `liveSlides` to the last live PDF page of each unit. The counter and progress bar reach the live total there. Next and Space continue into a separately counted appendix, with the absolute PDF page shown for lookup. Previous and Backspace return across the same boundary. The notes, diagrams and events always follow the absolute page. Direct files and manifests without a valid boundary use the entire PDF.

## Instructor event countdowns

The presenter automatically uses the unit's `demos[].triggerSlide`. For breaks, quizzes, workshops or manual demonstrations, add an optional `events` list beside `demo` in the same week in `course.json`.

```json
{
  "events": [
    { "label": "Break", "triggerSlide": 14 },
    { "label": "Workshop", "triggerSlide": 16 }
  ]
}
```

Count the cover as slide 1. Use short English labels shared by both language decks. Each event appears five slides ahead, stays visible through its slide and clears on the next slide. Nearby reminders share a line in chronological order. Only the configured demo opens demo tools. An event does not run commands or start a quiz. Leave activities without a fixed slide off the list. Reopen the week after editing the manifest.

## Development

Requirements: VS Code 1.85 or newer and Node.js 18 or newer. The extension has no runtime dependencies.

```text
npm test
npm run test:ui
npm run check
npm run test:all
npm run package
```

`npm run package` runs `test:all` first. The full suite needs the sibling checkout `../courses/INF1099` and Google Chrome. Set `CHROME_PATH` to use a different Chromium executable. The installed extension runs offline without these development dependencies.

- `npm run test:ui` checks navigation and panel placement with a mock VS Code host. The full suite also checks each demo phase with mocked processes.
- `npm run test:browser` paints the student PDFs using the bundled PDF.js worker in Chrome. It checks visible notes, slide changes, the first slide's orientation, resize during rendering, rapid navigation and failed loads.
- After packaging, run `npm run test:vscode` on macOS. The test installs the VSIX in a temporary profile, supplies the course folder, uses the real sidebar to present Week 1, and saves screenshots. It uses the standard VS Code installation in Applications. The two-screen check uses separate editor groups on the same display.
- Run `npm run test:vscode -- --all` to switch weeks through the installed sidebar and check all slides, notes, demo warnings and panel positions for both languages and both layouts.

To run it from VS Code:

1. Open this repository in VS Code.
2. Press `F5` to start an Extension Development Host.
3. Open the Course Presenter icon and use the week picker, or run `Marp Presentation: Present Course Coordinate` from the Command Palette for a deep link.
4. Put the Student PDF webview on the projector or external display and keep Instructor Notes on the laptop display.

For direct file mode, use `Marp Presentation: Open Presenter` instead.

If the embedded PDF is blank in the VS Code webview, open the same PDF in the system PDF viewer and keep the Instructor Notes webview open. The notes controls still provide the slide sequence.

## Expected instructor Markdown

Each slide should contain an HTML comment like this after its visible content:

```markdown
<!--
Speaker notes (en):
Identify the active database and login.
Run SELECT current_database(), current_user.
Do both values match the connection?

Sources:
[DBeaver · SQL editor](https://dbeaver.com/docs/dbeaver/SQL-Editor/)
-->
```

The course repository contains generated instructor decks under `teacher/source/en/.../instructor/` and `teacher/source/fr/.../instructeur/`. Student decks remain under `student/source/en/` and `student/source/fr/`, and rendered student PDFs remain under `student/pdf/`; none contain speaker notes.

French decks use `Speaker notes (fr):`. Older `Speaker notes (English only):` comments still work. **Sources** opens the current slide’s private HTTPS references and automatically closes on navigation. Student PDFs never receive the instructor Markdown.

## INF1099 classroom launch

Check Week 1 slides 18, 30 and 36 for connection, constraints and indexing. Week 4 has monitoring and recovery on slides 15 and 22. Each other teaching week has one demo. The outline has none. Week 14 uses page 11 for the demo and ends live teaching on page 17.

Run `npm run test:vscode -- --packages` to exercise folder switching, export and terminal access in a disposable workspace.

## Live classroom release test

Run `npm run test:vscode -- --live-all` in the plugin repository on macOS with Docker, DBeaver, Python 3.10+ and the current packaged VSIX. This opens an isolated VS Code profile, installs the VSIX and selects each demo checkpoint. The default is English on one screen. It exports through the UI, presses Prepare, Run, Verify, Stop and Clean up, then checks Compose resources and terminal receipts. Do not reuse a running test project. To repeat one demo, append its ID, for example `week-04-restore`.

In the printed test profile, `exports` holds copies of the actual ZIPs from Downloads. Keep the per-phase logs and verification screenshots. Check the SQL editor file against the selected demo and the database port against the published port. Close only the test DBeaver workspaces when finished.

For the student pass, set `INF1099_EXPORTED_ZIPS` to this exports directory and run `python3 -Bu tooling/scripts/rehearse_packages.py` from INF1099. Set `INF1099_STUDENT_PORTS=1` in a clean environment to use the exact student ports and project names. The runner refuses existing project resources, including saved volumes. It verifies archive contents, extracts to a fresh directory, checks expected rejections before Run and after Stop, runs twice and checks cleanup. Never substitute a second build of the ZIP for this test. Report UI and standalone results separately from mocks and layout checks.

### Live language and display checks

Set `PRESENTER_LANGUAGE` to `en` or `fr` and `PRESENTER_LAYOUT` to `one-screen` or `two-screen` before running `npm run test:vscode -- --live-all`. Run one combination at a time. The four combinations use the same isolated Docker ports. Keep the results for each run in its own test profile.

For a dual-screen class, select **Two screens** and present. If the PDF is beside the notes, use **Move Editor into New Window** on the Student PDF tab and move that window to the second display. Check that only the PDF is visible there. Keep the notes and terminal on the instructor display.

The macOS dual-display test requires two extended displays and permission to position the test window through System Events. The test host uses the VS Code command for detaching the student editor. It moves only the test instance's Student PDF window. Check both screen rectangles, slide number and absence of private controls after every action. Retain the display logs and both Verify screenshots. The side-by-side editor test alone cannot establish display separation.

For each checkpoint, check translated controls, matching teacher notes, expected results, troubleshooting, the exported file list, DBeaver where applicable and the five Docker actions. Compare ZIP contents across all four combinations. Distinguish language-specific teaching material from shell output and the English VS Code interface.
