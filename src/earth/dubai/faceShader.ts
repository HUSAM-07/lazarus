export const DUBAI_VERTEX_GLSL = /* glsl */ `
#ifdef DUBAI_RESIDENT
attribute vec4 aExpression;
attribute vec4 aLook;
uniform vec4 uDubaiSkin[8];
uniform vec4 uDubaiHair[8];
flat varying vec4 vExpression;
flat varying vec2 vGaze, vView;

// Fit hair in scalp coordinates. Each row has its own hairline, silhouette,
// part and lift. The same fit also moves the little locks above the surface.
float shapeDubaiHair(inout vec3 p, int id, bool rootsOnly) {
  float a = aUv.x * 6.2831853, c = cos(a), z = -sin(a);
  float f = aUv.y >= 2.0 ? aUv.y - 2.0 : aUv.y;
  float roots = 1.0 - smoothstep(.01, .44, f);
  float crown = sin(1.5707963 * min(f, 1.0));
  float spread = sin(3.1415927 * min(f, 1.0));
  float front = smoothstep(.12, .91, c);
  float temples = smoothstep(.20, .67, c) * (1.0 - smoothstep(.67, .94, c));
  float back = smoothstep(.20, .93, -c);
  float fringe = 0.0, top = 0.0, body = 0.0, sweep = 0.0, nape = 0.0;
  float ripple = sin(a * 9.0 + f * 12.0) * sin(a * 5.0 - f * 16.0);
  if (id == 0) { // Mariam, center-parted and gathered high.
    fringe = .004 * front + .006 * temples - .0035 * exp(-z*z*44.);
    top = .001; body = -.001; nape = -.009;
  } else if (id == 1) { // Omar, brushed up and away from a side part.
    fringe = .012 * front + .008 * temples - .009 * front * smoothstep(-.82, .13, z);
    top = .013 + .015 * spread * front * smoothstep(-.30, .80, z);
    body = .010 * front + .001; sweep = .010;
  } else if (id == 2) { // Ravi, low sides with tight waves across the top.
    fringe = -.003 * front + .014 * temples;
    top = .003 + .009 * spread * front;
    body = .003 + .006 * ripple; nape = .012;
  } else if (id == 3) { // Noor, curls sweeping across her temples.
    fringe = -.010 * front * smoothstep(-.82, .7, z) - .003 * temples + .0045 * ripple;
    top = .015; body = .011 + .004 * ripple;
    sweep = -.007; nape = -.008;
  } else if (id == 4) { // Salim, close-cropped silver with a receding hairline.
    fringe = .012 * front + .016 * temples;
    top = .001; body = -.001; nape = .018;
  } else if (id == 5) { // Leila, brushed from an off-center part into a low bun.
    fringe = .004 * front + .007 * front * smoothstep(-.47, .30, z) - .007 * temples + .002*ripple;
    top = -.002 + .007*front*spread; body = .003 + .006*spread*front; sweep = -.012; nape = -.014;
  } else if (id == 6) { // Asha, a compact coil pattern with a tapered nape.
    fringe = .004 * ripple - .004 * front - .003 * temples;
    top = .005; body = .012 + .004 * ripple; nape = .006;
  } else { // Dani, an asymmetric short crop brushed forward.
    fringe = -.010 * front * smoothstep(-.68, .75, z) + .012 * temples;
    top = .012 + .015 * spread * front * smoothstep(-.55, .50, z);
    body = .007 * front + .002; sweep = .013; nape = .006;
  }
  // Every hairline feathers into the nape and has a small sideburn before
  // the ear, deepest on the three shorter styles.
  float sideburn = smoothstep(.09, .25, c) * (1.0 - smoothstep(.26, .42, c));
  float aboveEar = 1.0 - smoothstep(.04, .26, abs(c + .04));
  float shortCut = id == 1 || id == 2 || id == 7 ? 1.0 : .48;
  // A soft, irregular temple outline avoids a continuous helmet edge.
  float babyHair = sin(a*37.0)*sin(a*21.0) + .6*sin(a*61.0);
  float edge = fringe + back * nape + aboveEar * .003 - sideburn * mix(.017, .029, shortCut)
               + .0019*babyHair*(.4+.6*front);
  #ifdef DUBAI_VISITOR
  edge += id==0 || id==3 ? -.024*back : 0.0;
  #endif
  if (rootsOnly) return edge;
  // Slide the hairline along the skull's changing radius. In particular
  // the lifted edges of a receding hairline must still meet the forehead.
  float slope = .06 + .53*smoothstep(1.651,1.725,position.y + .5*edge);
  slope -= .43*(1.-smoothstep(1.553,1.620,position.y));
  float wisp = aUv.y >= 2.0 ? .0008 * ripple : 0.0;
  float fit = -edge*slope - .001*temples - .0012;
  // Close the roots behind the sideburns and clear the ear helix.
  fit -= .006*(1.-smoothstep(.12,.36,abs(c)))*(1.-smoothstep(1.642,1.663,position.y));
  float templeFade = smoothstep(.02,.44,abs(c));
  fit -= .011*(1.-smoothstep(.16,.49,abs(c)))*(1.-smoothstep(1.633,1.660,position.y));
  // Converge all meridians to one point. Round off the top as the
  // section approaches the pole, including a short crown on low detail.
  float pole = smoothstep(1.735,1.774,position.y);
  top *= 1.-.28*(1.-templeFade)*(1.-pole);
  p.y -= .0065*pole;
  // The ring under the crown carries the part. Let both sides of the
  // part round over it, so the meridians do not form a point.
  p.y += .0046*smoothstep(1.73,1.761,position.y)*(1.-smoothstep(1.761,1.775,position.y));
  // Keep the top layer of the crop above the skull as the bands converge.
  body += .0025 * (1. - front) * smoothstep(1.66,1.71,position.y);
  body *= .62+.38*templeFade;
  p.y += roots * edge + crown * top + spread * (.0015 * ripple + wisp);
  p.xz += vec2(c, z) * (spread * body + roots * fit + wisp);
  p.z += sweep * crown * spread;
  return edge;
}

void poseResidentHead(inout vec3 p, float bone, int id) {
  float open = pow(clamp(aExpression.y,0.,1.),1.35), roundMouth = aExpression.z, smile = .55*aExpression.w;
  float width = id == 3 ? .975 : id == 4 || id == 7 ? 1.06 : id == 5 ? 1.015 : 1.0;
  float headLength = id == 0 || id == 3 ? .955 : id == 4 ? 1.018 : id == 5 || id == 6 ? .947 : .978;
  float head = smoothstep(1.47, 1.545, p.y);
  float lowerFace = 1.0-smoothstep(1.531, 1.623, p.y);
  float cheekY = (p.y-1.604)/.044;
  float cheek = exp(-cheekY*cheekY) * smoothstep(.023,.073,abs(p.z));
  float jawWidth = id==2||id==4 ? .027 : id==0||id==3||id==5 ? -.074 : id==7 ? .015 : -.015;
  p.z *= mix(1.0, width + lowerFace*jawWidth, head);
  p.x += head*cheek*(id==0||id==3||id==6 ? .004 : id==5 ? .002 : -.001);
  if (bone==5.0) {
    // Keep the crown inside the shortest haircut even for low detail.
    p.y-=.008*smoothstep(1.724,1.769,p.y);
    vec2 bridge=vec2((p.y-1.605)/.034,p.z/.025);
    float nose=exp(-dot(bridge,bridge))*smoothstep(.075,.102,p.x);
    p.x+=nose*(id==2||id==4 ? .003 : id==0||id==5 ? -.003 : 0.);
    float chin=exp(-pow(abs((p.y-1.528)/.017),2.))*smoothstep(.045,.08,p.x);
    p.x+=chin*(id==3||id==0||id==6 ? -.004 : id==2||id==7 ? .003 : 0.);
  }
  p.y += (p.y - 1.63) * (headLength - 1.0) * head;
  if (bone == 5.0) {
    // The lower jaw hinges near the ear. Round vowels push the lips forward.
    float jaw = (1.0 - smoothstep(1.535, 1.581, p.y)) * smoothstep(1.478, 1.522, p.y);
    float front = smoothstep(-.004, .069, p.x);
    float muzzle = front * exp(-pow(abs((p.y - 1.562) / .021), 2.0) - pow(abs(p.z / .035), 2.0));
    p.y -= .009 * open * jaw * mix(.45, 1.0, front);
    float browLift = .0028*open + .0024*smile - .0011*aLook.w;
    float brow = exp(-pow(abs((position.y-1.66)/.014),2.) - pow(abs((abs(p.z)-.028)/.023),2.));
    p.y += front*browLift*brow*(1.+.15*sign(p.z));
    p.x += front*smile*cheek*.004;
    p.z *= 1.+muzzle*(.033*smile-.052*roundMouth);
    p.x += (.005 * roundMouth - .002 * open) * muzzle - .004 * open * jaw * front;
    p.y += .0035 * smile * front * exp(-pow(abs((p.y - 1.581) / .025), 2.0) - pow(abs((abs(p.z) - .046) / .028), 2.0));
  } else if (bone == 6.0) {
    shapeDubaiHair(p, id, false);
  } else if (bone == 10.0 && id == 0) {
    // High swept knot seated on the back of the crown.
    p.y+=.084;
    p.x+=.049;
    p.z*=1.12;
  } else if (bone == 10.0 && id == 5) {
    p.y -= .031;
    p.x += .007;
    p.z *= .91;
  }
}

#endif
`;

