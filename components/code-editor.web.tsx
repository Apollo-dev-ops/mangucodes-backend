import React, { Suspense } from "react";
import { CodeEditor as BaseCodeEditor } from "./code-editor-base";
import type { CodeEditorProps, EditorContext } from "./code-editor-base";

const Enhanced = React.lazy(async () => {
  try {
    const mod = await import("./code-editor-codemirror.web");
    return { default: mod.CodeMirrorEditor };
  } catch (e) {
    return { default: BaseCodeEditor };
  }
});

export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<BaseCodeEditor {...props} />}>
      <Enhanced {...props} />
    </Suspense>
  );
}

export default CodeEditor;
export type { CodeEditorProps, EditorContext };