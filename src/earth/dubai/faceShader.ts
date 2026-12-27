export const DUBAI_VERTEX_GLSL = /* glsl */ `
#ifdef DUBAI_RESIDENT
attribute vec4 aExpression;
attribute vec4 aLook;
uniform vec4 uDubaiSkin[8];
uniform vec4 uDubaiHair[8];
flat varying vec4 vExpression;
flat varying float vGaze;

// Fit hair in scalp coordinates. Each row has its own hairline, silhouette,
// part and lift. The same fit also moves the little locks above the surface.
void shapeDubaiHair(inout vec3 p, int id) {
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
    fringe = -.011 * front + .006 * temples;
    top = .001; body = -.001; nape = -.009;
  } else if (id == 1) { // Omar, brushed up and away from a side part.
    fringe = .011 * front + .012 * temples - .013 * front * smoothstep(-.82, .13, z);
    top = .013 + .015 * spread * front * smoothstep(-.30, .80, z);
    body = .010 * front + .001; sweep = .010;
  } else if (id == 2) { // Ravi, low sides with tight waves across the top.
    fringe = -.003 * front + .014 * temples;
    top = .010 + .012 * spread * front;
    body = .003 + .006 * ripple; nape = .012;
  } else if (id == 3) { // Noor, curls sweeping across her temples.
    fringe = -.021 * front * smoothstep(-.82, .7, z) - .010 * temples + .007 * ripple;
    top = .015; body = .011 + .007 * ripple;
    sweep = -.007; nape = -.008;
  } else if (id == 4) { // Salim, close-cropped silver with a receding hairline.
    fringe = .006 * front + .025 * temples;
    top = .001; body = -.001; nape = .018;
  } else if (id == 5) { // Leila, brushed from an off-center part into a low bun.
    fringe = -.014 * front + .010 * front * smoothstep(-.47, .30, z) - .007 * temples + .0037*ripple;
    top = -.003; body = .002 + .003*spread*front; sweep = -.008; nape = -.014;
  } else if (id == 6) { // Asha, a compact coil pattern with a tapered nape.
    fringe = .004 * ripple - .009 * front - .005 * temples;
    top = .008; body = .013 + .004 * ripple; nape = .006;
  } else { // Dani, an asymmetric short crop brushed forward.
    fringe = -.019 * front * smoothstep(-.68, .75, z) + .012 * temples;
    top = .012 + .015 * spread * front * smoothstep(-.55, .50, z);
    body = .007 * front + .002; sweep = .013; nape = .006;
  }
  // Every hairline feathers into the nape and has a small sideburn before
  // the ear, deepest on the three shorter styles.
  float sideburn = smoothstep(.11, .25, c) * (1.0 - smoothstep(.26, .42, c));
  float aboveEar = 1.0 - smoothstep(.04, .26, abs(c + .04));
  float shortCut = id == 1 || id == 2 || id == 7 ? 1.0 : .48;
  // A soft, irregular temple outline avoids a continuous helmet edge.
  float babyHair = sin(a*37.0)*sin(a*21.0) + .6*sin(a*61.0);
  float edge = fringe + back * nape + aboveEar * .011 - sideburn * mix(.008, .019, shortCut)
               + .0019*babyHair*(.4+.6*front);
  #ifdef DUBAI_VISITOR
  edge += id==0 || id==3 ? -.024*back : 0.0;
  #endif
  float clearance = .30 + .81 * smoothstep(1.665, 1.731, position.y);
  float fit = max(0.0, -edge) * clearance - max(0.0, edge) * .22 * max(0.0, c);
  float wisp = aUv.y >= 2.0 ? .0012 * ripple : 0.0;
  p.y += roots * edge + crown * top + spread * (.003 * ripple + wisp);
  p.xz += vec2(c, z) * (spread * body + roots * fit + wisp);
  p.z += sweep * crown * spread;
}

void poseResidentHead(inout vec3 p, float bone, int id) {
  float open = pow(clamp(aExpression.y,0.,1.),1.35), roundMouth = aExpression.z, smile = .55*aExpression.w;
  float width = id == 3 || id == 6 ? .95 : id == 4 || id == 7 ? 1.07 : id == 5 ? 1.055 : 1.0;
  float headLength = id == 0 || id == 3 ? .96 : id == 4 ? 1.055 : id == 5 ? .947 : 1.0;
  float head = smoothstep(1.47, 1.545, p.y);
  float lowerFace = 1.0-smoothstep(1.531, 1.623, p.y);
  float cheekY = (p.y-1.604)/.044;
  float cheek = exp(-cheekY*cheekY) * smoothstep(.023,.073,abs(p.z));
  float jawWidth = id==2||id==4 ? .076 : id==0||id==3 ? -.063 : id==5 ? -.037 : -.012;
  p.z *= mix(1.0, width + lowerFace*jawWidth, head);
  p.x += head*cheek*(id==0||id==3||id==6 ? .007 : id==5 ? .004 : -.003);
  if (bone==5.0) {
    vec2 bridge=vec2((p.y-1.605)/.034,p.z/.025);
    float nose=exp(-dot(bridge,bridge))*smoothstep(.075,.102,p.x);
    p.x+=nose*(id==2||id==4 ? .009 : id==0||id==5 ? -.006 : .001);
  }
  p.y += (p.y - 1.63) * (headLength - 1.0) * head;
  if (bone == 5.0) {
    // The lower jaw hinges near the ear. Round vowels push the lips forward.
    float jaw = (1.0 - smoothstep(1.535, 1.581, p.y)) * smoothstep(1.478, 1.522, p.y);
    float front = smoothstep(-.004, .069, p.x);
    float muzzle = front * exp(-pow(abs((p.y - 1.562) / .021), 2.0) - pow(abs(p.z / .035), 2.0));
    p.y -= .011 * open * jaw * mix(.45, 1.0, front);
    p.x += (.005 * roundMouth - .002 * open) * muzzle - .004 * open * jaw * front;
    p.y += .0035 * smile * front * exp(-pow(abs((p.y - 1.581) / .025), 2.0) - pow(abs((abs(p.z) - .046) / .028), 2.0));
  } else if (bone == 6.0) {
    shapeDubaiHair(p, id);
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
uniform vec4 uDubaiMouth[8];
uniform vec4 uDubaiProfile[8];
uniform vec4 uDubaiDetail[8];
flat varying vec4 vExpression;
flat varying float vGaze;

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
  skin *= 1.0 - .27*concha - .14*jawShadow - .06*neck + .065*tendon;
  if (detail <= 0.0) return skin;
  vec2 yz = vec2(p.y, p.z + .57 * p.x);
  float pigment = vnoise(yz * 67.0 + float(id) * 7.3);
  float pores = fnoise(yz * vec2(765.0, 1070.0), pixel * 1070.0);
  skin *= (1.0 + detail * (.096 * (pigment - .48) + .071 * (pores - .5)));

  // Fine hair at the temples and the edge of the beard fills the side view
  // where the reference portrait fades into shaded skin.
  float roots = (1.0 - smoothstep(.010,.021,abs(p.x - .028))) * smoothstep(.056,.074,side)
              * smoothstep(1.607 - .008 * float(id == 2 || id == 7),1.641,p.y);
  float beard = (1.0 - smoothstep(1.562,1.591,p.y)) * smoothstep(1.516,1.530,p.y) * smoothstep(.022,.065,side);
  float stubble = id == 4 ? .54 : id == 1 || id == 2 || id == 7 ? .15 : .015;
  float dots = fnoise(yz * vec2(390.0, 485.0), pixel * 480.0);
  vec3 whisker = id == 4 ? vec3(.138,.111,.093) : skin * vec3(.30,.24,.22);
  skin = mix(skin, whisker, detail * ((.34 + .47*dots) * roots + stubble * beard * (.48 + .49*dots)));
  return skin;
}

vec3 dubaiFace(vec3 p, vec3 skin, int id, float detail) {
  float footprint = max(.00028, length(fwidth(p)));
  skin = dubaiSkinDetail(p, skin, id, footprint, detail);
  float front = smoothstep(.009, .080, p.x) * (1.0 - smoothstep(.047, .080, abs(p.z)));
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
  float gap = open * (.013 + .005 * roundMouth) * mouthSpan;
  float top = lipY + .30 * gap;
  float bottom = lipY - .70 * gap;
  float upper = q.y - top, lower = q.y - bottom;
  float lipSample = q.y > lipY ? max(0.0, upper) : min(0.0, lower);
  sampleAt = mix(q, vec2(lens, 1.562 + lipSample), lipRange);

  float e = abs(q.x) - .033;
  float eyeShape = sqrt(max(0.0, 1.0 - pow(abs(e / .019), 2.0)));
  float eyeY = q.y - 1.638;
  float upperLid = (.0064-.0009*smile) * eyeShape;
  float lowerLid = -.0044 * eyeShape;
  float shut = mix(upperLid, lowerLid, blink);
  float eyeZone = (1.0 - smoothstep(.013, .020, abs(e))) * (1.0 - smoothstep(.008, .013, abs(eyeY)));
  if (eyeZone > 0.0 && (blink > .0 || abs(vGaze) > .02)) {
    // Pull just the skin above the eyelid down, keeping the eyebrow fixed.
    float remap = eyeY;
    if (eyeY >= shut) remap = mix(upperLid, max(.0125, eyeY), clamp((eyeY - shut) / max(.001, .0125 - shut), 0.0, 1.0));
    else if (eyeY >= lowerLid) remap = mix(lowerLid, upperLid, (eyeY - lowerLid) / max(.0004, shut - lowerLid));
    float iris = (1.0 - smoothstep(.006, .014, abs(e))) * (1.0 - smoothstep(.002, .0075, abs(eyeY))) * (1.0 - blink);
    sampleAt = mix(sampleAt, vec2(q.x + .0032 * vGaze * iris, 1.638 + remap), eyeZone);
  }
  // Raise the inner brow with a stressed vowel or a smile. Keep the eyelid
  // and hairline fixed so the expression does not slide the whole forehead.
  float brow = (1.0 - smoothstep(.008, .021, abs(eyeY-.023)))
             * (1.0 - smoothstep(.017, .032, abs(e)));
  sampleAt.y -= brow * (.0036 * smile + .0029 * open) * (1.0 - .35*blink);
  float portraitWeight = front * smoothstep(1.480, 1.536, p.y) * (1.0 - smoothstep(1.694, 1.739, p.y));
  vec3 face = skin;
  if (uDubaiPortraitReady > .5 && portraitWeight > .0) {
    // Follow the curve of the temple outside the eye anchors and keep the
    // outer samples inside the original cheek rather than the backdrop.
    sampleAt.x *= 1.0 - .26 * smoothstep(.043, .077, abs(q.x));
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

  float lid = smoothstep(.69, .99, blink) * eyeShape * (1.0 - smoothstep(pixelY, pixelY + .0009, abs(eyeY - lowerLid)));
  face *= 1.0 - .64 * lid * front * detail;
  float wetEdge=(1.0-smoothstep(pixelY,pixelY+.0008,abs(eyeY-lowerLid)))*eyeShape*(1.0-blink);
  float highlight=1.0-smoothstep(.0007,.0023,length(vec2(e+.003*vGaze+.0011,eyeY-.002)));
  face+=vec3(.095,.091,.079)*highlight*eyeZone*front*detail*(1.0-blink)*.53;
  face+=vec3(.044,.031,.024)*wetEdge*front*detail;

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
  float curl = id == 3 ? 1.0 : id == 6 ? .77 : id == 2 ? .61 : .19;
  float part = id == 1 ? -.031 : id == 5 ? .014 : id == 7 ? -.030 : 0.0;
  float acrossPart = p.z - part, straight = id == 0 || id == 5 ? 1.0 : .0;
  float swept = id == 1 || id == 7 ? (id == 7 ? -12.0 : 13.0) : 5.5;
  float ribbon = angle * (9.0 - straight * 3.0) + y * swept;
  ribbon += curl * sin(angle * (id == 6 ? 19.0 : 13.0) + y * 100.0) * sin(y * 83.0 - angle * 4.5);
  float flow = (p.x - .63 * y + .24 * acrossPart) * 37.0;
  float varied = vnoise(vec2(ribbon * .44, flow * .51) + vec2(float(id) * 21.0, 0.0));
  float locks = fnoise(vec2(ribbon * 1.70, flow * .52), pixel * 240.0);
  float arc=scalpUV.x * 6.2831853;
  float strand=sin(arc*191.0 + ribbon*8.0 + 2.4*locks + flow*.48);
  float ridge=sin(arc*47.0 + 2.8*scalpUV.y + locks*2.0);
  hair *= 1.0+ridge*.15*detail;
  float fibers = fnoise(vec2(ribbon * 9.80 + .24 * locks, flow * .65), pixel * 950.0);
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
  return hair;
}
#endif
`;
