import { TensorGraphDocument } from "./types";

type RenderOptions = {
  visibleScopes?: Set<string>;
};

const GRAPH_PALETTE = {
  selected: {
    fill: "#115e59",
    stroke: "#14b8a6",
    text: "#ecfeff",
  },
  tensorLeaf: {
    fill: "#1d4ed8",
    stroke: "#93c5fd",
    text: "#eff6ff",
  },
  tensorIntermediate: {
    fill: "#7c3aed",
    stroke: "#c4b5fd",
    text: "#f5f3ff",
  },
  backwardOp: {
    fill: "#374151",
    stroke: "#9ca3af",
    text: "#f9fafb",
  },
  savedTensor: {
    fill: "#9a3412",
    stroke: "#fdba74",
    text: "#fff7ed",
  },
} as const;

const OPERATION_SYMBOLS: Readonly<Record<string, string>> = {
  addbackward: "+",
  subbackward: "-",
  mulbackward: "*",
  divbackward: "/",
  mmbackward: "*",
  matmulbackward: "*",
  bmmbackward: "*",
  addmmbackward: "+*",
  tanhbackward: "tanh",
  relubackward: "ReLU",
  sigmoidbackward: "sigma",
  silubackward: "SiLU",
  gelubackward: "GELU",
  softmaxbackward: "softmax",
  logsoftmaxbackward: "log-softmax",
  meanbackward: "mu",
  sumbackward: "Sigma",
  powbackward: "x^n",
  expbackward: "exp",
  logbackward: "log",
  sqrtbackward: "sqrt",
  rsqrtbackward: "1/sqrt",
  negbackward: "neg",
  absbackward: "|x|",
  clampbackward: "clip",
  viewbackward: "reshape",
  reshapebackward: "reshape",
  permutebackward: "permute",
  transposebackward: "transpose",
  catbackward: "concat",
  stackbackward: "stack",
  selectbackward: "select",
  slicebackward: "slice",
  unsqueezebackward: "unsqueeze",
  squeezebackward: "squeeze",
  embeddingbackward: "embed",
  convolutionbackward: "conv",
  thnnconv2dbackward: "conv2d",
  cudnnconvolutionbackward: "conv",
  nativebatchnormbackward: "batchnorm",
  nativelayernormbackward: "layernorm",
  dropoutbackward: "dropout",
  mselossbackward: "MSE",
  nlllossbackward: "NLL",
  crossentropylossbackward: "CE",
};

function sanitizeMermaidIdentifier(value: string): string {
  return value.replace(/[^a-zA-Z0-9_]/g, "_");
}

