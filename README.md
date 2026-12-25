# Marp Presentation with Instructor Notes

This VS Code extension provides a reusable presenter workflow for database and technical courses:

- the student-facing view embeds a PDF generated from the English or French Marp deck;
- the instructor view shows English-only speaker notes from a separate instructor Marp deck;
- Previous, Next, the arrow keys and the space bar move both views to the same slide;
- the instructor notes are HTML comments, so they do not appear in the student PDF.
- a course manifest lets the instructor open a unit with a coordinate such as `INF1099:week-03:fr`;
- the instructor view explains the configured demo and can run its safe, argument-based steps.
- a Course Presenter icon appears in the VS Code Activity Bar and renders the current week's resources.

The extension does not generate PDFs. Generate the student PDF with Marp first, then select that PDF and the matching instructor Markdown file when the command opens the file pickers.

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

The extension supports `course:week`, `course:week-03`, and an optional language suffix such as `INF1099:week-03:fr`. It resolves the PDF, instructor deck and demo plan from the manifest, validates that paths remain inside the course root, shows the exact run steps, and runs commands without a shell. Python resolves to `python3` on macOS/Linux and `py -3` on Windows. A unit may set `"demo": null` when it has no live demonstration.

The manifest's `layout` object gives the extension the audience-first roots: `teacher/` for instructor-only content, `student/` for student-facing content including `student/pdf/`, and `tooling/` for portable demos and scripts. Resource paths remain explicit, so the extension can also support a course with different folder names by reading its `layout` values.

Open the Course Presenter icon in the Activity Bar, choose `Set course root`, select the cloned `courses` folder, and enter `INF1099:week-03:fr`. The sidebar shows the weekly objective and whether Presentation, Lab, Quiz and Demo are available. The Presentation button opens the synchronized PDF and English notes views. The Demo button starts the configured demo and shows its output.

The same flow is available from `Marp Presentation: Present Course Coordinate` in the Command Palette.

The current INF1099 course manifest is at `course.json` in the course repository.

## Development

Requirements: VS Code 1.85 or newer and Node.js 18 or newer. The extension has no runtime dependencies.

```text
npm test
npm run check
```

To run it from VS Code:

1. Open this repository in VS Code.
2. Press `F5` to start an Extension Development Host.
3. Run `Marp Presentation: Present Course Coordinate` from the Command Palette.
4. Select `course.json`, enter the coordinate, and choose English or French when needed.
5. Put the Student PDF webview on the projector or external display and keep Instructor Notes on the laptop display.

For direct file mode, use `Marp Presentation: Open Presenter` instead.

If the embedded PDF is blank in the VS Code webview, open the same PDF in the system PDF viewer and keep the Instructor Notes webview open. The notes controls still provide the slide sequence.

## Expected instructor Markdown

Each slide should contain an HTML comment like this after its visible content:

```markdown
<!--
Speaker notes (English only):
Explain the main point and ask students to connect it to the demonstration.
-->
```

The course repository contains generated instructor decks under `teacher/source/en/.../instructor/` and `teacher/source/fr/.../instructeur/`. Student decks remain under `student/source/en/` and `student/source/fr/`, and rendered student PDFs remain under `student/pdf/`; none contain speaker notes.
