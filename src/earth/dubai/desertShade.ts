/** Orientation, grain and fine relief of the Arabian dune field. */
export const DESERT_SAND_GLSL=/* glsl */`
  float sandHash(vec2 p) {
    return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
  }
  float sandNoise(vec2 p) {
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(sandHash(i),sandHash(i+vec2(1,0)),f.x),
               mix(sandHash(i+vec2(0,1)),sandHash(i+vec2(1,1)),f.x),f.y);
  }
  float sandGrain(vec2 p) {
    float w=max(fwidth(p.x),fwidth(p.y));
    return mix(sandNoise(p),.5,smoothstep(.32,1.26,w));
  }
  float sandRipple(float p) {
    float span=abs(fwidth(p));
    return 1.-smoothstep(.10,.46,span);
  }
  vec3 sandAlbedo(vec2 wp,vec3 n,float altitude,float farDist,inout vec3 normal) {
    const vec2 across=vec2(.932,.362), along=vec2(-.362,.932);
    vec2 q=wp-vec2(12630.,1600.);
    float u=dot(q,across),v=dot(q,along);
    float wind=sin(v*.0023+1.2*sin(u*.0011));
    float dust=sandNoise(vec2(u*.00219,v*.00331)+wind*.8);
    float layers=sandGrain(vec2(u*.062+wind*1.9,v*.007))+sandGrain(vec2(u*.143+v*.016,v*.021))*.54;
    float bottom=1.-smoothstep(5.,47.,altitude);
    float bare=bottom*smoothstep(.982,.999,n.y)*(.2+.5*dust);
    vec3 tan=mix(vec3(.65,.377,.192),vec3(.74,.50,.321),dust*.68);
    tan=mix(tan,vec3(.52,.257,.116),smoothstep(.56,1.29,layers)*(.32+.32*(1.-n.y)));
    tan=mix(tan,vec3(.69,.565,.368),bare);

    // Ripples elongate along the crest, fork with a second wind direction,
    // and lose contrast as their spacing approaches a pixel.
    if(farDist<290.){
      float scallop=sandNoise(vec2(u*.025+1.7,v*.072));
      float uv=u+1.7*sin(v*.041+wind)+.38*sin(v*.376+u*.029);
      float p=uv*2.35+scallop*3.5+.19*sin(v*1.6+u*.018);
      float p2=(u*.923+v*.384)*3.95+.41*sin(v*.24+u*.14);
      float mixWind=.23*smoothstep(.32,.81,scallop);
      float detail=(1.-smoothstep(110.,290.,farDist));
      float ridge=sin(p*6.283185307)*sandRipple(p)*detail;
      float cross=sin(p2*6.283185307)*sandRipple(p2)*detail;
      float granular=sandGrain(wp*48.)*.53+sandGrain(wp*14.1)*.47-.5;
      float fine=1.-smoothstep(9.,28.,farDist);
      float shadow=.048*ridge*(1.-mixWind)+.022*cross*mixWind;
      tan*=(1.+shadow+granular*(.10+.15*fine));
      vec2 lean=across*ridge*.123+vec2(.7207,.6933)*cross*.12*mixWind;
      normal=normalize(n-vec3(lean.x,0.,lean.y));
    }
    return tan;
  }
`;
