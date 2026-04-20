import json


def _torchtrace_is_tensor(value):
    try:
        import torch

        return torch.is_tensor(value)
    except Exception:
        return False


def _torchtrace_tensor_shape(value):
    try:
        dims = tuple(value.size())
        return "[" + ", ".join(str(dim) for dim in dims) + "]"
    except Exception:
        return ""


def _torchtrace_tensor_dtype(value):
    try:
        return str(value.dtype).replace("torch.", "")
    except Exception:
        return ""


def _torchtrace_build_name_map(frame_locals):
    name_map = {}
    for name, value in frame_locals.items():
        if _torchtrace_is_tensor(value):
            name_map[id(value)] = name
    return name_map


def _torchtrace_scope_label_from_frame(frame):
    try:
        function_name = frame.f_code.co_name
    except Exception:
        function_name = "frame"

    try:
        filename = frame.f_code.co_filename.rsplit("/", 1)[-1]
    except Exception:
        filename = "unknown"

    try:
        line_no = frame.f_lineno
    except Exception:
        line_no = 0

    if line_no:
        return f"{function_name} • {filename}:{line_no}"
    return f"{function_name} • {filename}"


def _torchtrace_collect_scope_context(current_frame, max_levels=20):
    scope_chain = []
    tensor_bindings = {}
    frame = current_frame
    level = 0

    while frame is not None and level < max_levels:
        scope_label = _torchtrace_scope_label_from_frame(frame)
        scope_chain.append(scope_label)

        try:
            frame_locals = frame.f_locals
        except Exception:
            frame_locals = {}

        for name, value in frame_locals.items():
            if not _torchtrace_is_tensor(value):
                continue

            key = id(value)
            entries = tensor_bindings.get(key)
            if entries is None:
                entries = []
                tensor_bindings[key] = entries
            entries.append({
                "name": name,
                "scope": scope_label,
            })

        frame = frame.f_back
        level += 1

    return scope_chain, tensor_bindings


def _torchtrace_tensor_meta(value, fallback_name="tensor", display_name_override=None):
    display_name = display_name_override or fallback_name
    return {
        "displayName": display_name,
        "shape": _torchtrace_tensor_shape(value),
        "dtype": _torchtrace_tensor_dtype(value),
        "requiresGrad": bool(getattr(value, "requires_grad", False)),
        "isLeaf": bool(getattr(value, "is_leaf", False)),
    }


def _torchtrace_capture(root, frame_locals, scope_label, selected_expression, current_frame=None, max_depth=64):
    nodes = []
    edges = []
    seen = {}
    local_names = _torchtrace_build_name_map(frame_locals)
    scope_chain, tensor_bindings = _torchtrace_collect_scope_context(current_frame)

    def add_node(kind, label, display_name="", aliases=None, shape="", dtype="", requires_grad=False, is_leaf=False, highlighted=False, scope=""):
        node_id = f"n{len(nodes)}"
        nodes.append({
            "id": node_id,
            "label": label,
            "kind": kind,
            "displayName": display_name,
            "aliases": aliases or [],
            "shape": shape,
            "dtype": dtype,
            "requiresGrad": requires_grad,
            "isLeaf": is_leaf,
            "scope": scope,
            "highlighted": highlighted,
        })
        return node_id

    def add_edge(source, target, style="solid", label=""):
        edges.append({
            "from": source,
            "to": target,
            "style": style,
            "label": label,
        })

    def walk_tensor(value, fallback_name="tensor", depth=0, highlighted=False):
        key = ("tensor", id(value))
        if key in seen:
            return seen[key]

        bindings = tensor_bindings.get(id(value), [])
        nearest_binding = bindings[0] if len(bindings) > 0 else None
        scoped_name = nearest_binding["name"] if nearest_binding is not None else local_names.get(id(value))
        scoped_label = nearest_binding["scope"] if nearest_binding is not None else scope_label
        aliases = [f"{entry['scope']}::{entry['name']}" for entry in bindings]

        meta = _torchtrace_tensor_meta(value, fallback_name=fallback_name, display_name_override=scoped_name)
        display_name = meta["displayName"]
        shape = meta["shape"]
        dtype = meta["dtype"]
        requires_grad = meta["requiresGrad"]
        is_leaf = meta["isLeaf"]
        label = display_name
        if shape:
            label = f"{label}\\n{shape}"
        if dtype:
            label = f"{label}\\n{dtype}"

        node_id = add_node(
            "tensor",
            label,
            display_name=display_name,
            aliases=aliases,
            shape=shape,
            dtype=dtype,
            requires_grad=requires_grad,
            is_leaf=is_leaf,
            highlighted=highlighted,
            scope=scoped_label,
        )
        seen[key] = node_id

        if depth >= max_depth:
            return node_id

        grad_fn = getattr(value, "grad_fn", None)
        if grad_fn is not None:
            parent_id = walk_fn(grad_fn, depth + 1)
            add_edge(parent_id, node_id, "solid", shape)

        base = getattr(value, "_base", None)
        if base is not None:
            base_id = walk_tensor(base, fallback_name=f"{display_name}.base", depth=depth + 1)
            add_edge(base_id, node_id, "dotted", _torchtrace_tensor_shape(base))

        return node_id

    def walk_fn(fn, depth=0):
        key = ("fn", id(fn))
        if key in seen:
            return seen[key]

        display_name = type(fn).__name__
        node_id = add_node("op", display_name, display_name=display_name, scope=scope_label)
        seen[key] = node_id

        if depth >= max_depth:
            return node_id

        for next_fn, _ in getattr(fn, "next_functions", []):
            if next_fn is None:
                continue
            if hasattr(next_fn, "variable"):
                child_value = next_fn.variable
                child_id = walk_tensor(child_value, fallback_name="leaf", depth=depth + 1)
                add_edge(child_id, node_id, "solid", _torchtrace_tensor_shape(child_value))
            else:
                child_id = walk_fn(next_fn, depth + 1)
                add_edge(child_id, node_id, "solid", "")

        for saved in getattr(fn, "saved_tensors", []):
            child_id = walk_tensor(saved, fallback_name="saved", depth=depth + 1)
            add_edge(child_id, node_id, "dotted", _torchtrace_tensor_shape(saved))

        return node_id

    root_id = walk_tensor(root, fallback_name=selected_expression, highlighted=True)
    return {
        "rootId": root_id,
        "scopeLabel": scope_label,
        "scopeChain": scope_chain,
        "nodes": nodes,
        "edges": edges,
    }