import torch


def build_graph() -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    x = torch.randn(4, 3, requires_grad=True)
    w = torch.randn(3, 2, requires_grad=True)
    b = torch.randn(2, requires_grad=True)

    logits = x @ w + b
    activated = torch.tanh(logits)
    loss = activated.pow(2).mean()
    return x, w, b, logits, activated, loss


def main() -> None:
    torch.manual_seed(7)
    x, w, b, logits, activated, loss = build_graph()

    # Put a breakpoint on the next line. In that paused frame, select variables
    # like loss, activated, or logits and run "TorchTrace: Capture Tensor Graph".
    loss.backward()

    print("Loss:", loss.item())
    print("Grad norm x:", x.grad.norm().item())
    print("Grad norm w:", w.grad.norm().item())
    print("Grad norm b:", b.grad.norm().item())


if __name__ == "__main__":
    main()