import type {Group,Object3D,PerspectiveCamera,Vector3} from "three";
import type {Input} from "../../engine/input";
import type {Person} from "../../person";

export interface Excursion {
  readonly group:Group;
  readonly shadowCaster?:Object3D;
  readonly position:Vector3;
  readonly velocity:Vector3;
  readonly heading:number; // radians clockwise from -Z
  readonly agl:number;
  readonly throttle?:number;
  /** Return a boarding prompt in range, otherwise empty. */
  prompt(p:Vector3):string;
  /** A quick start resets to the home dock or runway. */
  board(quickStart:boolean):void;
  /** The shared player model can sit at an exposed helm. */
  takePilot?(pilot:Person):void;
  /** Advance the vehicle. Return a safe shore/apron point to exit when G is pressed. */
  tick(dt:number,input:Input):Vector3|undefined;
  camera(camera:PerspectiveCamera,dt:number):void;
  /** Current controls/telemetry shown by the shared HUD. */
  readonly status:string;
  /** Leave on mission change; hide HUD, reset any effects. */
  reset():void;
  dispose():void;
}
