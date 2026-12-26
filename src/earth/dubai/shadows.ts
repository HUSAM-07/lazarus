import type {ShadowLayer,ShadowPlan} from "../light/shadows";

/**
 * Where Dubai's baked shadows are kept (see light/shadows.ts; u runs towards the sun, v across it).
 * The built-up strip is 5.4 km deep and follows the coast, which crosses the sun's direction at a slant: with
 * this lean three maps end to end hold it from the Marina to the airport, 3.2 × 2.2 m a texel.
 */
const LEAN=-.27,LONG=5000;
const strip=(from:number):ShadowLayer=>{
  const v=from+LONG/2;
  return {u:-1180+LEAN*v,v,su:5700,sv:LONG,lean:LEAN,passes:10,from:3,casters:true};
};
const open=(size:number,passes:number,from:number):ShadowLayer=>({u:0,v:0,su:size,sv:size,lean:0,passes,from,casters:false});
export const DUBAI_SHADOWS:ShadowPlan={flat:true,layers:[
  strip(-3200),          // Downtown, Jumeirah
  strip(1800),           // Zabeel, Deira, the airport
  strip(-8200),          // Al Barsha, the Marina
  {u:0,v:-500,su:12800,sv:20800,lean:0,passes:9,from:4,casters:true}, // the whole metropolis and the Palm
  open(36000,1,5),open(260000,1,-1),
]};