function escapeLabel(value: string): string {
  return value
    .replace(/\\n/g, "<br/>")
    .replace(/\n/g, "<br/>")
    .replace(/\\/g, "/")
    .replace(/"/g, "'");
}

function escapeSubgraphLabel(value: string): string {
  return value
    .replace(/\n/g, " ")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/"/g, "'")
    .trim();
}

function operationSymbol(label: string): string {
  const normalized = label.toLowerCase().replace(/[0-9]+$/g, "");
  return OPERATION_SYMBOLS[normalized] ?? "op";
}

function formatNode(kind: "tensor" | "op" | "saved", label: string, highlighted: boolean): string {
  const quoted = `"${label}"`;

  if (highlighted) {
    return `[[${quoted}]]`;
  }

  switch (kind) {
    case "op":
      return `((${quoted}))`;
    case "saved":
      return `([${quoted}])`;
    case "tensor":
    default:
      return `[${quoted}]`;
  }
}

function classifyTensorNode(node: { isLeaf?: boolean }): "tensorLeaf" | "tensorIntermediate" {
  if (node.isLeaf) {
    return "tensorLeaf";
  }

  return "tensorIntermediate";
}

function composeTensorLabel(node: TensorGraphDocument["nodes"][number]): string {
  const parts: string[] = [];
  const title = node.displayName ?? node.label.split(/\n+/)[0] ?? node.label;
  if (title) {
    parts.push(escapeLabel(title));
  }
  if (node.shape) {
    parts.push(escapeLabel(node.shape));
  }
  if (node.dtype) {
    parts.push(escapeLabel(node.dtype));
  }
  const aliases = (node.aliases ?? [])
    .map((alias) => alias.split("::").pop() ?? alias)
    .filter((alias) => alias !== title);
  const uniqueAliases = [...new Set(aliases)];
  if (uniqueAliases.length > 0) {
    const compact = uniqueAliases.slice(0, 3).join(", ");
    const suffix = uniqueAliases.length > 3 ? ", ..." : "";
    parts.push(escapeLabel(`aka: ${compact}${suffix}`));
  }
  return parts.join("<br/>");
}

function composeSavedLabel(node: TensorGraphDocument["nodes"][number]): string {
  return composeTensorLabel(node);
}

function composeNodeLabel(node: TensorGraphDocument["nodes"][number]): string {
  switch (node.kind) {
    case "op":
      return operationSymbol(node.displayName ?? node.label);
    case "saved":
      return composeSavedLabel(node);
    case "tensor":
    default:
      return composeTensorLabel(node);
  }
}

function classDef(name: string, fill: string, stroke: string, text: string): string {
  return `classDef ${name} fill:${fill},stroke:${stroke},color:${text},stroke-width:1.5px;`;
}

function formatEdgeLabel(label: string): string {
  return escapeLabel(label).replace(/\|/g, "/");
}

export function toMermaid(document: TensorGraphDocument, options?: RenderOptions): string {
  const defaultScope = document.scopeLabel ?? "Current scope";
  const lines: string[] = [
    "flowchart TB",
    classDef("selected", GRAPH_PALETTE.selected.fill, GRAPH_PALETTE.selected.stroke, GRAPH_PALETTE.selected.text),
    classDef("tensorLeaf", GRAPH_PALETTE.tensorLeaf.fill, GRAPH_PALETTE.tensorLeaf.stroke, GRAPH_PALETTE.tensorLeaf.text),
    classDef(
      "tensorIntermediate",
      GRAPH_PALETTE.tensorIntermediate.fill,
      GRAPH_PALETTE.tensorIntermediate.stroke,
      GRAPH_PALETTE.tensorIntermediate.text
    ),
    classDef("backwardOp", GRAPH_PALETTE.backwardOp.fill, GRAPH_PALETTE.backwardOp.stroke, GRAPH_PALETTE.backwardOp.text),
    classDef("savedTensor", GRAPH_PALETTE.savedTensor.fill, GRAPH_PALETTE.savedTensor.stroke, GRAPH_PALETTE.savedTensor.text),
  ];

  const scopeOrder = new Map<string, number>();
  for (const scope of document.scopeChain ?? []) {
    if (!scopeOrder.has(scope)) {
      scopeOrder.set(scope, scopeOrder.size);
    }
  }

  const grouped = new Map<string, TensorGraphDocument["nodes"]>();
  for (const node of document.nodes) {
    const scope = node.scope ?? defaultScope;
    if (!scopeOrder.has(scope)) {
      scopeOrder.set(scope, scopeOrder.size);
    }
    const list = grouped.get(scope) ?? [];
    list.push(node);
    grouped.set(scope, list);
  }

  const visibleScopes = options?.visibleScopes;
  const orderedScopes = [...grouped.keys()]
    .filter((scope) => !visibleScopes || visibleScopes.has(scope))
    .sort((a, b) => (scopeOrder.get(a) ?? 9999) - (scopeOrder.get(b) ?? 9999));

  const visibleNodeIds = new Set<string>();

  for (const scope of orderedScopes) {
    const scopeLabel = escapeSubgraphLabel(scope);
    const scopeId = sanitizeMermaidIdentifier(`scope_${scope}`);
    lines.push(`subgraph ${scopeId}["${scopeLabel}"]`);
    lines.push("direction TB");

    for (const node of grouped.get(scope) ?? []) {
      const id = sanitizeMermaidIdentifier(node.id);
      const highlighted = node.highlighted ?? node.id === document.rootId;
      const label = composeNodeLabel(node);
      const nodeClass =
        highlighted
          ? "selected"
          : node.kind === "op"
            ? "backwardOp"
            : node.kind === "saved"
              ? "savedTensor"
              : classifyTensorNode(node);

      visibleNodeIds.add(id);
      lines.push(`${id}${formatNode(node.kind, label, highlighted)}`);
      lines.push(`class ${id} ${nodeClass};`);
    }

    lines.push("end");
  }

  if (visibleNodeIds.size === 0) {
    lines.push(`scope_empty["No nodes in selected scopes"]`);
  }

  for (const edge of document.edges) {
    const from = sanitizeMermaidIdentifier(edge.from);
    const to = sanitizeMermaidIdentifier(edge.to);
    if (!visibleNodeIds.has(from) || !visibleNodeIds.has(to)) {
      continue;
    }
    if (edge.label) {
      const label = formatEdgeLabel(edge.label);
      if (edge.style === "dotted") {
        lines.push(`${from} -. ${label} .-> ${to}`);
      } else {
        lines.push(`${from} -- ${label} --> ${to}`);
      }
    } else {
      const connector = edge.style === "dotted" ? "-.->" : "-->";
      lines.push(`${from} ${connector} ${to}`);
    }
  }

  return lines.join("\n");
}