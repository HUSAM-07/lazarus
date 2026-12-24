"""The sleeve of the flight suit from the cuff to above the elbow, in the wrist's frame (mm; the arm straight up +y). A sheet
of cloth as a function of (round the arm, along it): folds where it is gathered into the cuff, where it hangs and where the
elbow crushes it; a cuff of doubled cloth with its rows of stitches, a tab to draw it tight, and a hem you can see the
thickness of. The light mesh is the same function at fewer points, so both share one page with nothing to unwrap."""
import numpy as np
from detail import noise
from shape import smooth

Y0, BAND, Y1 = 50.0, 46.0, 452.0   # the hem, the cuff's width, the top (inside the pilot's own sleeve)
IN = 30.0                          # how far the lining is made, inside the hem
THICK = 2.4
TAB = dict(y=Y0 + 23, h=10.5, a0=-0.55, a1=0.75)  # the cuff tab: middle, half height, from angle to angle (rad; 0 = the back of the arm)
# The page: its lower 36 % is the lining and the cuff, where the stitches are.
V_CUFF = 0.36
ELBOW = 262.0


def v_of(s):
    """Millimetres along the cloth (0 at the lining's end, IN at the hem) → v on the page."""
    cuff = IN + BAND + 6
    return np.where(s < cuff, s / cuff * V_CUFF, V_CUFF + (s - cuff) / (IN + Y1 - Y0 - cuff) * (1 - V_CUFF))


def s_of(v):
    cuff = IN + BAND + 6
    return np.where(v < V_CUFF, v / V_CUFF * cuff, cuff + (v - V_CUFF) / (1 - V_CUFF) * (IN + Y1 - Y0 - cuff))


def radii(y):
    """Half-axes of the sleeve's oval (front-back, side-side) at a height, and its middle line."""
    ys = [50, 96, 125, 200, 262, 330, 452]
    a = np.interp(y, ys, [28.5, 29.5, 38, 46, 49, 53, 56])
    b = np.interp(y, ys, [36.5, 37.5, 44, 50, 50, 54, 56])
    return a, b, np.interp(y, [0, 262], [2.0, 0.0])


def stitch(along, across, pitch=2.9, length=2.1, width=0.38):
    """A row of stitches: 1 on a stitch. `along` and `across` in mm."""
    k = (along / pitch) % 1.0
    return smooth(width, width * 0.45, np.abs(across)) * smooth(0, 0.08, k) * smooth(length / pitch, length / pitch - 0.08, k)


