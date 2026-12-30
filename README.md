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

## Open Course 0

Choose **Course 0** or **Cours 0** at the top of the week picker, select the language, click **Start class**, then **Present**. This orientation covers the schedule, grading and tools. It has no graded resources or live demo. In INF1099 the first eleven slides introduce the term. Use slides 12–31 as a visual reference when teaching each tool.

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
8. At the checkpoint, pause and use the demo controls. **Prepare environment** opens a visible integrated terminal and runs the managed setup while the student PDF shows the diagram on the preceding page.

Use **Space** to advance and **Backspace** to return with the PDF or instructor pane focused. Arrow keys and buttons stay available. Focused form controls and keyboard-activated controls retain their usual behavior. The instructor sees a goal and a teaching point, or a **question** followed by an *answer*. Use whole-line Markdown emphasis inside the private Marp comment.

A week can declare a `demos` array. Give each object a unique ID, a one-based trigger, service names, files and six phases. The presenter selects the matching demo on its preview page. Use the selector to rehearse any demo at any time. Switching slides never runs code. Legacy single-demo courses still work.


- **Preflight** checks Docker Desktop, the daemon, Compose configuration and required host ports.
- **Prepare environment** recycles the course's managed Compose projects, starts services, waits for readiness, applies migrations and seeds synthetic data.
- **Run demo** executes the short classroom example.
- **Verify demo** checks that the services are still healthy.
- **Stop** stops the selected services while keeping the containers.
- **Clean up** stops only the managed projects and preserves their named volumes.

If Docker is not installed or the daemon is not running, the terminal and VS Code error message say what to fix. If a required port is occupied by an unrelated process, the setup stops before changing anything and names the conflicting port. The plugin never runs manifest commands through a shell and never stops arbitrary Docker containers.

The notes view includes the demo description, requirements, source files, the exact commands and a localized talk track for the time while containers start. The instructor remains in control of the explanation; the extension keeps the delivery sequence and demo state visible.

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
      "demo": {
        "description": "Show identity and database authorization.",
        "requirements": ["Docker Desktop", "Python 3"],
        "steps": [
          { "label": "Bootstrap", "command": { "runtime": "python", "script": "tooling/bootstrap.py" } },
          { "label": "Showcase", "command": { "runtime": "python", "script": "tooling/demo.py" } }
        ]
      }
    }
  }
}
```

The extension supports `course:week`, `course:week-03`, and an optional language suffix such as `INF1099:week-03:fr`. It resolves the PDF, instructor deck and demo plan from the manifest, validates that paths remain inside the course root, shows the exact run steps, and runs commands without a shell. Python resolves to `python3` on macOS/Linux and `py -3` on Windows. A unit may set `"demo": null` when it has no live demonstration. Coordinates remain useful for command-palette shortcuts, documentation and future automation, but instructors do not need to type one to start a class.

The manifest's `layout` object gives the extension the audience-first roots: `teacher/` for instructor-only content, `student/` for student-facing content including `student/pdf/`, and `tooling/` for portable demos and scripts. Resource paths remain explicit, so the extension can also support a course with different folder names by reading its `layout` values.

Open the Course Presenter icon in the Activity Bar and use the week picker described above. The sidebar shows the weekly objective and whether Presentation, Lab, Quiz and Demo are available. The Presentation button opens the synchronized PDF and localized notes views. The Demo button starts the presentation and the prepare phase in the visible Course demo terminal.

The same flow is available from `Marp Presentation: Present Course Coordinate` in the Command Palette.

The current INF1099 course manifest is at `course.json` in the course repository.

## Demo manifest contract

Put each entry in the unit’s `demos` array. For example, the first PostgreSQL lesson can run the following six phases without an external editor.

```json
{
  "id": "week-01",
  "services": ["postgres"],
  "tools": [],
  "title": "Classroom database environment",
  "description": "Start the local services used in this week's discussion.",
  "requirements": ["Docker Desktop", "Python 3"],
  "triggerSlide": 15,
  "durationMinutes": 15,
  "managedProject": "inf1099-classroom-week-01",
  "sourceFiles": { "sql": "tooling/demos/week-01.sql", "demo": "tooling/demos/week-01/demo.py", "setup": "tooling/bootstrap.py", "compose": "tooling/docker-compose.yml" },
  "entryPoint": "connections",
  "talkTrack": ["Explain the architecture while the services become ready."],
  "phases": {
    "preflight": [{ "label": "Check prerequisites", "command": { "runtime": "python", "script": "tooling/bootstrap.py", "arguments": ["preflight", "--demo", "week-01"] } }],
    "prepare": [{ "label": "Start the environment", "command": { "runtime": "python", "script": "tooling/bootstrap.py", "arguments": ["prepare", "--demo", "week-01"] } }],
    "run": [{ "label": "Run the classroom example", "command": { "runtime": "python", "script": "tooling/bootstrap.py", "arguments": ["run", "--demo", "week-01"] } }],
    "verify": [{ "label": "Verify services", "command": { "runtime": "python", "script": "tooling/bootstrap.py", "arguments": ["verify", "--demo", "week-01"] } }],
    "stop": [{ "label": "Stop services", "command": { "runtime": "python", "script": "tooling/bootstrap.py", "arguments": ["stop", "--demo", "week-01"] } }],
    "cleanup": [{ "label": "Remove managed containers", "command": { "runtime": "python", "script": "tooling/bootstrap.py", "arguments": ["cleanup", "--demo", "week-01"] } }]
  }
}
```

The one-based `triggerSlide` points to the demo. Put the rendered Mermaid diagram immediately before that page in each student PDF. The presenter displays the PDF directly. Keep execution controls private.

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

Choose a week and **Start demo**. From an open presentation use **Demo tools → Prepare and open DBeaver**. Leave Docker running and install DBeaver Desktop and Python 3 before class. The integrated terminal runs each manifest command in sequence. Wait for **READY** and **PREPARE complete**. A failed command stops the sequence and leaves its output visible.

Use **Execute SQL Script** in the selected PostgreSQL tab when ready. Weekly scripts are opened without being executed. MongoDB-only and monitoring demos skip DBeaver. **Run demo** runs the native checks, including MongoDB, in the terminal. **Present** alone opens the slides and notes. Set `demo.translations.fr` with `title`, `description` and `talkTrack` to localize the demo without changing any commands. Other courses can add their own editor launcher after database readiness in `demo.phases.prepare`.

### Inspect the demo

Expand **Demo tools**. **Open SQL** opens the weekly file in the instructor editor group. **Open demo code** jumps to the Python function called by Run demo. **Show code folder** reveals the Python script in the system file manager. **Show SQL folder** under the commands section reveals the weekly SQL file. **Commands and setup files** shows each command before execution and opens configuration and startup scripts. The source controls use manifest paths within the course root. Return to Instructor Notes to continue.

INF1099 uses a separate project per demo and reserves separate review ports. **Clean up** checks the classroom and rehearsal projects, preserves volumes and reports any remaining container or port conflict. The optional macOS test `npm run test:vscode -- --live-demo` opens source tabs, clicks Prepare in an isolated VS Code profile and checks the terminal, editor and cleanup. Close the resulting test DBeaver window.
