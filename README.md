# TorchTrace

TorchTrace is a minimalist VS Code extension for visualizing the PyTorch autograd graph in a Mermaid sidebar.

## What it does

- Adds a dedicated sidebar view for the current tensor graph.
- Captures the selected tensor from the active Python debug session.
- Renders the graph as Mermaid so the structure stays lightweight and readable.
- Highlights the selected tensor root so the graph follows your cursor context.

## How it works

1. Start a Python debug session.
2. Open a `.py` file and place the cursor on, or select, a tensor variable.
3. Use `TorchTrace: Capture Tensor Graph`.
4. The sidebar renders the autograd graph for that tensor and highlights the selected root.

The extension evaluates a small helper snippet in the active debug frame, walks `tensor.grad_fn` in the style of `torchviz`, and converts the result to Mermaid in the extension host.

## Notes

- The extension currently targets debug sessions that support the standard DAP `evaluate` request, such as `debugpy`.
- If no tensor variable can be inferred from the selected line, the sidebar explains why instead of guessing.

## Debugging the extension

This repo now includes a tiny PyTorch script designed for TorchTrace debugging:

- `examples/minimal_autograd.py`

Recommended loop:

1. Install extension dependencies:
	- `npm install`
2. Build extension bundles:
	- `npm run build`
3. Start extension debug host:
	- Run launch config `TorchTrace: Run Extension` (F5) in this workspace.
4. In the opened Extension Development Host window:
	- Open this same folder.
	- Ensure Python + debugpy are available.
	- (Optional) install example deps: `pip install -r examples/requirements.txt`
5. Run launch config `TorchTrace Example: Python` and set a breakpoint on `loss.backward()` in `examples/minimal_autograd.py`.
6. While paused, select `loss` (or `activated` / `logits`) and run command `TorchTrace: Capture Tensor Graph`.
7. Open the TorchTrace sidebar and confirm the graph updates and selected tensor highlight.

Yes, having this minimal example in-repo is a good idea because it removes model/data variability and gives you a repeatable regression case while you evolve the extension.