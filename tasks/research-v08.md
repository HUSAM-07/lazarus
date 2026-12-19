# v0.8 research notes (numbers used in code)

Lunar EVA
- g = 1.62 m/s² (NSSDC moon fact sheet).
- Suited walk→lope transition Fr* ≈ 0.36 (Carr & McGee 2009) → v* ≈ 0.74 m/s with leg length 0.95 m.
- Gaits: walk (Apollo 11), lope/skip (later crews), two-foot hop rare. Lope 1.2–2.2 m/s, cap ~3 m/s.
- Stride up to 2× longer, cadence up to 2× lower than Earth; strong forward lean; stiff knees,
  arms forward (NASA TN D-3363).
- Stopping took 2–3 steps (ALSJ gaits page): braking friction-limited ≈ μg ≈ 0.8 m/s².
- 0.5 m jump: v0 = 1.27 m/s, airtime 1.57 s. Hop apex h = g t²/8.
- Backward falls happened after high jumps (Armstrong, Duke).

Suit (A7L / xEMU / AxEMU)
- PLSS 0.66 × 0.46 × 0.25 m; chest display & control box; bearings at neck, shoulders, wrists, waist, hips;
  bellows joints; gold visor + eyeshades over clear bubble; commander red bands (Apollo 13+);
  overboots with ribbed soles; AxEMU flight suit white with grey elbow patches, red trim.

Flag
- Telescoping pole + top crossbar; driven in until a ring 0.46 m from the bottom met the ground;
  "waving" = undamped planting motion + packing creases.

ISS docking
- Approach ellipsoid 4 × 2 × 2 km; keep-out sphere 200 m radius.
- Dragon hold points: 400 m, 220 m (on axis), 20 m (go/no-go), hands-off < 5 m.
- ATV corridor cone 4°; typical ±5–15° → game 10° half-angle.
- Shuttle range-rate rule ρ̇ = 0.001 ρ (too slow for a game; we use k ≈ 0.01–0.02 s⁻¹).
- IDSS contact: closing 0.05–0.10 m/s, lateral ≤ 0.10 m, lateral rate ≤ 0.04 m/s, angle ≤ 4°, rates ≤ 0.2°/s.
- Apollo (looser): closing 0.03–0.30 m/s, lateral ≤ 0.30 m, angle ≤ 10°.
- Autopilot: glideslope v_cmd = −clamp(kρ, v_contact, v_max), a = Kv (v_cmd − ρ̇); lateral PD with
  Kd = 2√Kp (ωn 0.3 → Kp 0.09, Kd 0.6); only close when |e| < tan(10°)ρ + 0.1.

Landing
- LM envelope: vertical ≤ 3.05 m/s (≤ 2.13 with 1.22 horizontal), slope ≤ 12°.
- Artemis landing zone 100 × 100 m, slope < 10°; concept pad 15 m surface on 20 m foundation.
- Vacuum dust: ballistic sheet 1–3° above the ground, no billowing.

Guns
- Layers: mechanical tick (just before), crack (3–5 kHz, 15–25 ms), body (180→90 Hz, 40–60 ms),
  sub (110→45 Hz, ~80 ms), short dry tail; pitch ±10 %; trauma-based shake; flash 1–2 frames.
