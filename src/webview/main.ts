import mermaid from "mermaid";

type ViewMessage = {
  type: "render";
  graph?: string;
  status?: string;
  selectedExpression?: string;
  scopes?: string[];
  selectedScopes?: string[];
};

declare const acquireVsCodeApi: () => { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();
const app = document.getElementById("app");

if (!app) {
  throw new Error("TorchTrace webview root element was not found.");
}

mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  theme: "dark",
  fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  flowchart: {
    defaultRenderer: "elk",
  },
});

app.innerHTML = `
  <section class="shell">
    <header class="hero">
      <p class="eyebrow">TorchTrace</p>
      <h1>PyTorch autograd graph</h1>
      <p class="description">Select a tensor variable in a Python debug session and render the computation graph in Mermaid.</p>
    </header>
    <div class="status" id="status"></div>
    <div class="scope-controls" id="scope-controls"></div>
    <div class="graph" id="graph"></div>
  </section>
`;

const statusElement = document.getElementById("status");
const graphElement = document.getElementById("graph");
const scopeControlsElement = document.getElementById("scope-controls");

function renderScopeControls(scopes: string[], selectedScopes: Set<string>): void {
  if (!scopeControlsElement) {
    return;
  }

  if (scopes.length <= 1) {
    scopeControlsElement.innerHTML = "";
    scopeControlsElement.style.display = "none";
    return;
  }

  scopeControlsElement.style.display = "grid";
  const items = scopes
    .map((scope, index) => {
      const checked = selectedScopes.has(scope) ? "checked" : "";
      const id = `scope-toggle-${index}`;
      return `<label for="${id}"><input id="${id}" type="checkbox" data-scope="${scope.replace(/"/g, "&quot;")}" ${checked} />${scope}</label>`;
    })
    .join("");

  scopeControlsElement.innerHTML = `
    <div class="scope-header">Scopes</div>
    <div class="scope-items">${items}</div>
  `;

  const inputs = scopeControlsElement.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-scope]');
  for (const input of Array.from(inputs)) {
    input.addEventListener("change", () => {
      const selected = Array.from(inputs)
        .filter((item) => item.checked)
        .map((item) => item.dataset.scope ?? "")
        .filter(Boolean);
      vscode.postMessage({ type: "setVisibleScopes", scopes: selected });
    });
  }
}

function showStatus(message: string): void {
  if (statusElement) {
    statusElement.textContent = message;
  }
}

async function renderGraph(source: string): Promise<void> {
  if (!graphElement) {
    return;
  }

  graphElement.innerHTML = `<div class="loading">Rendering graph...</div>`;

  try {
    const id = `torchtrace-${Math.random().toString(36).slice(2)}`;
    const definition = source;
    const { svg } = await mermaid.render(`mermaid-${id}`, definition);
    graphElement.innerHTML = svg;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    graphElement.innerHTML = `<pre class="error">${message}</pre>`;
  }
}

window.addEventListener("message", async (event: MessageEvent<ViewMessage>) => {
  const message = event.data;
  if (message.type !== "render") {
    return;
  }

  showStatus(message.status ?? "");
  const scopes = message.scopes ?? [];
  const selectedScopes = new Set(message.selectedScopes ?? scopes);
  renderScopeControls(scopes, selectedScopes);

  if (!message.graph) {
    if (graphElement) {
      graphElement.innerHTML = `
        <div class="empty">
          <strong>No graph captured yet.</strong>
          <span>Start a Python debug session, select a tensor variable, then run TorchTrace: Capture Tensor Graph.</span>
        </div>
      `;
    }
    return;
  }

  await renderGraph(message.graph);
});

vscode.postMessage({ type: "ready" });

document.body.classList.add("loaded");

const style = document.createElement("style");
style.textContent = `
  :root {
    color-scheme: light dark;
    --bg: var(--vscode-sideBar-background);
    --panel: var(--vscode-editorWidget-background);
    --panel-soft: var(--vscode-input-background);
    --text: var(--vscode-editor-foreground);
    --muted: var(--vscode-descriptionForeground);
    --accent: var(--vscode-focusBorder);
    --accent-strong: var(--vscode-terminal-ansiGreen);
  }

  html, body {
    margin: 0;
    padding: 0;
    background: radial-gradient(circle at top left, color-mix(in srgb, var(--accent) 14%, transparent), transparent 35%), linear-gradient(180deg, var(--bg), var(--bg) 100%);
    color: var(--text);
    font-family: var(--vscode-font-family);
  }

  body.loaded .shell {
    opacity: 1;
    transform: translateY(0);
  }

  .shell {
    padding: 16px;
    display: grid;
    gap: 12px;
    opacity: 0;
    transform: translateY(6px);
    transition: opacity 180ms ease, transform 180ms ease;
  }

  .hero {
    background: color-mix(in srgb, var(--panel) 92%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
    border-radius: 16px;
    padding: 16px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
  }

  .eyebrow {
    margin: 0 0 6px;
    color: var(--accent);
    text-transform: uppercase;
    letter-spacing: 0.16em;
    font-size: 11px;
    font-weight: 700;
  }

  h1 {
    margin: 0;
    font-size: 22px;
    line-height: 1.15;
  }

  .description {
    margin: 8px 0 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }

  .status {
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--panel-soft) 92%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--muted);
    font-size: 12px;
    min-height: 18px;
  }

  .graph {
    min-height: 260px;
    background: color-mix(in srgb, var(--panel) 88%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 14%, transparent);
    border-radius: 16px;
    overflow: auto;
    padding: 12px;
  }

  .scope-controls {
    display: none;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--panel-soft) 90%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .scope-header {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--accent);
    font-weight: 700;
  }

  .scope-items {
    display: grid;
    gap: 6px;
  }

  .scope-items label {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.3;
  }

  .scope-items input {
    margin: 0;
  }

  .graph svg {
    max-width: 100%;
    height: auto;
  }

  .empty,
  .loading,
  .error {
    display: grid;
    place-items: center;
    text-align: center;
    min-height: 220px;
    border-radius: 12px;
    padding: 18px;
  }

  .empty {
    color: var(--muted);
    gap: 8px;
    line-height: 1.5;
  }

  .empty strong {
    color: var(--text);
    font-size: 14px;
  }

  .loading {
    color: var(--accent);
  }

  .error {
    color: #fca5a5;
    white-space: pre-wrap;
    justify-items: start;
    background: rgba(127, 29, 29, 0.12);
  }
`;
document.head.appendChild(style);