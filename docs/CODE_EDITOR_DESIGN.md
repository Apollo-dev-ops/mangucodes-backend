# Unified Code Editor Design

Status: Phases 0-3 implemented (Phase 0 extraction, Phase 1 CodeMirror web, Phase 2 completion endpoint and client, Phase 3 commons view + deep link + word wrap).

## 1. Goal

One code editor component used everywhere code is written or read in ManguCodes:

- Practice problem code tab (`app/problem/[slug].tsx`)
- Personal snippets (`app/editor/[id].tsx`)
- Live room shared editor (`components/live/shared-workspace.tsx`)
- Code attached to Commons posts (`app/post/new.tsx` and post views)
- Anywhere else code appears

Today each place builds its own `TextInput` with line numbers and its own shortcuts. That duplicates work and makes features like completion and AI help hard to add once. This design replaces them with one shared component, `components/code-editor.tsx`, plus a small context layer.

The editor should feel like a light VS Code or Neovim: syntax colour, bracket matching, auto-indent, completion, and (where allowed) AI help. It must stay simple. No file tree, no terminal, no debugger, no LSP, no multi-file projects.

## 2. Contexts and what each one allows

The editor takes a `context` prop. The context decides which features are on.

| Context | Edit | Run/submit | AI assistance | Notes |
| --- | --- | --- | --- | --- |
| `practice` | yes | judge submit | no inline AI in editor | AI stays in the separate AiCoach panel |
| `snippet` | yes | sandboxed JS preview | yes | version history stays outside |
| `commons` | view + fork | no | yes (explain/fix) | read-only by default, "Open in editor" to edit |
| `live` | shared doc | no | hosts/editors only | audience is read-only |
| `free` | yes | no | yes | generic fallback |

Rule: AI assistance inside the editor is off in `practice`. In `practice`, the learner uses the coach panel after a judge result. This keeps practice honest.

## 3. Feature tiers

### Tier 1 - always, all platforms (native + web)

- Line numbers (gutter), synced scroll
- Monospace font (JetBrains Mono), theme colours from `useColors()`
- Tab indents 2 spaces; Shift+Tab outdents
- Enter auto-indents based on the current line
- Auto-close brackets, quotes and parentheses
- Undo/redo (platform default)
- Copy/paste, select all
- Read-only mode
- Language selector (passed in or internal)
- Min height, scroll, word wrap toggle
- Keyboard shortcuts: Ctrl/Cmd+S save (when `onSave` given), Ctrl/Cmd+Enter run (when `onRun` given)

### Tier 2 - web only, lazy loaded

- Syntax highlighting by language
- Bracket matching highlight
- Find and replace (Ctrl/Cmd+F)
- Code folding for functions/blocks (optional, off by default)
- Line wrap toggle persists per user (AsyncStorage)

Native keeps Tier 1 only. React Native text inputs cannot do real highlighting without a native module; adding one is out of scope for now.

### Tier 3 - AI assistance, context-gated (web first)

- Inline completion (ghost text). On by default in `snippet`, `commons`, `live` and `free`. Off in `practice` (AI stays in the post-submit coach). Toggle in the editor toolbar. CodeMirror themes follow the app light/dark theme.
- Completion calls a new lightweight endpoint that returns a short continuation, not a full solution. Reuses the existing assistant client.
- "Ask AI" button opens a side panel with actions: Explain, Debug, Optimise, Refactor. In `practice` this button is hidden; the AiCoach panel is used instead.
- Selection actions: explain selection, fix selection, add comment.

AI is always opt-in and clearly labelled. Code is sent to the AI provider only after the user turns it on. Never send secrets; reuse `sanitizeCode` and `containsInjection`.

### Tier 4 - execution (context-specific)

- `practice`: submit to judge (existing flow)
- `snippet`: sandboxed JS preview (existing iframe)
- `live`: none (shared document only)
- `commons`/`free`: none, but "Run in practice" link where a problem is linked

## 4. Component API

