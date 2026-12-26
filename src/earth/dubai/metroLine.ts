// Red Line, RTA station order R13–R37. The elevated alignment and station
// entrances are fitted to the game's compressed coast, in local metres.
// https://rta.ae/wps/portal/rta/ae/public-transport/metro-stations-map?lang=en
export const FLOOR=25, OFFSET=5.65, PITCH=17.5, DWELL=16;
type Point={x:number;z:number};
export type Direction=1|-1;
function node(x:number,z:number,dx:number,dz:number){
  const l=Math.hypot(dx,dz);
  return {x,z,dx:dx/l,dz:dz/l,angle:Math.atan2(-dx,-dz),s:0};
}
function station(n:number,name:string,arabic:string,x:number,z:number,dx:number,dz:number,ex=x,ez=z+14,turn=0){
  return {...node(x,z,dx,dz),code:"R"+n,name,arabic,entrance:{x:ex,z:ez,turn}};
}
export type Stop=ReturnType<typeof station>;
const crossingNode=node(5,-4510,.46,1);
const route=[
  node(2990,-4578,-1,0),
  station(13,"Airport Terminal 3","المطار مبنى 3",2551,-4578,-1,0,2551,-4624,Math.PI),
  node(2210,-4487,-1,0),
  station(14,"Airport Terminal 1","المطار مبنى 1",1575,-4486,-1,0,1575,-4491),
  station(15,"Al Garhoud","القرهود",696,-4486,-1,0,696,-4450),
  node(-350,-4560,-1,-.4),
  node(-1020,-5240,0,-1),
  station(16,"City Centre Deira","سيتي سنتر ديرة",-1000,-5780,.1,-1,-1020,-5780),
  station(17,"Al Rigga","الرقة",-880,-6500,.25,-1,-856,-6500),
  station(18,"Union","الاتحاد",-495,-6930,1,0,-343,-7041),
  station(19,"BurJuman","برجمان",-264,-6160,0,1,-242,-6160),
  station(20,"ADCB","أبوظبي التجاري",-210,-5110,.25,1,-180,-5110),
  crossingNode,
  station(21,"max","ماكس",627,-2530,-1,.58,777,-2372),
  station(22,"World Trade Centre","المركز التجاري العالمي",-250,-1890,-1,.92,-181,-1890),
  station(23,"Emirates Towers","أبراج الإمارات",-430,-1310,-.07,1,-408,-1310),
  station(24,"Financial Centre","المركز المالي",-396,-753,.09,1,-377,-753),
  station(25,"Burj Khalifa / Dubai Mall","برج خليفة / دبي مول",-356,-92,.085,1,132,-86),
  station(26,"Business Bay","الخليج التجاري",-295,476,.1,1,-265,476),
  node(-214,1120,.15,1),
  station(29,"GARMIN","جارمن",-68,1950,.3,1,-44,1950),
  station(31,"Equiti","إكويتي",317,2910,.23,1,340,2910),
  station(32,"Mall of the Emirates","مول الإمارات",229,3850,-.15,1,247,3850),
  station(33,"InsuranceMarket","إنشورنس ماركت",44,4380,-.15,1,22,4380),
  station(34,"Dubai Internet City","مدينة دبي للإنترنت",-92,5370,-.12,1,-120,5370),
  station(35,"Al Fardan Exchange","الفردان للصرافة",-155,5990,-.1,1,-180,5990),
  station(36,"Sobha Realty","شوبا العقارية",-211,6570,-.04,1,-234,6595),
  station(37,"DMCC","مركز دبي للسلع المتعددة",-221,7020,0,1,-415,7006),
  node(-216,7520,.08,1),
];
export const STOPS=route.filter((r):r is Stop=>"code" in r);
export const LAST=STOPS.length-1;
export const tracks:ReturnType<typeof node>[]=[];
const cells=new Map<number,Point[]>(),cell=(x:number,z:number)=>Math.floor(x/128)*4096+Math.floor(z/128);
function add(p:ReturnType<typeof node>){
  const a=tracks.at(-1);
  p.s=a?a.s+Math.hypot(p.x-a.x,p.z-a.z):0;
  tracks.push(p);
  const key=cell(p.x,p.z);
  let list=cells.get(key);if(!list)cells.set(key,list=[]);list.push(p);
}
const along=(a:typeof route[number],s:number)=>node(a.x+s*a.dx,a.z+s*a.dz,a.dx,a.dz);
// Keep a full train straight along each screen-door bank. Cubic transitions
// between tangent sections are indexed by arc length, not by spline time.
add(route[0]);
for(let i=1;i<route.length;i++){
  const b=route[i],a=tracks.at(-1)!,station="code" in b;
  const end=station?along(b,-66):b;
  const length=Math.hypot(end.x-a.x,end.z-a.z);
  const l=length*.39, c=along(a,l),d=along(end,-l),count=Math.ceil(length/11);
  for(let j=1;j<count;j++){
    const t=j/count,u=1-t;
    const value=(k:"x"|"z")=>u**3*a[k]+3*t*u*u*c[k]+3*t*t*u*d[k]+t**3*end[k];
    const delta=(k:"x"|"z")=>u*u*(c[k]-a[k])+2*u*t*(d[k]-c[k])+t*t*(end[k]-d[k]);
    add(node(value("x"),value("z"),delta("x"),delta("z")));
  }
  add(end);
  if(station)for(let j=-5;j<=6;j++)add(j===0?b:along(b,11*j));
}
// Grade separation where the airport spur crosses the southbound alignment.
const crossing=crossingNode.s;
export function railY(s:number){
  const distance=Math.abs(s-crossing);
  return distance>=470?FLOOR:FLOOR+4.5*(1+Math.cos(distance*Math.PI/470));
}
export function sampleRail(s:number){
  let i=0,j=tracks.length-1;
  while(j-i>1){const m=(i+j)>>1;if(tracks[m].s<=s)i=m;else j=m;}
  const a=tracks[i],b=tracks[j],u=(s-a.s)/(b.s-a.s);
  return node(a.x+(b.x-a.x)*u,a.z+(b.z-a.z)*u,a.dx+(b.dx-a.dx)*u,a.dz+(b.dz-a.dz)*u);
}
/** The inner rail runs a shorter arc. Solve each coupler on its own
 * centreline so the gangways stay joined around the tight Deira bend. */
