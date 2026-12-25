/** Gameplay damage is based on closing speed along the contact normal. Side scrapes
 * and parking nudges can shake the camera without consuming a car's working life. */
export const crashDamage = (speed: number) => Math.min(1, (Math.max(0, speed - 3.5) / 20) ** 2);

export interface ShotPoint { x: number; y: number; z: number }

export { localBoxFraction as boxFraction } from "../flight/segment";
