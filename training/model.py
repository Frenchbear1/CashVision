"""CashNet: one small network for bills and coins.

Output, stride 4, 20 channels:
  0      objectness logit, peaks at the most interior visible point of each item
  1..10  denomination logits (softmax)
  11..18 offsets from the cell to the four true corners, in units of 64 px (coins: box corners)
  19     visible fraction logit
"""
import timm, torch, torch.nn as nn, torch.nn.functional as F

def cbr(i, o, k=3, g=1): return nn.Sequential(nn.Conv2d(i, o, k, 1, k // 2, groups=g, bias=False), nn.BatchNorm2d(o), nn.ReLU(True))

class Mix(nn.Module):
    """Large depthwise kernel: a corner can sit far from the visible sliver."""
    def __init__(s, c, k=7): super().__init__(); s.m = nn.Sequential(cbr(c, c, k, c), cbr(c, c * 2, 1), nn.Conv2d(c * 2, c, 1, bias=False), nn.BatchNorm2d(c))
    def forward(s, x): return F.relu(x + s.m(x))

class CashNet(nn.Module):
    def __init__(s, pretrained=False, c=80):
        super().__init__()
        s.b = timm.create_model("mobilenetv4_conv_small.e2400_r224_in1k", pretrained=pretrained, features_only=True, out_indices=(1, 2, 3, 4))
        ch = s.b.feature_info.channels()
        s.lat = nn.ModuleList(nn.Sequential(nn.Conv2d(x, c, 1, bias=False), nn.BatchNorm2d(c)) for x in ch)
        s.mix = nn.ModuleList([Mix(c, 5), Mix(c), Mix(c), nn.Sequential(Mix(c), Mix(c))])
        s.obj = nn.Sequential(cbr(c, c, 3, c), cbr(c, c, 1), nn.Conv2d(c, 2, 1))
        s.cls = nn.Sequential(cbr(c, c, 5, c), cbr(c, c * 2, 1), nn.Conv2d(c * 2, 10, 1))
        s.reg = nn.Sequential(cbr(c, c, 5, c), cbr(c, c * 2, 1), nn.Conv2d(c * 2, 8, 1))
        nn.init.constant_(s.obj[-1].bias, -4.)
        s.register_buffer("mean", torch.tensor([.485, .456, .406]).view(1, 3, 1, 1)); s.register_buffer("std", torch.tensor([.229, .224, .225]).view(1, 3, 1, 1))
    def forward(s, x):
        f = s.b((x - s.mean) / s.std)
        p = None
        for i in (3, 2, 1, 0):
            y = s.lat[i](f[i])
            if p is not None: y = y + F.interpolate(p, scale_factor=2., mode="nearest")
            p = s.mix[i](F.relu(y))
        o = s.obj(p)
        return torch.cat([o[:, :1], s.cls(p), s.reg(p), o[:, 1:]], 1)
