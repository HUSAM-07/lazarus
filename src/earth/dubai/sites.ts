/** Local metres. North follows the coast towards the airport, the Gulf lies to the west. */
export const DXB = { x: 2300, z: -4590, y: 6.16 };
export const DXB_CAR = { x: 2355, z: -4590, y: 6.16, angle: -Math.PI / 2 };
export const DUBAI_SITES = [
  { name: "Burj Khalifa", mark: "K", x: 0, z: 0 },
  { name: "Dubai Frame", mark: "F", x: 810, z: -2320 },
  { name: "Burj Al Arab", mark: "B", x: -1720, z: 2770 },
  { name: "Palm Jumeirah", mark: "P", x: -2480, z: 4700 },
  { name: "Dubai Marina", mark: "M", x: -320, z: 7000 },
  { name: "Dubai International", mark: "D", ...DXB },
];

// Centres of the two pedestrian courts. Storefronts face south. The road is
// beyond the parking bays, leaving an uninterrupted pedestrian strip.
export const COURTS = [
  { x: 0, z: 273, name: "Burj promenade", mark: "B" },
  { x: -438, z: 7009, name: "Marina Walk", mark: "M" },
];
export const STORES = [
  {name:"Saffron House", arabic:"بيت الزعفران", trade:"COFFEE  /  DATES", item:"cardamom coffee", colour:0x15413d},
  {name:"Paper Sun", arabic:"شمس من ورق", trade:"BOOKS  /  PRINTS", item:"creek postcard", colour:0x943e25},
  {name:"Tide & Timber", arabic:"المد والخشب", trade:"BOATS  /  CHARTS", item:"harbour chart", colour:0x183653},
  {name:"Lemon Leaf", arabic:"ورق الليمون", trade:"FRUIT  /  JUICE", item:"lime and mint", colour:0x586126},
].map((shop,i)=>({...shop, x:COURTS[i>>1].x+(i%2?7:-7),z:COURTS[i>>1].z,mark:["C","P","T","J"][i]}));
export const GULF_CARS = COURTS.flatMap((c,i)=>[-1,1].map(side=>({
  name: (i?"Marina":"Burj") + (side<0?" West GT":" East GT"),
  x:c.x+side*8,z:c.z+18,y:6.13,angle:-Math.PI/2,
})));
