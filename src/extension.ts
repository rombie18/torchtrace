import * as vscode from "vscode";
import { captureTensorGraph, inferTensorExpression, loadPythonExportSnippet } from "./debugger";
import { TorchTraceViewProvider } from "./viewProvider";

let selectionRefreshTimer: NodeJS.Timeout | undefined;

function isPythonEditor(editor: vscode.TextEditor | undefined): editor is vscode.TextEditor {
  return Boolean(editor && editor.document.languageId === "python");
}

async function captureFromEditor(
  provider: TorchTraceViewProvider,
  editor: vscode.TextEditor | undefined,
  maxDepth: number,
  pythonExportSnippet: string
): Promise<void> {
  if (!isPythonEditor(editor)) {
    provider.setStatus("Open a Python file, then place the cursor on a tensor variable.");
    return;
  }

  const session = vscode.debug.activeDebugSession;
  if (!session) {
    provider.setStatus("Start a Python debug session before capturing a tensor graph.");
    return;
  }

  const expression = inferTensorExpression(editor);
  if (!expression) {
    provider.setStatus("No tensor-like identifier could be inferred from the selected line.");
    return;
  }

  try {
    provider.setStatus(`Capturing ${expression}...`);
    const graph = await captureTensorGraph(session, expression, maxDepth, pythonExportSnippet);
    provider.setGraph(graph);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    provider.setStatus(`Could not capture graph: ${message}`);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new TorchTraceViewProvider(context.extensionUri);
  const pythonExportSnippetPromise = loadPythonExportSnippet(context.extensionUri);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(TorchTraceViewProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  const captureCommand = vscode.commands.registerCommand("torchtrace.captureGraph", async () => {
    const config = vscode.workspace.getConfiguration("torchtrace");
    const maxDepth = config.get<number>("maxTraversalDepth", 64);
    const pythonExportSnippet = await pythonExportSnippetPromise;
    await captureFromEditor(provider, vscode.window.activeTextEditor, maxDepth, pythonExportSnippet);
  });

  const refreshCommand = vscode.commands.registerCommand("torchtrace.refreshGraph", async () => {
    const config = vscode.workspace.getConfiguration("torchtrace");
    const maxDepth = config.get<number>("maxTraversalDepth", 64);
    const pythonExportSnippet = await pythonExportSnippetPromise;
    await captureFromEditor(provider, vscode.window.activeTextEditor, maxDepth, pythonExportSnippet);
  });

  const clearCommand = vscode.commands.registerCommand("torchtrace.clearGraph", () => {
    provider.clearGraph();
  });

  const selectionListener = vscode.window.onDidChangeTextEditorSelection(async (event) => {
    const config = vscode.workspace.getConfiguration("torchtrace");
    if (!config.get<boolean>("autoRefreshOnSelection", true)) {
      return;
    }

    if (!event.textEditor || !isPythonEditor(event.textEditor)) {
      return;
    }

    if (selectionRefreshTimer) {
      clearTimeout(selectionRefreshTimer);
    }

    selectionRefreshTimer = setTimeout(() => {
      void (async () => {
        const pythonExportSnippet = await pythonExportSnippetPromise;
        await captureFromEditor(provider, event.textEditor, config.get<number>("maxTraversalDepth", 64), pythonExportSnippet);
      })();
    }, 250);
  });

  const debugListener = vscode.debug.onDidTerminateDebugSession(() => {
    provider.setStatus("Debug session ended. Capture a new tensor when another Python session is active.");
  });

  context.subscriptions.push(captureCommand, refreshCommand, clearCommand, selectionListener, debugListener);
}

export function deactivate(): void {}