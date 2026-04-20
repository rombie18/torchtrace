export interface TensorGraphNode {
  id: string;
  label: string;
  kind: "tensor" | "op" | "saved";
  displayName?: string;
  aliases?: string[];
  shape?: string;
  dtype?: string;
  scope?: string;
  isLeaf?: boolean;
  requiresGrad?: boolean;
  highlighted?: boolean;
}

export interface TensorGraphEdge {
  from: string;
  to: string;
  style?: "solid" | "dotted";
  label?: string;
}

export interface TensorGraphDocument {
  rootId: string;
  selectedExpression: string;
  scopeLabel?: string;
  scopeChain?: string[];
  nodes: TensorGraphNode[];
  edges: TensorGraphEdge[];
  status: string;
}