import * as vscode from "vscode";
import { TensorGraphDocument } from "./types";
import * as path from "path";

const PYTHON_EXPORT_SCRIPT = "python/torchtrace_capture.py";

export async function loadPythonExportSnippet(extensionUri: vscode.Uri): Promise<string> {
  const scriptUri = vscode.Uri.joinPath(extensionUri, PYTHON_EXPORT_SCRIPT);
  const bytes = await vscode.workspace.fs.readFile(scriptUri);
  return Buffer.from(bytes).toString("utf8");
}

export function inferTensorExpression(editor: vscode.TextEditor | undefined): string | undefined {
  if (!editor || editor.document.languageId !== "python") {
    return undefined;
  }

  const selection = editor.selection;
  const selectedText = editor.document.getText(selection).trim();
  if (selectedText && /^[A-Za-z_][A-Za-z0-9_]*$/.test(selectedText)) {
    return selectedText;
  }

  const currentLine = editor.document.lineAt(selection.active.line).text;
  const assignmentMatch = currentLine.match(/^\s*(?:self\.)?([A-Za-z_][A-Za-z0-9_]*)\s*=.*$/);
  if (assignmentMatch) {
    return assignmentMatch[1];
  }

  const wordRange = editor.document.getWordRangeAtPosition(selection.active, /[A-Za-z_][A-Za-z0-9_]*/);
  const word = wordRange ? editor.document.getText(wordRange) : undefined;
  if (word) {
    return word;
  }

  return undefined;
}

type ResolvedFrameInfo = {
  frameId: number;
  frameName: string;
  scopeLabel: string;
  scopeChain: string[];
};

function formatScopeLabel(frameName: string, source?: { path?: string; name?: string }, line?: number): string {
  const location = source?.path ? path.basename(source.path) : source?.name;
  if (location && line !== undefined) {
    return `${frameName} • ${location}:${line}`;
  }

  if (location) {
    return `${frameName} • ${location}`;
  }

  return frameName;
}

function normalizeJsonPayload(raw: string): string {
  const trimmed = raw.trim();

  if (!trimmed) {
    return trimmed;
  }

  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1);
  }

  return trimmed;
}

function parseGraphPayload(raw: string): TensorGraphDocument {
  const direct = raw.trim();
  try {
    return JSON.parse(direct) as TensorGraphDocument;
  } catch {
    // Some adapters return Python string repr, e.g. '{"rootId":...}'
    const normalized = normalizeJsonPayload(direct);
    try {
      return JSON.parse(normalized) as TensorGraphDocument;
    } catch {
      const unescaped = normalized
        .replace(/\\n/g, "\n")
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, "\\");
      return JSON.parse(unescaped) as TensorGraphDocument;
    }
  }
}

async function resolveTopFrameInfo(session: vscode.DebugSession): Promise<ResolvedFrameInfo | undefined> {
  const activeStackItem = vscode.debug.activeStackItem;
  if (activeStackItem && activeStackItem.session.id === session.id) {
    const activeFrameId = "frameId" in activeStackItem ? activeStackItem.frameId : undefined;
    const threadFrameResponse = (await session.customRequest("stackTrace", {
      threadId: activeStackItem.threadId,
      startFrame: 0,
      levels: 20,
    })) as { stackFrames?: Array<{ id: number; name?: string; source?: { path?: string; name?: string }; line?: number }> };

    const matchingFrame = activeFrameId !== undefined ? threadFrameResponse.stackFrames?.find((frame) => frame.id === activeFrameId) : undefined;
    const chosenFrame = matchingFrame ?? threadFrameResponse.stackFrames?.[0];
    if (chosenFrame) {
      const scopeChain = (threadFrameResponse.stackFrames ?? []).map((frame) =>
        formatScopeLabel(frame.name ?? "frame", frame.source, frame.line)
      );
      return {
        frameId: chosenFrame.id,
        frameName: chosenFrame.name ?? "frame",
        scopeLabel: formatScopeLabel(chosenFrame.name ?? "frame", chosenFrame.source, chosenFrame.line),
        scopeChain,
      };
    }
  }

  const threadsResponse = (await session.customRequest("threads")) as { threads?: Array<{ id: number }> };
  const threads = threadsResponse.threads ?? [];
  for (const thread of threads) {
    const stackTraceResponse = (await session.customRequest("stackTrace", {
      threadId: thread.id,
      startFrame: 0,
      levels: 20,
    })) as { stackFrames?: Array<{ id: number; name?: string; source?: { path?: string; name?: string }; line?: number }> };

    const chosenFrame = stackTraceResponse.stackFrames?.[0];
    if (chosenFrame) {
      const scopeChain = (stackTraceResponse.stackFrames ?? []).map((frame) =>
        formatScopeLabel(frame.name ?? "frame", frame.source, frame.line)
      );
      return {
        frameId: chosenFrame.id,
        frameName: chosenFrame.name ?? "frame",
        scopeLabel: formatScopeLabel(chosenFrame.name ?? "frame", chosenFrame.source, chosenFrame.line),
        scopeChain,
      };
    }
  }

  return undefined;
}

export async function captureTensorGraph(
  session: vscode.DebugSession,
  expression: string,
  maxDepth: number,
  pythonSnippet: string
): Promise<TensorGraphDocument> {
  const frameInfo = await resolveTopFrameInfo(session);
  if (frameInfo === undefined) {
    throw new Error("No active stack frame was found in the debug session.");
  }

  const helper = pythonSnippet.replace("max_depth=64", `max_depth=${maxDepth}`);
  const evaluateExpression = `(
__import__("builtins").exec(${JSON.stringify(helper)}),
__import__("json").dumps(_torchtrace_capture(${expression}, locals(), ${JSON.stringify(frameInfo.scopeLabel)}, ${JSON.stringify(expression)}, __import__("inspect").currentframe()))
)[1]`;

  const response = (await session.customRequest("evaluate", {
    expression: evaluateExpression,
    frameId: frameInfo.frameId,
    context: "repl",
  })) as { result?: string };

  const payload = response.result?.trim();
  if (!payload) {
    throw new Error(`The debug adapter did not return a graph for ${expression}.`);
  }

  const graph = parseGraphPayload(payload);
  graph.selectedExpression = expression;
  graph.scopeLabel = frameInfo.scopeLabel;
  graph.scopeChain = graph.scopeChain ?? frameInfo.scopeChain;
  graph.status = `Captured ${expression} in ${frameInfo.scopeLabel}.`;
  return graph;
}