export function carPose(s:number,k:Direction){
  const p=sampleRail(s);
  p.s=s;p.x-=k*OFFSET*p.dz;p.z+=k*OFFSET*p.dx;
  return p;
}
export function coupledCar(a:ReturnType<typeof carPose>,k:Direction,step:Direction){
  const sign=k*step;
  let distance=PITCH;
  for(let i=0;i<2;i++){
    const b=carPose(a.s+sign*distance,k);
    distance+=PITCH-Math.hypot(b.x-a.x,b.z-a.z);
  }
  return carPose(a.s+sign*distance,k);
}
export function railClearance(x:number,z:number,pad:number){
  const r=pad+16;
  for(let i=Math.floor((x-r)/128);i<=Math.floor((x+r)/128);i++)
    for(let j=Math.floor((z-r)/128);j<=Math.floor((z+r)/128);j++){
      const list=cells.get(i*4096+j);if(!list)continue;
      for(const p of list)if((p.x-x)**2+(p.z-z)**2<r*r)return true;
    }
  for(const {entrance:p} of STOPS)if(Math.abs(p.x-x)<pad+9&&Math.abs(p.z-z)<pad+9)return true;
  return false;
}
export function nearestStation(p:Point,entrance=false){
  let best=-1,d=Infinity;
  for(let i=0;i<=LAST;i++){
    const q=entrance?STOPS[i].entrance:STOPS[i],r=(p.x-q.x)**2+(p.z-q.z)**2;
    if(r<d){d=r;best=i;}
  }
  return best;
}
export function localPoint(a:Stop,x:number,z:number){
  return {x:a.x-x*a.dz-z*a.dx,z:a.z+x*a.dx-z*a.dz};
}
export function paintMetro(g:CanvasRenderingContext2D,x=0,z=0,span=32000){
  g.save();g.lineJoin="round";g.lineCap="round";g.strokeStyle="#ec534e";
  g.lineWidth=Math.max(4,span*.007);g.beginPath();let joined=false;
  for(const p of tracks){
    if(Math.abs(p.x-x)>span*.6+30||Math.abs(p.z-z)>span*.6+30){joined=false;continue;}
    if(joined)g.lineTo(p.x,p.z);else g.moveTo(p.x,p.z);
    joined=true;
  }
  g.stroke();g.lineWidth=Math.max(1.6,span*.005);g.fillStyle="#fff7e6";
  for(const a of STOPS){
    if(Math.abs(a.x-x)>span*.6+20||Math.abs(a.z-z)>span*.6+20)continue;
    g.beginPath();g.arc(a.x,a.z,Math.max(7,span*.013),0,Math.PI*2);g.fill();g.stroke();
  }
  g.restore();
}
