Flight contract (main wires this into the game loop):

```ts
export interface AirEvents {
  touchdown(vs: number, kind: GroundKind): void;      // settled contact begins
  crash(reason: string): void;                         // fatal
  damage(points: number, shake: number): void;
  toast(title: string, text?: string, big?: boolean): void;
  boom(): void;                                        // crossing Mach 1
}
export interface AirTelemetry {
  airspeed: number; mach: number; asl: number; agl: number; vs: number;   // m/s, m
  aoa: number; slip: number; g: number;                                    // deg, deg, load factor (what the pilot feels)
  q: number; density: number;                                              // Pa, kg/m³
  heat: number; skin: number;                                              // 0..1 heating rate for FX, skin temperature K
  stall: number; hover: number;                                            // 0..1
  pitch: number; bank: number; heading: number; flightPath: number;        // deg
  throttle: number; airbrake: number; gear: number; thrust: number;
  landed: boolean; afloat: boolean; surface: GroundKind; assist: string;   // assist: label of the active flight mode
}
export class AirFlight implements Craft {
  constructor(ground: Ground, solids: Solids, feet: Vector3[], events: AirEvents);
  readonly tele: AirTelemetry;
  gearDown: boolean;
  autopilot: "off" | "approach" | "hover";
  enter(position: Vector3, quaternion: Quaternion, velocity: Vector3): void;
  update(dt: number, input: Input): void;               // all physics, contact included
}
```
