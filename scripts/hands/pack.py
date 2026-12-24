"""public/hands.bin: gzip of [u32 length][JSON][arrays]. Read by src/station/hands/asset.ts."""
import gzip
import json
import struct
import numpy as np


def top4(W):
    """The four strongest bones of each point: indices and weights as bytes that sum to 255."""
    i = np.argsort(-W, 1)[:, :4]
    w = np.take_along_axis(W, i, 1)
    w = w / w.sum(1, keepdims=True)
    b = np.floor(w * 255).astype(np.int32)
    b[:, 0] += 255 - b.sum(1)
    return i.astype(np.uint8), b.astype(np.uint8)


def norm8(v):
    return np.clip(np.round(v * 127), -127, 127).astype(np.int8)


def write(path, head, meshes):
    blob = bytearray()
    toc = {}

    def put(a):
        a = np.ascontiguousarray(a)
        while len(blob) % 4:
            blob.append(0)
        at = len(blob)
        blob.extend(a.tobytes())
        return dict(at=at, type=a.dtype.name, size=int(a.shape[1]) if a.ndim > 1 else 1, n=int(a.shape[0]))

    for name, m in meshes.items():
        t = {}
        for k, a in m.items():
            if k == "w":
                bi, bw = top4(a)
                t["skinIndex"], t["skinWeight"] = put(bi), put(bw)
            elif k == "pos":
                t["position"] = put(a.astype(np.float32))
            elif k == "nor":
                t["normal"] = put(np.concatenate([norm8(a), np.zeros((len(a), 1), np.int8)], 1))
            elif k == "tan":
                t["tangent"] = put(norm8(a))
            elif k == "uv":
                t["uv"] = put(np.clip(np.round(a * 65535), 0, 65535).astype(np.uint16))
            elif k == "idx":
                t["index"] = put(a.reshape(-1).astype(np.uint32 if a.max() > 65535 else np.uint16))
            elif k in ("c1", "c2"):
                s = float(np.abs(a).max()) or 1.0
                t[k] = put(np.concatenate([np.round(a / s * 32767), np.zeros((len(a), 1))], 1).astype(np.int16))
                t[k]["scale"] = s
            elif k == "cj":
                t[k] = put(a.astype(np.uint8))
            else:
                a = np.asarray(a)
                if a.dtype.kind == "f":
                    a = np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
                if a.ndim > 1 and a.shape[1] == 3:
                    a = np.concatenate([a, np.zeros((len(a), 1), a.dtype)], 1)
                t[k] = put(a)
        toc[name] = t
    js = json.dumps(dict(head, meshes=toc)).encode()
    raw = struct.pack("<I", len(js)) + js + bytes((4 - (4 + len(js)) % 4) % 4) + bytes(blob)
    with open(path, "wb") as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    import os
    return os.path.getsize(path)