```ts
type EditorContext = "practice" | "snippet" | "commons" | "live" | "free";

type CodeEditorProps = {
  value: string;
  onChange?: (value: string) => void;
  language: string;
  onLanguageChange?: (language: string) => void;
  languages?: { value: string; label: string }[];
  readOnly?: boolean;
  context?: EditorContext;          // default "free"
  aiEnabled?: boolean;             // default derived from context
  onSave?: () => void;
  onRun?: () => void;
  runLabel?: string;
  height?: number;                 // fixed height; default auto with minHeight
  minHeight?: number;               // default 240
  showLineNumbers?: boolean;       // default true
  showToolbar?: boolean;           // default true
  toolbarExtra?: React.ReactNode;  // page-specific buttons
  testId?: string;
};
```

The component owns its internal text input, gutter, toolbar and (on web) the enhanced CodeMirror instance. It calls `onChange` with the full text. It does not own saving, running or version history; those stay in the screen.

## 5. File layout

- `components/code-editor.tsx` - the shared component (Tier 1 + Tier 2 web + Tier 3 gate)
- `components/code-editor/toolbar.tsx` - language picker, run, save, AI toggle, find
- `components/code-editor/gutter.tsx` - line numbers
- `lib/editor/completion.ts` - client for inline completion (Tier 3)
- `server/ai/inlineCompletion.ts` - server endpoint for ghost text
- Refactor existing screens to use `CodeEditor`:
  - `app/problem/[slug].tsx` code tab
  - `app/editor/[id].tsx`
  - `components/live/shared-workspace.tsx` editor tab
  - `app/post/new.tsx` snippet attach (view mode)

## 6. Implementation phases

### Phase 0 - extract (no new features)

Move the current `TextInput` + gutter + shortcuts into `CodeEditor`. Keep every existing behaviour. Refactor the three editor sites to use it. Result: one place to fix bugs, no behaviour change. Typecheck and build must pass.

### Phase 1 - web enhancement

Add CodeMirror 6 behind a dynamic `import()` on web only. Languages: JavaScript, TypeScript, Python, C++, Markdown to start. Native stays on `TextInput`. Feature-detect; if CodeMirror fails to load, fall back to Tier 1 silently. Add find/replace and bracket matching.

Library choice: CodeMirror 6. It is smaller than Monaco, works in a React Native web bundle, and supports the languages we need. Monaco is heavier and harder to bundle with Expo. Decision recorded; revisit if we need full IntelliSense.

### Phase 2 - AI assistance (context-gated)

- Add `aiEnabled` derived from context (false for `practice`).
- Add inline completion toggle (off by default, web only).
- Add `/api/editor/complete` endpoint using the existing assistant client, with `sanitizeCode` and injection checks.
- Add "Ask AI" side panel reusing AiCoach patterns, generalised to accept code + optional problem context.
- Add selection actions.

### Phase 3 - polish

- Persist wrap and AI toggle preferences per user.
- Live room: show remote cursors as coloured carets (optional, only if cheap).
- Commons: "Open in editor" deep link to `/editor/[id]` with prefilled code.

## 7. Accessibility

- Code region has `accessibilityLabel="Code editor"` and `accessibilityRole` appropriate.
- Gutter line numbers are `accessibilityElementsHidden`.
- All toolbar buttons are 44 px targets with labels.
- Keyboard shortcuts are listed in a help popover and in docs.
- Respect reduced motion: no animated typing effects.

## 8. Performance

- CodeMirror is lazy-loaded only on web; native never imports it.
- Inline completion is debounced (600 ms) and cancelled on new keystrokes.
- Live room autosave stays at 1200 ms; editor does not force faster saves.
- Large files (>5000 lines) disable highlighting and show a notice.

## 9. Testing

- Typecheck (`npx tsc --noEmit`) and web build (`npm run build:web`) after each phase.
- Manual: web desktop, web mobile, iOS dev build, Android dev build for Tier 1.
- No new automated tests required for Phase 0 (refactor). Add unit tests for `lib/editor/completion.ts` in Phase 2.

## 10. Resolved questions

1. Inline completion is on by default in all segments except `practice` (where it stays off; AI is post-submit via the coach).
2. CodeMirror themes follow the app light/dark theme.
3. Commons code is read-only inline; editing happens via "Open in editor" (deep link to `/editor/[id]` with prefilled code).
4. `practice` allows AI help only after a judge result, through the AiCoach panel, not inline in the editor.

## 11. What this design does not do

- No new backend tables in Phase 0 or 1.
- No change to the judge or submission flow.
- No change to LiveKit or room permissions.
- No credentials in code or replies.
