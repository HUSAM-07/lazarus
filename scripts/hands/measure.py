"""How thick the sculpted fingers really are, for the contact solver (SKIN in src/station/hands/model.ts): from the bone to
the skin on the palm's side and on the back, at the three places along each phalanx where the solver looks. Prints the
table to paste there. Run with Blender's Python (numpy; no Blender needed):
  /Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 scripts/hands/measure.py"""
import json
import numpy as np
import shape as S

AT = (0.3, 0.62, 0.96)
P, D, key = [], [], []
for f in S.FINGERS:
    for s in range(3):
        a, d, up, side, L = S.frame(f, s)
        for k, t in enumerate(AT):
            for way, n in enumerate((-up, up)):
                P.append(a + d * L * t), D.append(n), key.append((f, s, k, way))
P, D = np.array(P), np.array(D)
lo, hi = np.full(len(P), 1.0), np.full(len(P), 26.0)
for _ in range(24):
    m = (lo + hi) / 2
    inside = S.hand(P + D * m[:, None]) < 0
    lo, hi = np.where(inside, m, lo), np.where(inside, hi, m)
out = {f: [[[0, 0] for _ in AT] for _ in range(3)] for f in S.FINGERS}
for (f, s, k, way), v in zip(key, lo):
    # Where a finger runs into the palm there is no skin of its own: the solver's plain tube, a little fatter, stands in.
    tube = S.RADII[f][s] + (S.RADII[f][s + 1] - S.RADII[f][s]) * AT[k]
    out[f][s][k][way] = round(float(min(v, tube + (1.0 if way else 2.0))), 2)
print(json.dumps([out[f] for f in S.FINGERS]).replace(" ", ""))
