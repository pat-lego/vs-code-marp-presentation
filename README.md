# Marp Presentation with Instructor Notes

This VS Code extension provides a small presenter workflow for INF1099:

- the student-facing view embeds a PDF generated from the English or French Marp deck;
- the instructor view shows English-only speaker notes from a separate instructor Marp deck;
- Previous, Next, the arrow keys and the space bar move both views to the same slide;
- the instructor notes are HTML comments, so they do not appear in the student PDF.

The extension does not generate PDFs. Generate the student PDF with Marp first, then select that PDF and the matching instructor Markdown file when the command opens the file pickers.

## Development

Requirements: VS Code 1.85 or newer and Node.js 18 or newer. The extension has no runtime dependencies.

```text
npm test
npm run check
```

To run it from VS Code:

1. Open this repository in VS Code.
2. Press `F5` to start an Extension Development Host.
3. Run `Marp Presentation: Open Presenter` from the Command Palette.
4. Select the student PDF, then the matching instructor Markdown deck.
5. Put the Student PDF webview on the projector or external display and keep Instructor Notes on the laptop display.

If the embedded PDF is blank in the VS Code webview, open the same PDF in the system PDF viewer and keep the Instructor Notes webview open. The notes controls still provide the slide sequence.

## Expected instructor Markdown

Each slide should contain an HTML comment like this after its visible content:

```markdown
<!--
Speaker notes (English only):
Explain the main point and ask students to connect it to the demonstration.
-->
```

The course repository contains generated instructor decks under each weekly `instructor` or `instructeur` folder. Student decks remain separate and contain no speaker notes.
