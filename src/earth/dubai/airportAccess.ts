import type {SolidGrid} from "../city/solids";
import {solid} from "./landmarkBuildings";
import {Batch,asphalt,bright,glass,rectangle,silver,skin} from "./landmarkKit";

/** The arrivals lane from the T3 kerb to P2, adjacent to the spacecraft pad. */
export function airportAccess(b:Batch,grid:SolidGrid){
  const white=skin(0xebe4d4),yellow=skin(0xeeb73d),teal=skin(0x126864),dark=skin(0x344349);
  const rail=skin(0x778585,2),tile=skin(0xccc5b4),leaf=skin(0x557832,7);
  b.top(rectangle(2423,-4562,146,141),6.113,tile);
  b.top(rectangle(2397,-4589,20,19),6.24,asphalt);
  for(const side of [-1,1]){
    const x=2397+side*10.9;
    b.box(x,-4572,1.71,38,6.12,6.5,white,0,teal);
    b.box(x,-4572,1.29,37.3,6.45,6.84,leaf);
    for(let i=0;i<4;i++){
      const z=-4586+i*9.5;b.palm(x,z,6.75,5.15+(i%2)*1.3,i*1.43);
      b.box(x,-4583+i*9.5,1.81,.19,6.55,6.92,bright);
    }
    solid(grid,x,-4572,1.7,38,6.1,6.83);
    for(let j=0;j<3;j++){
      const z=-4514+44*j;
      const xx=(j===2?2392:2397)+side*13.8;
      b.cylinder(xx,z,.16,.086,6,14,rail,8);
      b.beam([xx,14,z],[xx-side*3,14.53,z],.08,silver);
      b.box(xx-side*3,z,1.35,.42,14.42,14.57,bright,0,rail);
      if(j!==1)b.palm(xx+side*4,z-5,6,7.7,side+j);
    }
  }
  for(let i=0;i<8;i++){
    const x=2389+i*2.2;
    b.cylinder(x,-4590,.124,.11,6.15,7,rail,8);
    b.cylinder(x,-4590,.126,.126,6.75,6.89,yellow,8);
  }
  // A marked accessible crossing continues out to the arrivals doors.
  for(let j=0;j<12;j++){
    b.top(rectangle(2397-8.95+j*1.59,-4543,.79,5.35),6.436,white);
  }
  b.top(rectangle(2394.2,-4579,3.78,8.28),6.415,teal);
  for(const x of [2392.31,2396.09])b.strip([x,-4583.14],[x,-4574.86],.067,6.434,white);
  b.strip([2392.31,-4583.14],[2396.09,-4583.14],.067,6.434,yellow);
  for(const s of [-1,1]){
    b.strip([2394.2,-4571],[2394.2+s*.77,-4572],.14,6.44,white);
    b.strip([2394.2,-4566],[2394.2+s*.77,-4567],.14,6.44,white);
  }
  // Shaded taxi waiting bays. Keep the whole length of the slip road clear.
  for(const [x,z] of [[2415,-4573],[2416,-4443],[2376,-4452]]){
    b.box(x,z,6,27,6.08,6.28,tile);
    b.box(x,z,6.65,27.8,10.58,10.83,teal,0,silver);
    b.box(x,z,6.5,27.72,10.27,10.6,white);
    for(const j of [-11,-4,4,11]){
      b.box(x,z+j,.36,.36,6,10.42,rail);
      for(const s of [-1,1]){
        b.beam([x,9.1,z+j],[x+s*2.62,10.32,z+j],.108,white);
        b.box(x+s*1.22,z+j,.66,3.2,6.64,6.73,dark);
        b.box(x+s*.84,z+j,.085,3.21,6.73,7.24,silver);
        b.box(x+s*2.52,z+j,.17,6.6,10.21,10.27,bright);
      }
    }
    solid(grid,x,z,2.9,25,6.25,7.23);
    b.box(x,z-13,3.2,.26,6.25,9.3,glass);
  }
}
