"""Which bones move each point of the hand, and what bent joints add (so that a bent finger keeps its volume)."""
import numpy as np
from shape import FINGERS, J, RADII, frame, smooth

# Bones of one arm, in the order the mesh's skin indices use. The game adds L or R.
BONES = ["elbow", "foreTwist", "wrist"] + [f"{f}{s + 1}" for f in FINGERS for s in range(3)] + ["shoulder", "elbowHalf"]
T_BACK = np.array([0.55, 0.12, -0.83]) / np.linalg.norm([0.55, 0.12, -0.83])
T_HINGE = np.cross((J["thb"][2] - J["thb"][1]) / np.linalg.norm(J["thb"][2] - J["thb"][1]), -T_BACK)
T_HINGE /= np.linalg.norm(T_HINGE)
# The thumb's share of the skin at its root: fixed past its middle joint by THUMB_FREE mm and beyond THUMB_FAR mm from its first bone, evened out between.
THUMB_FREE, THUMB_FAR, THUMB_ROUNDS = 12.0, 40.0, 200
# Joints that bend: (finger, joint 0..2), in the order of the shader's uFlex. A finger's knuckle turns about z (by -angle), as model.ts has it.
HINGES = [(f, s) for f in range(5) for s in range(3)]
REF = 1.5  # the bend (rad) the corrections are made for
CAP = 3.0  # mm: the most a correction moves a point at REF


def axis_of(f):
    return T_HINGE if f == 0 else np.array([0, 0, -1.0])


