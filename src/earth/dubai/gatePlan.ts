export const DXB_GATE_HALL={x0:2480,x1:2721,north:-4730,south:-4634,floor:6.22,eave:20.19,entrance:2551} as const;

/** Ground level under the skylight, facing the departure lounges. */
export const DXB_GATES_SPAWN={x:2619,y:DXB_GATE_HALL.floor,z:-4674,heading:0} as const;
export const DXB_A380_GATE={x:2623,y:DXB_GATE_HALL.floor,z:-4717} as const;

export const DXB_GATE_PLAN=[
  {x:2512,id:"A1",city:"London Heathrow",ar:"لندن هيثرو",flight:"EK 003",time:"14:30",status:"BOARDING"},
  {x:2575,id:"A2",city:"Singapore",ar:"سنغافورة",flight:"EK 354",time:"14:45",status:"GATE OPEN"},
  {x:DXB_A380_GATE.x,id:"A3",city:"Dubai sightseeing",ar:"جولة دبي",flight:"EK 380",time:"15:00",status:"BOARDING"},
  {x:2686,id:"A4",city:"Sydney",ar:"سيدني",flight:"EK 414",time:"15:15",status:"GATE OPEN"},
] as const;