def surface(u, s, fine=True):
    """Points of the cloth for u (0..1 round the arm) and s (mm along, see v_of). Returns positions and what is where:
    thread (stitches), kind (0 cloth, 0.5 the tab's webbing, 1 hook-and-loop), fold depth for shading."""
    th = u * 2 * np.pi
    inside = s < IN
    q = THICK * 0.8
    turn = np.clip((s - IN) / q, -1, 1) * np.pi / 2
    y = Y0 + np.where(inside, np.maximum(IN - q - s, 0) * 0.9, np.maximum(s - IN - q, 0))
    a, b, zc = radii(y)
    arc = th * (a + b) / 2  # mm round, near enough
    band = smooth(BAND + 5, BAND - 3, y - Y0)
    free = 1 - band
    P3 = np.stack([np.cos(th) * 40, y * 0.6, np.sin(th) * 40], -1)
    # Gathered into the cuff: pleats that die away up the arm.
    ph = 2.2 * noise(P3, 70, 5)
    gather = (np.cos(th * 9 + ph + 1.3 * np.sin(th * 2)) * 0.5 + 0.5) ** 1.6 * 4.2 * np.exp(-np.maximum(y - Y0 - BAND, 0) / 55) * free
    # Hanging folds, slanting round the forearm and the upper arm; each has its own stretch of the arm.
    drape = np.zeros_like(y)
    for k, (turns, slope, amp, seed) in enumerate(((3, 0.021, 4.0, 1), (2, -0.016, 3.2, 2), (5, 0.03, 1.6, 3))):
        m = np.clip(noise(P3, 110, 20 + seed) * 1.6 + 0.35, 0, 1)
        w = np.sin(th * turns + y * slope * 2 * np.pi / 1.0 * 0.16 * turns + 2.5 * noise(P3, 90, 30 + seed) + seed)
        drape += amp * m * (0.5 + 0.5 * w) ** 1.5
    drape *= free * smooth(Y1 - 5, Y1 - 60, y)
    # The elbow: cloth crushed in the crook (towards -z), stretched smooth over the point (+z).
    crook = np.clip(-np.sin(th), 0, 1) ** 0.8
    el = np.exp(-((y - ELBOW) / 52) ** 2)
    crush = el * crook * 4.6 * (0.5 + 0.5 * np.sin((y - ELBOW) * 2 * np.pi / 17 + 1.8 * noise(P3, 50, 9) + th * 1.5)) ** 1.3
    drape *= 1 - 0.6 * el * np.clip(np.sin(th), 0, 1)
    small = 1.1 * noise(P3, 16, 6) + 0.5 * noise(P3, 6.5, 7) if fine else 0
    out = gather + drape + crush + small * free * 0.8
    # The hem: the cloth turns over a round edge and goes back up inside as the lining.
    # ---- the cuff: doubled cloth, a step where it ends, two rows of stitches; a tab across the back with its box of stitches.
    thread = np.zeros_like(y)
    kind = np.zeros_like(y)
    yc = y - Y0
    out = out + 1.0 * smooth(BAND + 1.2, BAND - 0.2, yc) * ~inside
    if fine:
        for row in (3.0, BAND - 3.2):
            t = stitch(arc, yc - row)
            thread = np.maximum(thread, t * ~inside)
            out = out - 0.22 * np.exp(-((yc - row) / 0.7) ** 2) * ~inside + 0.2 * t * ~inside
        d = (th + np.pi) % (2 * np.pi) - np.pi
        ta = (d - TAB["a0"]) * a  # mm along the tab from its sewn end
        tl = (TAB["a1"] - TAB["a0"]) * a
        ty = y - TAB["y"]
        tip = np.maximum(ta - (tl - TAB["h"]), 0)
        edge = np.maximum(np.abs(ty) - TAB["h"] * np.sqrt(np.clip(1 - (tip / TAB["h"]) ** 2 * 0.75, 0.05, 1)), np.maximum(-ta, ta - tl))
        on = smooth(0.25, -0.25, edge) * ~inside
        out = out + 1.5 * on
        kind = np.maximum(kind, 0.5 * on)
        # The tab's stitching: round its edge, and a crossed box at the sewn end.
        rim = stitch(np.where(np.abs(ty) > TAB["h"] - 2.6, ta, ty), edge + 1.5, 2.6, 1.9)
        box = (ta > 2) & (ta < 15) & (np.abs(ty) < TAB["h"] - 2)
        cross = np.minimum(np.abs((ta - 8.5) - ty * 0.72), np.abs((ta - 8.5) + ty * 0.72))
        xs = stitch(ty * 1.25, cross, 2.6, 1.9) * box
        thread = np.maximum(thread, np.maximum(rim * (edge < 0), xs) * on)
        out = out + 0.18 * np.maximum(rim * (edge < 0), xs) * on
        # Where the tab lands: a patch of loop tape, longer than the tab so it can be drawn tighter.
        la = ta - tl * 0.55
        loop = smooth(0.3, -0.3, np.maximum(np.abs(ty) - TAB["h"] - 1.5, np.maximum(-la, la - tl * 0.8))) * (1 - on) * ~inside
        out = out + 0.7 * loop + 0.12 * loop * noise(P3 * [1, 1.6, 1], 0.9, 12)
        kind = np.maximum(kind, loop)
        thread = np.maximum(thread, stitch(ta, np.abs(np.abs(ty) - TAB["h"] - 0.4) - 0.0, 2.6, 1.9) * loop * 0.0)
        # The long seam down the under side of the arm: felled, two rows.
        sd = ((th - np.pi / 2 + np.pi) % (2 * np.pi) - np.pi) * b
        out = out + 0.55 * smooth(4.2, 3.4, np.abs(sd)) * free
        for row in (-2.6, 2.6):
            t = stitch(y, sd - row) * free
            thread = np.maximum(thread, t)
            out = out - 0.2 * np.exp(-((sd - row) / 0.7) ** 2) * free + 0.18 * t
    yy = y - THICK * 0.5 * np.cos(turn)
    rr = out * smooth(-0.2, 1.0, np.sin(turn)) - THICK * 0.5 * (1 - np.sin(turn))
    # Outwards: the oval's normal.
    nx, nz = np.cos(th) / a, np.sin(th) / b
    nl = np.hypot(nx, nz)
    P = np.stack([a * np.cos(th) + rr * nx / nl, yy, zc + b * np.sin(th) + rr * nz / nl], -1)
    return P, dict(thread=thread, kind=kind, fold=out, inside=inside, arc=arc, y=y, band=band)


def grid(nu, ss, fine):
    """A closed tube of quads: nu points round, at the given distances along. Returns points, faces, uv per face corner, marks."""
    u = np.arange(nu + 1) / nu
    U, S = np.meshgrid(u, ss, indexing="ij")
    P, mk = surface(U, S, fine)
    idx = np.arange((nu + 1) * len(ss)).reshape(nu + 1, len(ss))
    # Winding so that the cloth faces outwards (and, beyond the hem, into the sleeve).
    F = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    uv = np.stack([U, v_of(S)], -1)
    return P.reshape(-1, 3), F, uv.reshape(-1, 2), {k: v.reshape(-1) for k, v in mk.items()}


def weights(P, bones):
    """Cloth follows the forearm, takes a share of the hand's turn near the cuff, and bends at the elbow in two steps."""
    y = P[:, 1]
    W = np.zeros((len(P), len(bones)))
    tw = 0.62 * smooth(205, 60, y)
    sh = smooth(ELBOW - 34, ELBOW + 34, y)
    half = 0.62 * np.exp(-((y - ELBOW) / 24) ** 2)
    W[:, bones.index("foreTwist")] = tw * (1 - sh)
    W[:, bones.index("elbow")] = (1 - tw) * (1 - sh) * (1 - half)
    W[:, bones.index("shoulder")] = sh * (1 - half)
    W[:, bones.index("elbowHalf")] = half * (1 - tw * (1 - sh))
    return W / W.sum(1, keepdims=True)
