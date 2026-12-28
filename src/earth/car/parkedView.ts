import { Color, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, ShaderMaterial, Sphere, Vector3, type PerspectiveCamera, type BufferGeometry } from "three";
import { earthUniforms, EARTH_LIGHT_GLSL } from "../light";
import type { CityParking } from "./parking";

/** All vacant driveable coupes near the camera share one draw and the same closed-body geometry. */
export class ParkedView {
  readonly object: InstancedMesh<BufferGeometry, ShaderMaterial>;
  private dents: InstancedBufferAttribute;
  private matrix = new Matrix4();
  private frustum = new Frustum();
  private bounds = new Sphere(new Vector3(), 3.3);
  private occupants: Int32Array;
  private revisions: Float64Array;
  private colour = new Color();
  private scale = new Vector3(1,1,1);

  constructor(capacity: number, geometry: BufferGeometry, private distant: boolean) {
    this.occupants = new Int32Array(capacity).fill(-1);
    this.revisions = new Float64Array(capacity);
    this.dents = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute("dent", this.dents);
    const material = new ShaderMaterial({
      uniforms: earthUniforms, vertexColors: true,
      vertexShader: `
        attribute float surface;
        attribute vec4 dent;
        varying vec3 tint;
        varying vec3 wp;
        varying vec3 norm;
        varying float finish;
        void main() {
          vec3 p = position;
          float ends = smoothstep(1.0, 2.25, abs(p.z)) * (p.z < 0.0 ? dent.x : dent.y);
          if (p.y > .42) {
            p.z -= sign(p.z) * .55 * ends;
            p.x -= sign(p.x) * .26 * smoothstep(.54,.97,abs(p.x)) * (p.x < 0.0 ? dent.z : dent.w) * (1.0 - smoothstep(.7,2.1,abs(p.z)));
            p.y += .08 * ends;
          }
          wp = (instanceMatrix * vec4(p,1.0)).xyz;
          norm = mat3(instanceMatrix) * normal;
          finish = surface;
          tint = surface == 1.0 ? instanceColor : color;
          if (surface == 19.0) tint = vec3(.025,.038,.041);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp,1.0);
        }`,
      fragmentShader: EARTH_LIGHT_GLSL + `
        varying vec3 tint;
        varying vec3 wp;
        varying vec3 norm;
        varying float finish;
        void main() {
          vec3 n = normalize(norm), view = normalize(cameraPosition-wp);
          vec3 lit = tint * eDiffuse(n,wp,.92);
          if (finish == 1.0 || finish == 19.0 || finish == 14.0) {
            float f = .045 + .65 * pow(1.0 - max(dot(view,n),0.0),5.0);
            lit += f * eSky(reflect(-view,n));
          }
          gl_FragColor = vec4(lit,1.0);
        }`,
    });
    this.object = new InstancedMesh(geometry, material, capacity);
    this.object.name = distant ? "Distant curb cars" : "Driveable curb cars";
    this.object.frustumCulled = false;
    this.object.instanceMatrix.setUsage(DynamicDrawUsage);
    this.object.count = 0;
    this.object.setColorAt(0, this.colour);
  }

  private fleet?: CityParking;
  update(camera: PerspectiveCamera, parking: CityParking) {
    if (this.fleet !== parking) {
      this.fleet = parking;
      this.occupants.fill(-1);
    }
    const mesh = this.object;
    const eye = camera.position;
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0, changed = false;
    const detail = 75 * camera.zoom / Math.tan(camera.fov * Math.PI / 360);
    for (const c of parking.cars) {
      if (c.id === parking.active || c.enclosed) continue;
      const distance = eye.distanceToSquared(c.position);
      if (distance > 900**2 || this.distant !== (distance > detail*detail)) continue;
      this.bounds.center.copy(c.position);
      if (!this.frustum.intersectsSphere(this.bounds)) continue;
      if (this.occupants[n] === c.id && this.revisions[n] === c.revision) { n++; continue; }
      this.occupants[n] = c.id;
      this.revisions[n] = c.revision;
      changed = true;
      mesh.setMatrixAt(n, this.matrix.compose(c.position, c.quaternion, this.scale));
      mesh.setColorAt(n, this.colour.setRGB(c.paint[0], c.paint[1], c.paint[2]));
      this.dents.setXYZW(n, c.dents[0], c.dents[1], c.dents[2], c.dents[3]);
      n++;
    }
    mesh.count = n; mesh.visible = n > 0;
    if (changed) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; this.dents.needsUpdate = true; }
  }

  dispose() {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.object.dispose();
  }
}
