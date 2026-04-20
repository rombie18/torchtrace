import * as vscode from "vscode";
import { toMermaid } from "./graph";
import { TensorGraphDocument } from "./types";

export class TorchTraceViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "torchtrace.graphView";

  private view?: vscode.WebviewView;
  private graph: TensorGraphDocument | undefined;
  private visibleScopes = new Set<string>();
  private status = "Select a Python tensor variable while debugging to render a graph.";

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri, vscode.Uri.joinPath(this.extensionUri, "media")],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage((message) => {
      if (message?.type === "ready") {
        this.postState();
      }

      if (message?.type === "setVisibleScopes" && Array.isArray(message.scopes)) {
        this.visibleScopes = new Set(message.scopes.filter((scope: unknown): scope is string => typeof scope === "string"));
        this.postState();
      }
    });

    this.postState();
  }

  setStatus(status: string): void {
    this.status = status;
    this.postState();
  }

  setGraph(graph: TensorGraphDocument | undefined): void {
    this.graph = graph;
    if (graph) {
      this.visibleScopes = new Set(this.collectScopes(graph));
      this.status = graph.status;
    }
    this.postState();
  }

  clearGraph(): void {
    this.graph = undefined;
    this.visibleScopes.clear();
    this.status = "Graph cleared.";
    this.postState();
  }

  private collectScopes(graph: TensorGraphDocument): string[] {
    const ordered = new Map<string, number>();
    for (const scope of graph.scopeChain ?? []) {
      if (!ordered.has(scope)) {
        ordered.set(scope, ordered.size);
      }
    }

    const fallback = graph.scopeLabel ?? "Current scope";
    for (const node of graph.nodes) {
      const scope = node.scope ?? fallback;
      if (!ordered.has(scope)) {
        ordered.set(scope, ordered.size);
      }
    }

    return [...ordered.keys()];
  }

  private postState(): void {
    const scopes = this.graph ? this.collectScopes(this.graph) : [];
    const selectedScopes = scopes.filter((scope) => this.visibleScopes.has(scope));
    this.view?.webview.postMessage({
      type: "render",
      graph: this.graph ? toMermaid(this.graph, { visibleScopes: this.visibleScopes }) : undefined,
      status: this.status,
      selectedExpression: this.graph?.selectedExpression,
      scopes,
      selectedScopes,
    });
  }

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "webview.js"));
    const cspSource = webview.cspSource;

    return /* html */ `<!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} https:; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource};" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>TorchTrace</title>
        </head>
        <body>
          <div id="app"></div>
          <script src="${scriptUri}"></script>
        </body>
      </html>`;
  }
}