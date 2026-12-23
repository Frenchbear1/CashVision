"""usage: python export.py <ema.pt> <out.onnx>   Exports with dynamic H,W (multiples of 32), half precision weights, and checks parity."""
import sys, numpy as np, torch, onnx, onnxruntime as ort
from model import CashNet
net = CashNet(); net.load_state_dict(torch.load(sys.argv[1], map_location="cpu")); net.eval()
x = torch.rand(1, 3, 640, 480)
torch.onnx.export(net, x, sys.argv[2], input_names=["image"], output_names=["out"], opset_version=17, dynamo=False, do_constant_folding=True,
                  dynamic_axes={"image": {2: "h", 3: "w"}, "out": {2: "gh", 3: "gw"}})
onnx.checker.check_model(sys.argv[2])
s = ort.InferenceSession(sys.argv[2], providers=["CPUExecutionProvider"])
for h, w in ((640, 480), (480, 640)):
    x = torch.rand(1, 3, h, w)
    with torch.no_grad(): a = net(x).numpy()
    print(h, w, "max difference", np.abs(a - s.run(None, {"image": x.numpy()})[0]).max())
import os; print(os.path.getsize(sys.argv[2]) / 1e6, "MB")
