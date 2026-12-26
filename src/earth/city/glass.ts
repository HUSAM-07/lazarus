import { Vector4, type Vector3 } from "three";
import type { City } from "./index";

// Nearby panes reflect the actual moving silhouette. The normal procedural city
// reflection still covers the rest of the view. No cube maps or extra scene passes.
const count = 3, pieces = 9;
const vectors = (length = count) => ({ value: Array.from({ length }, () => new Vector4()) });
export class GlassReflections {
  private changed = new Set<number>();
  private ids = new Int32Array(count);
  private distances = new Float64Array(count);
  readonly uniforms = {
    uFalling: { value: 0 }, uParcel: vectors(), uFloor: vectors(),
    uFacade: vectors(), uBlocks: vectors(count * pieces),
  };

  shape(id: number, scale: number) {
    if (scale < 1) this.changed.add(id);
    else this.changed.delete(id);
  }

  update(city: City, camera: Vector3) {
    const { uFalling, uParcel, uFloor, uFacade, uBlocks } = this.uniforms;
    uFalling.value = 0;
    if (!this.changed.size || !city.plan) return;
    const { buildings } = city.plan;
    this.distances.fill(360 ** 2);
    // Fixed-size nearest set, with a bias toward sites still in motion.
    for (const id of this.changed) {
      const b = buildings[id], x = b.plan.x - camera.x, z = b.plan.z - camera.z;
      const d = x*x + z*z;
      if (d >= 360 ** 2) continue;
      const score = city.rubbleFor(id).length ? d : d * .5;
      let i = count;
      while (i > 0 && this.distances[i-1] > score) {
        i--;
        if (i+1 < count) {
          this.distances[i+1] = this.distances[i];
          this.ids[i+1] = this.ids[i];
        }
      }
      if (i < count) {
        this.distances[i] = score;
        this.ids[i] = id;
        if (uFalling.value < count) uFalling.value++;
      }
    }
    for (let i=0; i<uFalling.value; i++) {
      const id = this.ids[i], b = buildings[id], p = b.plan, c = b.parts[0].tint;
      const base = city.groundLevel(id), slabs = city.rubbleFor(id);
      uParcel.value[i].set(p.x, p.z, Math.cos(p.angle), Math.sin(p.angle));
      uFloor.value[i].set(p.hx, p.hz, base, base + b.height);
      uFacade.value[i].set(c[0], c[1], c[2], city.roofHeight(id));
      // A small disc for the silhouette of each rotated slab. Store its
      // squared radius, and a negative sentinel when the pile hasn't formed.
      if (!slabs.length) uBlocks.value[i*pieces].z = -1;
      else for (let j=0; j<pieces; j++) {
        const s = slabs[j];
        uBlocks.value[i*pieces+j].set(s.x, s.z, s.hx*s.hz, s.y1);
      }
    }
  }
}

export const REFLECT_SITES = /* glsl */ `
#if defined(NEAR) || defined(SHOP)
uniform int uFalling;
uniform vec4 uParcel[${count}], uFloor[${count}], uFacade[${count}], uBlocks[${count*pieces}];
#endif
vec3 fallingReflection(vec3 r, vec3 sky, vec3 normalView) {
  #if defined(NEAR) || defined(SHOP)
  float nearest = 155.0;
  for (int i=0; i<uFalling; ++i) {
    vec4 site = uParcel[i], bounds = uFloor[i], face = uFacade[i];
    mat2 toLocal = mat2(site.z, site.w, -site.w, site.z);
    vec2 delta = site.xy - vWp.xz, dir = toLocal*r.xz;
    vec2 inv = mix(vec2(-1.0), vec2(1.0), step(vec2(0.0),dir)) / max(abs(dir),vec2(1.e-5));
    vec2 mid = (toLocal*delta)*inv, span = bounds.xy*abs(inv);
    float front = max(mid.x-span.x,mid.y-span.y), back = min(mid.x+span.x,mid.y+span.y);
    if (front < .15 || front > min(back,nearest)) continue;
    float y = vWp.y + r.y*front;
    if (y < bounds.z || y > bounds.w) continue;
    float height = face.w;
    bool broken = uBlocks[i*${pieces}].z >= 0.;
    if (broken && y < height + 2.) {
      for (int j=0; j<${pieces}; ++j) {
        vec4 slab = uBlocks[i*${pieces}+j];
        float d = clamp(dot(slab.xy-vWp.xz,r.xz)/max(dot(r.xz,r.xz),.001),front,back);
        vec2 off = vWp.xz + r.xz*d - slab.xy;
        if (dot(off,off) < slab.z) height = max(height,slab.w + (front-d)*r.y);
      }
    }
    float shade = mix(.46,.94,step(.23,fract((y-bounds.z)/3.6)));
    vec3 wall = broken ? vec3(.15,.13,.11) : face.rgb*shade*.48;
    vec3 empty = r.y > 0. ? sky : normalView;
    if (y > height + .25) {
      normalView = empty;
      continue;
    }
    normalView = mix(wall, empty, smoothstep(height-.25,height+.25,y));
    nearest = front;
  }
  #endif
  return normalView;
}
`;
