export const DUBAI_VERTEX_GLSL = /* glsl */ `
#ifdef DUBAI_RESIDENT
attribute vec4 aExpression;
attribute vec4 aLook;
uniform vec4 uDubaiSkin[8];
uniform vec4 uDubaiHair[8];
flat varying vec4 vExpression;
flat varying float vGaze;

void poseResidentHead(inout vec3 p, float bone, int id) {
  float open = aExpression.y, roundMouth = aExpression.z, smile = aExpression.w;
  float width = id == 3 || id == 6 ? .95 : id == 4 || id == 7 ? 1.07 : 1.0;
  float headLength = id == 0 || id == 3 ? .96 : id == 4 ? 1.055 : 1.0;
  float head = smoothstep(1.47, 1.545, p.y);
  p.z *= mix(1.0, width, head);
  p.y += (p.y - 1.63) * (headLength - 1.0) * head;
  if (bone == 5.0) {
    // The lower jaw hinges near the ear. Round vowels push the lips forward.
    float jaw = (1.0 - smoothstep(1.535, 1.581, p.y)) * smoothstep(1.478, 1.522, p.y);
    float front = smoothstep(-.004, .069, p.x);
    float muzzle = front * exp(-pow(abs((p.y - 1.562) / .021), 2.0) - pow(abs(p.z / .035), 2.0));
    p.y -= .015 * open * jaw * mix(.37, 1.0, front);
    p.x += (.010 * roundMouth - .0015 * open) * muzzle - .005 * open * jaw * front;
    p.y += .0035 * smile * front * exp(-pow(abs((p.y - 1.581) / .025), 2.0) - pow(abs((abs(p.z) - .046) / .028), 2.0));
  } else if (bone == 6.0) {
    float high = smoothstep(1.660, 1.770, position.y);
    float root = smoothstep(.033, .093, position.x) * (1.0 - smoothstep(1.713, 1.751, position.y));
    bool curled = id == 3 || id == 6;
    float bulk = id == 3 ? .018 : id == 6 ? .009 : id == 4 ? -.006 : id == 1 || id == 2 || id == 7 ? .007 : .0;
    float curl = sin(position.z * 158.0 + position.y * 147.0) * sin(position.x * 113.0 - position.y * 91.0);
    float part = id == 1 || id == 7 ? -.012 * smoothstep(-.018, .062, position.z) :
      id == 4 ? .006 * smoothstep(.015, .056, abs(position.z)) :
      id == 0 || id == 5 ? -.006 * (1.0 - smoothstep(.0, .032, abs(position.z))) : curl * .004;
    p.y += high * (bulk + curl * (curled ? .0065 : .0017)) + root * part;
    vec2 outward = normalize(vec2(position.x + .0162, position.z));
    p.xz += outward * (high * (max(0.0, bulk) * .43 + (curled ? .0037 * curl : .0)) + max(.0, -part) * root * .36);
  }
}

vec3 dubaiClothing(int id) {
  // Shop aprons, light shirts and outdoor clothes give each portrait a full-body silhouette.
  if (id == 0) return vec3(.23, .105, .075);
  if (id == 1) return vec3(.09, .192, .212);
  if (id == 2) return vec3(.18, .124, .077);
  if (id == 3) return vec3(.056, .105, .196);
  if (id == 4) return vec3(.155, .185, .127);
  if (id == 5) return vec3(.34, .139, .073);
  if (id == 6) return vec3(.155, .255, .123);
  return vec3(.075, .179, .232);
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

// Use rest-space coordinates so seams, buttons and aprons follow the body.
vec3 residentTailoring(vec3 cloth, vec3 p, int id, float pixel) {
  float w = clamp(pixel * .55, .0007, .007);
  float side = abs(p.z);
  float collar = p.y - 1.38 - side * 1.28;
  vec3 linen = vec3(.65,.57,.45), ink = vec3(.023,.036,.043);
  if (p.x < .017 || side > .166) {
    float band = id == 7 ? 1.262 : .934;
    float cuff = 1.0 - smoothstep(.013, .013+w, abs(p.y - band));
    return mix(cloth, id == 7 ? linen : cloth*.55, cuff);
  }
  // Open neckline and folded collar above the central placket.
  float facing = smoothstep(.023, .055, p.x);
  float open = smoothstep(-w,w,collar);
  vec3 base = cloth;
  cloth = mix(cloth, id == 7 || id == 5 ? ink : linen, open * facing);
  if (id == 7) {
    float stripe = p.y - (1.294 + .47*side);
    return mix(cloth, vec3(.51,.63,.29), 1.0-smoothstep(.004,.004+w,abs(stripe)));
  }
  float seam = 1.0-smoothstep(.001,.001+w,abs(side-.011));
  cloth *= 1.0 - .32*seam*(1.0-open);
  float button = length(vec2(p.z, mod(p.y-1.32,.074)-.037));
  cloth = mix(cloth, linen, (1.0-smoothstep(.004,.006+w,button))*(1.0-open));
  if (p.y>1.36) {
    float fold = smoothstep(-.064-w,-.064+w,collar) * (1.0-open);
    fold *= smoothstep(-w,w,p.y-1.354-.52*side);
    cloth = mix(cloth, base*(1.35+.3*collar), fold);
  }
  if (id == 0 || id == 6) {
    vec3 canvas = id == 0 ? vec3(.052,.075,.066) : vec3(.118,.079,.054);
    float strap = abs(side - (.084 + (p.y-1.32)*.12));
    float bib = max(side-.103,p.y-1.327);
    float apron = min(min(bib,strap-.013),p.y-1.098);
    cloth = mix(cloth, canvas, 1.0-smoothstep(-w,w,apron));
    float thread = abs(max(side-.096,p.y-1.319));
    cloth = mix(cloth, linen*.66, (1.0-smoothstep(.0005,.001+w,thread))*.64);
    float stud = length(vec2(side-.084,p.y-1.308));
    cloth = mix(cloth, vec3(.72,.41,.12), 1.0-smoothstep(.005,.006+w,stud));
  } else if (id == 3 || id == 5) {
    float strap = abs(p.z - .69*(p.y-1.26));
    cloth = mix(cloth, ink, 1.0-smoothstep(.017,.019+w,strap));
    cloth = mix(cloth, linen*.58, .65*(1.0-smoothstep(.001,.001+w,abs(strap-.013))));
  } else {
    float pocket = max(abs(p.z+.077)-.042,abs(p.y-1.269)-.049);
    cloth *= 1.0 - .28*(1.0-smoothstep(.001,.002+w,abs(pocket)));
    if (id == 4) cloth *= .89 + .11*sin(p.y*297.0)*sin(p.z*280.0);
  }
  return cloth;
}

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

vec3 dubaiFace(vec3 p, vec3 skin, int id, float detail) {
  float ear = smoothstep(.071, .080, abs(p.z)) * (1.0 - smoothstep(.007, .023, abs(p.x + .010)))
                * (1.0 - smoothstep(.004, .021, abs(p.y - 1.623)));
  skin *= mix(vec3(1.0), vec3(.79, .66, .63), ear * .64);
  float front = smoothstep(.039, .072, p.x) * (1.0 - smoothstep(.055, .071, abs(p.z)));
  if (front <= 0.0 || detail <= 0.0) return skin;
  vec2 q = vec2(-p.z, p.y), sampleAt = q;
  float open = vExpression.x, roundMouth = vExpression.y, smile = vExpression.z, blink = vExpression.w;
  float pixelY = max(.00024, min(.004, fwidth(p.y) * .59));

  float lens = q.x / (1.0 + .18 * smile - .29 * roundMouth);
  float mouthWidth = max(0.0, 1.0 - pow(abs(lens / .0265), 2.0));
  float mouthSpan = pow(mouthWidth, .70);
  float cornerLift = .010 * smile * smoothstep(.006, .025, abs(lens)) - .003 * roundMouth * mouthSpan;
  float lipY = 1.562 + cornerLift;
  float lipRange = (1.0 - smoothstep(.016, .031, abs(q.y - lipY))) * (1.0 - smoothstep(.027, .046, abs(q.x)));
  float gap = open * (.016 + .005 * roundMouth) * mouthSpan;
  float top = lipY + .30 * gap;
  float bottom = lipY - .70 * gap;
  float upper = q.y - top, lower = q.y - bottom;
  float lipSample = q.y > lipY ? max(0.0, upper) : min(0.0, lower);
  sampleAt = mix(q, vec2(lens, 1.562 + lipSample), lipRange);

  float e = abs(q.x) - .033;
  float eyeShape = sqrt(max(0.0, 1.0 - pow(abs(e / .019), 2.0)));
  float eyeY = q.y - 1.638;
  float upperLid = .0064 * eyeShape;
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
  float portraitWeight = front * smoothstep(1.513, 1.536, p.y) * (1.0 - smoothstep(1.709, 1.735, p.y));
  vec3 face = skin;
  if (uDubaiPortraitReady > .5 && portraitWeight > .0) {
    vec3 picture = dubaiPortraitAt(id, dubaiFaceUV(sampleAt, id));
    face = mix(face, picture, portraitWeight * detail);
  } else {
    // While the shared atlas is arriving, keep the same silhouette and animation.
    float eye = eyeShape * (1.0 - smoothstep(shut - pixelY, shut + pixelY, eyeY)) * smoothstep(lowerLid - pixelY, lowerLid + pixelY, eyeY);
    face = mix(face, vec3(.45, .40, .34), eye * front);
    face = mix(face, vec3(.031, .020, .014), eye * (1.0 - smoothstep(.003, .006, length(vec2(e, eyeY)))));
    face = mix(face, skin * vec3(.65, .37, .34), lipRange * mouthSpan * (1.0 - smoothstep(.001, .008, abs(lipSample))));
  }

  float lid = smoothstep(.69, .99, blink) * eyeShape * (1.0 - smoothstep(pixelY, pixelY + .0009, abs(eyeY - lowerLid)));
  face *= 1.0 - .64 * lid * front * detail;

  if (mouthSpan > 0.0 && gap > .0007) {
    float inner = front * smoothstep(-pixelY, pixelY, lower) * (1.0 - smoothstep(-pixelY, pixelY, upper));
    inner *= smoothstep(0.0, .0034, gap);
    float fromTop = max(0.0, -upper), across = abs(lens / .0265);
    vec3 cavity = mix(vec3(.026, .0065, .0062), vec3(.066, .015, .016), fromTop / max(.004, gap));
    float tongueTop = bottom + .0056 * (1.0 - across * across);
    float tongue = (1.0 - smoothstep(tongueTop - .0012, tongueTop + .0012, q.y)) * smoothstep(.0018, .0035, lower);
    cavity = mix(cavity, vec3(.23, .060, .067), tongue * (.60 + .32 * open));

    // A curved upper dental arch, visible only through the moving aperture.
    float enamelY = .0040 + .0036 * smile - .0020 * roundMouth - .0031 * pow(across, 1.40);
    float enamel = (1.0 - smoothstep(enamelY - pixelY, enamelY + pixelY, fromTop)) * (1.0 - smoothstep(.67, .89, across));
    float seam = 1.0 - smoothstep(.025, .105, abs(fract(lens * (113.0 + across * 65.0) + .5) - .5));
    vec3 tooth = vec3(.59, .54, .43) * (1.0 - .17 * seam) * mix(.78, 1.0, 1.0 - across);
    cavity = mix(cavity, tooth, enamel * smoothstep(.003, .009, gap));
    face = mix(face, cavity, inner * detail);
  }
  return face;
}

vec3 dubaiHair(vec3 p, vec3 hair, int id, float detail, float pixel) {
  float t = atan(p.z, p.x + .011);
  float wave = id == 3 || id == 6 ? .78 : id == 4 ? .33 : .12;
  float swept = id == 1 || id == 7 ? 21.0 : 9.0;
  float sweep = p.y * 48.0 + t * swept + wave * sin(t * 11.0 + p.y * 149.0);
  float locks = vnoise(vec2(t * 19.0 + p.y * 30.0, p.y * 47.0));
  float fibers = fnoise(vec2(sweep * 7.0, p.y * 12.0), pixel * 1900.0);
  hair *= .73 + detail * (.46 * locks + .26 * fibers);
  if (id == 4) hair = mix(hair, vec3(.23, .21, .19), smoothstep(.34, .77, locks * .53 + fibers * .47));
  if (uDubaiPortraitReady > .5 && detail > 0.0 && p.x > .040 && abs(p.z) < .050 && p.y > 1.719) {
    vec3 fringe = dubaiPortraitAt(id, dubaiFaceUV(vec2(-p.z, min(1.747, p.y)), id));
    float mask = smoothstep(1.719, 1.732, p.y) * (1.0 - smoothstep(1.747, 1.761, p.y));
    mask *= (1.0 - smoothstep(.032, .050, abs(p.z))) * smoothstep(.040, .070, p.x) * detail;
    hair = mix(hair, fringe, mask * .75);
  }
  return hair;
}
#endif
`;
