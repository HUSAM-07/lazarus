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