def even(P, tris, v, free, rounds):
    """`v` evened out over the skin where `free` (elsewhere it stays): each point takes the mean of itself and its
    neighbours, `rounds` times. On the welded skin, so that a point doubled along a seam of the page keeps one value."""
    _, weld = np.unique(np.round(P, 3), axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    m = weld.max() + 1
    wt = weld[tris]
    e = np.unique(np.sort(np.concatenate([wt[:, [0, 1]], wt[:, [1, 2]], wt[:, [2, 0]]]), 1), axis=0)
    e = e[e[:, 0] != e[:, 1]]
    val, fr = np.zeros(m), np.zeros(m, bool)
    val[weld] = v
    fr[weld] = free
    cnt = 1 + np.bincount(e[:, 0], minlength=m) + np.bincount(e[:, 1], minlength=m)
    for _ in range(rounds):
        acc = val + np.bincount(e[:, 0], val[e[:, 1]], m) + np.bincount(e[:, 1], val[e[:, 0]], m)
        val = np.where(fr, acc / cnt, val)
    return val[weld]


def weights(P, tris=None):
    """Skin weights (n, bones) for points in the wrist's frame (mm). With the triangles, the thumb's share is evened out over the skin."""
    n = len(P)
    W = np.zeros((n, len(BONES)))
    y = P[:, 1]
    # Forearm: the hand's turn is taken up along it.
    w_wrist = smooth(20, -14, y)
    w_elbow = smooth(70, 230, y) * (1 - w_wrist)
    W[:, 0], W[:, 1], W[:, 2] = w_elbow, 1 - w_wrist - w_elbow, w_wrist
    # Each finger takes its share of the hand near its knuckle, then is its own.
    share = np.zeros((n, 5))
    dist = np.zeros((n, 5))
    for fi, f in enumerate(FINGERS):
        a, d, up, side, L = frame(f, 0)
        p = P - a
        t = p @ d
        tc = np.clip(t, -30 if fi else 0, 200)
        dist[:, fi] = np.linalg.norm(p - tc[:, None] * d, axis=1) / RADII[f][0]
        if fi:
            u = p @ up
            # The knuckle's skin follows the finger sooner on the back (the joint lies under it) than on the palm (the fold is at the web).
            lo = -9 + 9 * smooth(2, -6, u)
            share[:, fi] = smooth(lo, lo + 22, t)
        else:
            # The ball of the thumb moves with it: all that lies round its first bone, less towards the palm's middle.
            r = np.linalg.norm(p - np.clip(t, 0, L)[:, None] * d, axis=1)
            share[:, fi] = smooth(31, 13, r) * smooth(-14, 4, t)
            # (Past its middle joint all of it is thumb: the first bone's reach must not hand its skin back to the hand.)
            share[:, fi] = np.maximum(share[:, fi], smooth(L - 10, L, t))
    # Whose: nearest finger axis, softly, so a web belongs to both its fingers.
    k = 1 / np.maximum(dist, 0.05) ** 6
    k[:, 0] *= 1.0
    own = k / k.sum(1, keepdims=True)
    # Past its knuckle's web a finger is its own alone: skin shared with a neighbour there is pulled into a spike
    # as soon as the two bend differently.
    first = own.argmax(1)
    second = np.where(np.arange(5)[None, :] == first[:, None], -1, own).argmax(1)
    # (How far past BOTH knuckles: in a web the two fingers still share the skin, however far up one of them it is.)
    past = np.zeros((n, 5))
    for fi, f in enumerate(FINGERS):
        a, d, _, _, L = frame(f, 0)
        past[:, fi] = (P - a) @ d - (L - 4 if fi == 0 else 0)
    rows = np.arange(n)
    along = np.minimum(past[rows, first], past[rows, second])
    sole = smooth(6, 16, along)[:, None]
    own = own * (1 - sole) + np.eye(5)[first] * sole
    near = dist.min(1)
    for fi, f in enumerate(FINGERS):
        m = own[:, fi] * share[:, fi]
        if fi == 0:
            # (Its web with the index finger is wide and loose: shared over a broad band.)
            k3 = 1 / np.maximum(dist, 0.05) ** 1.6
            m = share[:, 0] * smooth(0.03, 0.8, np.maximum(k3[:, 0] / k3.sum(1), own[:, 0] * sole[:, 0]))
            if tris is not None:
                # The thumb turns by 70 degrees and more at its root (round a camera, a torch): its base moves 50 mm
                # against the hand, and a share that changes by more than 6 % a millimetre anywhere tears the skin
                # there (4 times its length). No formula knows how much skin lies between thumb and hand at each
                # place; the skin does: the share is spread as evenly as it allows between what is surely thumb
                # (past its middle joint) and what is surely not (the fingers, the far palm, the arm).
                a0, d0, _, _, L0 = frame("thb", 0)
                t0 = (P - a0) @ d0
                r0 = np.linalg.norm(P - a0 - np.clip(t0, 0, L0)[:, None] * d0, axis=1)
                fixed = (t0 > L0 + THUMB_FREE) | (r0 > THUMB_FAR) | ((first != 0) & (along > 2)) | (y > 6)
                m = even(P, tris, m, ~fixed, THUMB_ROUNDS)
        # Along the finger: each joint hands over across about a radius.
        a1, d1, _, _, L1 = frame(f, 1)
        a2, d2, _, _, L2 = frame(f, 2)
        b1 = RADII[f][1] * 0.8
        b2 = RADII[f][2] * 0.75
        t1 = (P - a1) @ ((frame(f, 0)[1] + d1) / np.linalg.norm(frame(f, 0)[1] + d1))
        t2 = (P - a2) @ ((d1 + d2) / np.linalg.norm(d1 + d2))
        s1, s2 = smooth(-b1, b1, t1), smooth(-b2, b2, t2)
        s2 = s2 * s1
        o = 3 + fi * 3
        W[:, :3] *= (1 - m)[:, None]
        W[:, o], W[:, o + 1], W[:, o + 2] = m * (1 - s1), m * (s1 - s2), m * s2
    W = np.clip(W, 0, None)
    return W / W.sum(1, keepdims=True)


def rot(axis, angle):
    x, y, z = axis
    c, s = np.cos(angle), np.sin(angle)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def corrections(P, W, tris=None):
    """For each point, up to two (joint, offset): added to the rest position, times the joint's drive, a bent joint keeps its
    shape (as if each point turned by its own share of the angle, not by a mix of 'not at all' and 'all the way')."""
    n = len(P)
    out = np.zeros((n, 2, 3))
    which = np.zeros((n, 2), int)
    size = np.zeros((n, 2))
    for hi, (fi, s) in enumerate(HINGES):
        if fi == 0 and s == 0:
            continue
        f = FINGERS[fi]
        o = 3 + fi * 3
        child = W[:, o + s:o + 3].sum(1)
        # Only skin that is shared between this joint's two bones: what also follows another finger is not this joint's to mend.
        true = W[:, o + s - 1] if s else W[:, :3].sum(1)
        ours = smooth(0.6, 0.92, child + true)
        parent = 1 - child
        mid = (child > 0.01) & (parent > 0.01) & (ours > 0)
        if not mid.any():
            continue
        ax, c = axis_of(fi), J[f][s]
        p = P[mid] - c
        w = child[mid]
        R = rot(ax, REF)
        # Mixed: ((1-w) I + w R) (p + d).  Wanted: R(w·REF) p.
        want = np.stack([rot(ax, REF * wi) @ pi for wi, pi in zip(w, p)])
        Minv = np.stack([np.linalg.inv((1 - wi) * np.eye(3) + wi * R) for wi in w])
        d = np.einsum("nij,nj->ni", Minv, want) - p
        # The bone's head shows through the skin of a bent joint: out of the back, a little.
        up = frame(f, max(s, 0))[2] if s else np.array([1.0, 0, 0])
        d += up * (0.9 if s == 0 else 0.5) * (4 * w * (1 - w))[:, None] * smooth(0, 4, p @ up)[:, None]
        # Near the joint only, and never more than a fold of skin is thick.
        d *= (ours[mid] * smooth(2.6 * RADII[f][s], 1.5 * RADII[f][s], np.linalg.norm(p, axis=1)))[:, None]
        mag = np.linalg.norm(d, axis=1)
        d *= (np.minimum(mag, CAP) / np.maximum(mag, 1e-9))[:, None]
        if tris is not None:
            # Evened out over the skin: a correction that changes faster than the skin is long would crease it.
            # (On the welded skin: a point doubled along a seam of the page must get ONE correction, or the seam opens.)
            _, weld = np.unique(np.round(P, 3), axis=0, return_inverse=True)
            weld = weld.reshape(-1)
            m = weld.max() + 1
            wt = weld[tris]
            full = np.zeros((m, 3))
            full[weld[mid]] = d
            for _ in range(4):
                acc, cnt = full.copy(), np.ones(m)
                for i, j in ((0, 1), (1, 2), (2, 0)):
                    np.add.at(acc, wt[:, i], full[wt[:, j]]), np.add.at(cnt, wt[:, i], 1)
                    np.add.at(acc, wt[:, j], full[wt[:, i]]), np.add.at(cnt, wt[:, j], 1)
                full = acc / cnt[:, None]
            d = full[weld[mid]]
        mag = np.linalg.norm(d, axis=1)
        idx = np.nonzero(mid)[0]
        slot = np.where(size[idx, 0] == 0, 0, 1)
        better = mag > size[idx, slot]
        ii, ss = idx[better], slot[better]
        out[ii, ss], which[ii, ss], size[ii, ss] = d[better], hi, mag[better]
    return out, which