export const DUBAI_FRAGMENT_GLSL = /* glsl */ `
#ifdef DUBAI_RESIDENT
uniform sampler2D uDubaiPortrait;
uniform float uDubaiPortraitReady;
uniform vec4 uDubaiEyes[8];
uniform vec4 uDubaiSkin[8];
uniform vec4 uDubaiMouth[8];
uniform vec4 uDubaiProfile[8];
uniform vec4 uDubaiDetail[8];
flat varying vec4 vExpression;
flat varying vec2 vGaze, vView;

// Register this resident's individual image landmarks to the sculpted features.
vec2 dubaiFaceUV(vec2 q, int id) {
  vec4 eyes = uDubaiEyes[id], mouth = uDubaiMouth[id], profile = uDubaiProfile[id], detail = uDubaiDetail[id];
  float side = step(0., q.x), eyeMid = .5 * (eyes.x + eyes.z);
  float eyeX = eyeMid + q.x * (eyes.z - eyes.x) / .066;
  float eyeY = mix(.5 * (eyes.y + eyes.w), mix(eyes.y, eyes.w, side), smoothstep(0.0, .030, abs(q.x)));
  float mouthX = mouth.x + abs(q.x) * (mix(mouth.z, mouth.w, side) - mouth.x) / .026;
  float mouthY = mix(mouth.y, mix(detail.y, detail.z, side), smoothstep(.0, .026, abs(q.x)));
  float noseX = profile.x + q.x * mix(4.65, 5.0, smoothstep(.01, .05, abs(q.x)));
  if (q.y >= 1.638) {
    float t = (q.y - 1.638) / .080;
    return vec2(eyeX + min(t, 1.0) * (detail.w - eyeMid), mix(eyeY, profile.w, t));
  }
  if (q.y >= 1.601) return mix(vec2(noseX, profile.y), vec2(eyeX, eyeY), (q.y - 1.601) / .037);
  if (q.y >= 1.592) return vec2(noseX, mix(detail.x, profile.y, (q.y - 1.592) / .009));
  if (q.y >= 1.562) return mix(vec2(mouthX, mouthY), vec2(noseX, detail.x), (q.y - 1.562) / .030);
  return vec2(mix(profile.x + q.x * 5.35, mouthX, smoothstep(1.516, 1.562, q.y)),
              mix(profile.z, mouthY, (q.y - 1.516) / .046));
}

vec3 dubaiPortraitAt(int id, vec2 uv) {
  vec2 tile = vec2(float(id % 4), float(id / 4));
  vec2 p = (tile + clamp(uv, vec2(.006), vec2(.994))) * vec2(.25, .5);
  return texture2D(uDubaiPortrait, vec2(p.x, 1.0 - p.y)).rgb;
}

vec3 dubaiSkinDetail(vec3 p, vec3 skin, int id, float pixel, float detail) {
  float side = abs(p.z), neck = 1.0 - smoothstep(1.471, 1.547, p.y);
  float cheek = (1.0 - smoothstep(.008, .039, abs(p.y - 1.604))) * smoothstep(.025, .061, side);
  float lobe = smoothstep(.070, .084, side) * (1.0 - smoothstep(.005, .026, abs(p.y - 1.611)));
  float concha = smoothstep(.070, .078, side) * (1.0 - smoothstep(.006, .017, abs(p.y - 1.625)))
              * (1.0 - smoothstep(.003, .011, abs(p.x + .005)));
  float jawShadow = (1.0 - smoothstep(.000, .026, abs(p.y - 1.505))) * smoothstep(.032, .065, side);
  float tendon = (1.0 - smoothstep(.0015, .007, abs(p.x + .013 + (p.y - 1.462) * .39)))
               * smoothstep(.021, .044, side) * neck;
  skin *= mix(vec3(1.0), vec3(1.12,.91,.86), cheek*.34 + lobe*.63);
  float ear = smoothstep(.070,.077,side)*(1.-smoothstep(.014,.033,abs(p.x+.007)));
  float fold = length(vec2((p.x+.013+(p.y-1.625)*.22)/.016,(p.y-1.625)/.024));
  float ridge = smoothstep(.55,.81,fold)*(1.-smoothstep(.81,.99,fold));
  skin *= mix(vec3(1.),vec3(1.01,.86,.81),ear);
  skin *= 1.0 - .49*concha - .14*jawShadow - .06*neck + .065*tendon - .25*ear*ridge;
  if (detail <= 0.0) return skin;
  vec2 yz = vec2(p.y, p.z + sign(p.z)*.71 * p.x);
  float pigment = vnoise(yz * 67.0 + float(id) * 7.3);
  float pores = fnoise(yz * vec2(765.0, 1070.0), pixel * 1070.0);
  skin *= (1.0 + detail * (.096 * (pigment - .48) + .071 * (pores - .5)));

  // Fine hair at the temples and the edge of the beard fills the side view
  // where the reference portrait fades into shaded skin.
  float roots = (1.0 - smoothstep(.010,.021,abs(p.x - .028))) * smoothstep(.056,.074,side)
              * smoothstep(1.607 - .008 * float(id == 2 || id == 7),1.641,p.y);
  float jawLine = 1.550+.048*smoothstep(.005,.072,side);
  float beard = (1.-smoothstep(jawLine-.012,jawLine+.012,p.y)) * smoothstep(1.49,1.532,p.y)
              * smoothstep(.011,.051,side) * smoothstep(-.025,.013,p.x);
  float stubble = id==4 ? .91 : id==1 || id==2 || id==7 ? .36 : .0;
  #ifdef DUBAI_VISITOR
    stubble = id==1 ? .94 : id==2||id==4 ? .54 : .0;
  #endif
  vec2 fibre=vec2(p.x*.77+side-.41*p.y,p.y+.25*p.x);
  float dots=fnoise(fibre*vec2(855.,414.),pixel*578.);
  float tufts=fnoise(fibre*vec2(304.,123.),pixel*236.);
  vec3 whisker=id==4 ? mix(vec3(.048,.037,.029),vec3(.37,.345,.32),dots*tufts*1.69)
                       : skin*vec3(.15,.12,.12);
  skin=mix(skin,whisker,detail*min(.98,(.49+.36*dots)*roots+stubble*beard*(.13+.85*dots+.25*tufts)));
  return skin;
}

// Close eyes use a curved lens over an independently moving iris. Keep
// the resident's actual lash line and folds from the registered portrait.
vec3 dubaiEye(vec3 albedo, int id, vec2 q, float u, float upper, float lower,
              float blink, float px, float weight, inout float reflection) {
  float halfSpan = 1.-smoothstep(.011,.015,abs(u));
  if (halfSpan <= 0.) return albedo;
  float inside = smoothstep(-px,px,upper)*smoothstep(-px,px,lower)*(1.-blink*blink);
  vec2 centre = vec2(-vGaze.x - sign(q.x)*.020,vGaze.y)*.012;
  vec2 local = vec2(sign(q.x)*u,q.y-1.638) - centre;
  // Apparent offset under the cornea changes as you walk past the speaker.
  vec2 irisPos = local - vView*.00165;
  float r = length(irisPos), edge = .00662;
  float shade = .13+.78*smoothstep(.0005,.0064,upper);
  float occlusion = smoothstep(.0001,.002,lower)*.39+.61;
  vec3 sclera = mix(vec3(.31,.27,.248),vec3(.164,.092,.074),smoothstep(.006,.014,abs(u)));
  float fibre = .5;
  #ifndef LOW
  if (px<.00115) {
    float angle=atan(irisPos.y,irisPos.x+.000001);
    vec2 radial=vec2(angle*13.+float(id)*3.72,r*370.);
    fibre=fnoise(radial,px*680.)*.72+fnoise(radial*2.67,px*1460.)*.28;
  }
  #endif
  vec3 iris = id==3 ? vec3(.125,.095,.048) : id==4 ? vec3(.089,.047,.027)
            : id==6||id==7 ? vec3(.043,.019,.012) : vec3(.079,.037,.018);
  iris *= (.35+1.35*fibre)*(.82+.43*smoothstep(-.002,.004,-irisPos.y));
  iris *= 1.-.78*smoothstep(.0046,edge,r);
  float pupil = .00263 + .00021*sin(float(id)*5.);
  iris = mix(vec3(.004,.0028,.0026),iris,smoothstep(pupil-px,pupil+px,r));
  vec3 globe = mix(iris,sclera,smoothstep(edge-px-.00014,edge+px+.00014,r))*shade*occlusion;
  vec2 lens = local - vView*.0044 - vec2(-.0015,.00185);
  float key = 1.-smoothstep(.00036,.00082+px*.54,length(lens));
  float fill = 1.-smoothstep(.00009,.00056+px*.34,length((lens-vec2(.0022,-.00045))*vec2(.60,1.7)));
  float tears = (1.-smoothstep(0.,px+.00034,abs(lower-.00038)))*.095;
  float cover = weight*halfSpan;
  // Small reflected strip of sky over the cornea, occluded by the lids.
  float sky=1.-smoothstep(.00012,.0006+px,abs(lens.y+.00063+80.*lens.x*lens.x));
  reflection += cover*inside*(1.30*key+.26*fill+tears+.091*sky+.046*smoothstep(.0,.004,local.y));
  albedo=mix(albedo,globe,inside*cover*.71);
  float lashes=1.-smoothstep(.00021,.0008+px,abs(upper+.00018));
  float fringe=1.-smoothstep(.00004,.00026+px,abs(upper+.00092));
  float grain=.5+.5*sin((u+upper*.56)*6200.+sin(upper*4100.));
  return albedo*(1.-cover*(.59*lashes+.37*fringe*grain));
}

vec3 dubaiFace(vec3 p, vec3 skin, int id, float detail, inout float reflection) {
  float footprint = max(.00028, length(fwidth(p)));
  skin = dubaiSkinDetail(p, skin, id, footprint, detail);
  float front = smoothstep(.021, .071, p.x) * (1.0 - smoothstep(.052, .076, abs(p.z)));
  if (front <= 0.0 || detail <= 0.0) return skin;
  vec2 q = vec2(-p.z, p.y), sampleAt = q;
  float open = pow(clamp(vExpression.x,0.,1.),1.35), roundMouth = vExpression.y, smile = .55*vExpression.z, blink = vExpression.w;
  float pixelY = max(.00024, min(.004, fwidth(p.y) * .59));

  float lens = q.x / (1.0 + .18 * smile - .29 * roundMouth);
  float mouthWidth = max(0.0, 1.0 - pow(abs(lens / .0265), 2.0));
  float mouthSpan = pow(mouthWidth, .70);
  float cornerLift = .006 * smile * smoothstep(.006, .025, abs(lens)) - .003 * roundMouth * mouthSpan;
  float lipY = 1.562 + cornerLift;
  float lipRange = (1.0 - smoothstep(.016, .031, abs(q.y - lipY))) * (1.0 - smoothstep(.027, .046, abs(q.x)));
  float gap = open * (.0108 + .004 * roundMouth) * mouthSpan;
  float top = lipY + .30 * gap;
  float bottom = lipY - .70 * gap;
  float upper = q.y - top, lower = q.y - bottom;
  float lipSample = q.y > lipY ? max(0.0, upper) : min(0.0, lower);
  sampleAt = mix(q, vec2(lens, 1.562 + lipSample), lipRange);

  float e = abs(q.x) - .033;
  float eyeShape = pow(max(0.,1.-pow(abs(e/.0149),2.)),.78);
  float cant = .067*e - .0004;
  float eyeY = q.y-1.638;
  float aperture = id==4 || id==7 ? .78 : id==2||id==6 ? .89 : 1.;
  float upperLid = (.0049*aperture-.0014*smile+vGaze.y*.005)*eyeShape + cant;
  float lowerLid = (-.0043*aperture+.0012*smile)*eyeShape + cant;
  blink = smoothstep(.0,.98,blink*(1.+sign(q.x)*.018));
  float shut = mix(upperLid,lowerLid,blink);
  float eyeZone=(1.-smoothstep(.013,.020,abs(e)))*(1.-smoothstep(.008,.014,abs(eyeY)));
  if (eyeZone>0.) {
    // Slide the upper lid over the globe. The iris keeps its radius through
    // the blink, and the folded skin at the brow barely moves.
    float remap=eyeY;
    if (eyeY>=shut) remap=mix(upperLid+.001*blink,max(.014,eyeY),clamp((eyeY-shut)/max(.001,.014-shut),0.,1.));
    else if (eyeY>=lowerLid) remap=mix(lowerLid,upperLid,(eyeY-lowerLid)/max(.0004,shut-lowerLid));
    vec2 follow = vec2(vGaze.x,-vGaze.y)*.010*(1.-smoothstep(.006,.013,abs(e)))*
                  (1.-smoothstep(.002,.006,abs(eyeY)))*(1.-blink);
    sampleAt=mix(sampleAt,vec2(q.x,1.638+remap)+follow,eyeZone);
  }
  // Raise the inner brow with a stressed vowel or a smile. Keep the eyelid
  // and hairline fixed so the expression does not slide the whole forehead.
  float brow = (1.0 - smoothstep(.008, .021, abs(eyeY-.023)))
             * (1.0 - smoothstep(.017, .032, abs(e)));
  sampleAt.y -= brow * (.0018 * smile + .0015 * open) * (1.0 - .35*blink);
  float portraitWeight = front * smoothstep(1.493, 1.534, p.y) * (1.0 - smoothstep(1.694, 1.724, p.y));
  vec3 face = skin;
  if (uDubaiPortraitReady > .5 && portraitWeight > .0) {
    // Follow the curve of the temple outside the eye anchors and keep the
    // outer samples inside the original cheek rather than the backdrop.
    float lateral = smoothstep(.044,.065,abs(q.x));
    sampleAt.x = mix(sampleAt.x,sign(q.x)*(.060-.35*(p.x-.034)),.80*lateral);
    // The texel for each lip is sampled only on its own side of the seam.
    // During a vowel this avoids stretching the dark crease over both lips.
    sampleAt.y += lipRange * sign(q.y-lipY) * min(.0025,gap*.22);
    vec3 picture = dubaiPortraitAt(id, dubaiFaceUV(sampleAt, id));
    float features=max(eyeZone,lipRange*.80);
    features=max(features,1.-smoothstep(.008,.021,abs(q.x)));
    // The image carries identity; the broad cheek and neck colour comes from
    // the same skin as the ears so the lighting has no hard photograph edge.
    face = mix(face, picture, portraitWeight * detail * mix(.70,.98,features));
  } else {
    // While the shared atlas is arriving, keep the same silhouette and animation.
    float eye = eyeShape * (1.0 - smoothstep(shut - pixelY, shut + pixelY, eyeY)) * smoothstep(lowerLid - pixelY, lowerLid + pixelY, eyeY);
    face = mix(face, vec3(.45, .40, .34), eye * front);
    face = mix(face, vec3(.031, .020, .014), eye * (1.0 - smoothstep(.003, .006, length(vec2(e, eyeY)))));
    face = mix(face, skin * vec3(.65, .37, .34), lipRange * mouthSpan * (1.0 - smoothstep(.001, .008, abs(lipSample))));
  }

  float close = 1.-smoothstep(.0016,.0045,footprint);
  if(eyeZone>0. && close>0.) {
    face=dubaiEye(face,id,q,e,shut-eyeY,eyeY-lowerLid,blink,pixelY,front*close,reflection);
  }
  // Skin texture must continue across the photograph and onto the ears.
  if(close>0.){
    vec2 tile=vec2(q.x-sign(q.x)*.41*p.x,q.y)*vec2(698.,856.)+float(id)*.74;
    float pore=fnoise(tile,footprint*652.);
    float flush=vnoise(tile*.136);
    face*=1.+close*(.13*(pore-.5)+.102*(flush-.5));
  }
  if (mouthSpan > 0.0 && gap > .0007) {
    float inner = front * smoothstep(-pixelY, pixelY, lower) * (1.0 - smoothstep(-pixelY, pixelY, upper));
    inner *= smoothstep(0.0, .0034, gap);
    #ifndef LOW
    // The close mesh has a curved inner mouth behind these lips. Keep the
    // paint at the feathered edges and on narrow, subpixel consonants.
    if (gap>.0022 && lower>.30*pixelY && upper<-.30*pixelY && front>.58) discard;
    #endif
    float fromTop = max(0.0, -upper), across = abs(lens / .0265);
    vec3 cavity = mix(vec3(.026, .0065, .0062), vec3(.066, .015, .016), fromTop / max(.004, gap));
    float tongueTop = bottom + .0056 * (1.0 - across * across);
    float tongue = (1.0 - smoothstep(tongueTop - .0012, tongueTop + .0012, q.y)) * smoothstep(.0018, .0035, lower);
    cavity = mix(cavity, vec3(.116, .028, .034), tongue * (.32 + .43 * open));

    // A curved upper dental arch, visible only through the moving aperture.
    float enamelY = .0036 + .0024 * smile - .0015 * roundMouth - .0025 * pow(across, 1.40);
    float enamel = (1.0 - smoothstep(enamelY - pixelY, enamelY + pixelY, fromTop)) * (1.0 - smoothstep(.67, .89, across));
    float seam = 1.0 - smoothstep(.025, .105, abs(fract(lens * (113.0 + across * 65.0) + .5) - .5));
    float depthShade=exp(-fromTop*114.0);
    vec3 tooth = vec3(.40, .35, .29) * (1.0 - .25 * seam) * mix(.51, 1.0, 1.0 - across) * (.65+.35*depthShade);
    cavity = mix(cavity, tooth, enamel * smoothstep(.003, .009, gap));
    face = mix(face, cavity, inner * detail);
  }
  return face;
}

vec3 dubaiHair(vec3 p, vec3 hair, int id, float detail, float pixel, vec2 scalpUV) {
  if (detail <= .0) return hair * .88;
  float y = p.y - 1.63, angle = atan(p.z, p.x + .015);
  float curl = id == 3 ? .62 : id == 6 ? .77 : id == 2 ? .61 : .19;
  float part = id == 1 ? -.031 : id == 5 ? .014 : id == 7 ? -.030 : 0.0;
  float acrossPart = p.z - part, straight = id == 0 || id == 5 ? 1.0 : .0;
  float swept = id == 1 || id == 7 ? (id == 7 ? -12.0 : 13.0) : 5.5;
  float ribbon = angle * (9.0 - straight * 3.0) + y * swept;
  ribbon += curl * sin(angle * (id == 6 ? 19.0 : 13.0) + y * 100.0) * sin(y * 83.0 - angle * 4.5);
  // Below the nape follow gravity. Keep the vertical fibres continuous
  // around the shoulder, with a slower wave than the crown.
  if (scalpUV.y>=4.) {
    float sections = angle;
    ribbon = mix(sections*7. + .55*curl*sin(y*59.+sections*4.) + 2.*y,
                 ribbon,smoothstep(1.501,1.608,p.y));
  }
  float flow = (p.x - .63 * y + .24 * acrossPart) * 37.0;
  float varied = vnoise(vec2(ribbon * .44, flow * .51) + vec2(float(id) * 21.0, 0.0));
  float locks = fnoise(vec2(ribbon * 1.70, flow * .52), pixel * 240.0);
  // Never interpolate azimuth across the 0 / 2π join. Resolve locks in
  // head coordinates, narrowing the fibres towards the crown.
  float arc=-angle;
  float strand=sin(arc*191.0 + ribbon*8.0 + 2.4*locks + flow*.48);
  float ridge=sin(arc*47.0 + 26.*p.y + locks*2.0);
  hair *= 1.0+ridge*.15*detail;
  float fibers = fnoise(vec2(ribbon * 9.80 + .24 * locks, flow * .65), pixel * 521.);
  float grain = fnoise(vec2(ribbon*26.+flow*1.7,flow*1.46+varied),pixel*834.);
  float thread = fnoise(vec2(arc*163.+flow*2.8+locks*3.,flow*.79),pixel*615.);
  float fine = (grain-.5)*.80 + (thread-.5)*.69;
  fibers += strand*.18*(1.0-smoothstep(.0004,.0016,pixel));
  float sheen = pow(max(0.0, .42 * varied + .58 * locks), 2.0);
  vec3 glint = id == 4 ? vec3(.24,.211,.189) : vec3(.038,.026,.021);
  if (id == 4) hair = mix(vec3(.051,.043,.040), vec3(.26,.24,.223), .24 * varied + .50 * locks + .26 * fibers);
  else hair *= .43 + .64 * locks + .46 * fibers;
  float edgeShadow=1.0-smoothstep(.016,.20,scalpUV.y);
  hair *= 1.0-.24*edgeShadow;
  hair += glint * sheen * (.25 + .74 * fibers) * (id == 6 ? .44 : 1.0);
  float line = 1.0 - smoothstep(.00075, .0032, abs(acrossPart + .030 * y));
  float scalp = line * smoothstep(.036, .077, p.x) * smoothstep(1.713, 1.738, p.y)
    * (1.0 - smoothstep(1.749, 1.768, p.y)) * (id == 0 || id == 5 ? .28 : id == 1 || id == 7 ? .12 : .0);
  hair = mix(hair, vec3(.27,.125,.082), scalp * (.37 + .53 * fibers));
  hair *= clamp(1.+fine+.25*strand*(1.-smoothstep(.0004,.0013,pixel)),.16,2.);
  // Let skin show through at the short, sparse hairs along the hairline.
  float edge=1.-smoothstep(.05,.18,scalpUV.y+.104*fine+.017*strand);
  vec3 root=uDubaiSkin[id].rgb*vec3(.69,.55,.48);
  hair=mix(hair,root,edge*clamp(.21-.36*fine,0.,.72));
  return hair;
}
#endif
`;
