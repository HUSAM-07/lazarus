import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  LineSegments,
  ShaderMaterial,
  Vector3,
  type Camera,
} from "three";
import { mulberry32 } from "../engine/noise";

/**
 * Space is empty, so at 500 m/s nothing on screen moves and you feel
 * stationary. Fix: a cube of faint dust particles that wraps around the
 * camera (positions are taken modulo the cube in the vertex shader — infinite
 * dust from 1500 particles), drawn as streaks stretched along velocity.
 */
export function createSpaceDust() {
  const count = 1500;
  const size = 700;
  const rand = mulberry32(5);
  // Each particle = 2 vertices (a line segment). Both share a position;
  // the 'tail' attribute tells the shader which end to stretch backwards.
  const pos = new Float32Array(count * 2 * 3);
  const tail = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = rand() * size, y = rand() * size, z = rand() * size;
    pos.set([x, y, z, x, y, z], i * 6);
    tail[i * 2 + 1] = 1;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("tail", new BufferAttribute(tail, 1));

  const uniforms = {
    uCam: { value: new Vector3() },
    uVel: { value: new Vector3() },
    uSize: { value: size },
  };
  const lines = new LineSegments(
    geo,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float tail;
        uniform vec3 uCam;
        uniform vec3 uVel;
        uniform float uSize;
        varying float vAlpha;
        void main() {
          // Wrap each particle into a cube centred on the camera.
          vec3 p = mod(position - uCam + uSize * 0.5, uSize) - uSize * 0.5 + uCam;
          float speed = length(uVel);
          p -= uVel * tail * 0.06;
          float dist = length(p - uCam);
          vAlpha = smoothstep(uSize * 0.5, uSize * 0.15, dist) * smoothstep(8.0, 40.0, dist)
                 * (0.15 + min(speed / 400.0, 1.0)) * (1.0 - tail * 0.8);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() { gl_FragColor = vec4(vec3(0.6, 0.8, 1.0) * vAlpha, vAlpha); }`,
    }),
  );
  lines.frustumCulled = false;

  return {
    object: lines,
    update(camera: Camera, velocity: Vector3) {
      uniforms.uCam.value.copy(camera.position);
      uniforms.uVel.value.copy(velocity);
    },
  };
}
