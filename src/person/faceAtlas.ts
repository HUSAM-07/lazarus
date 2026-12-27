import {sharedPhoto} from "../engine/textureStream";

function loadFaces() {
  const {map,ready}=sharedPhoto("faces.jpg",true);
  return { uFaces: map, uFacesReady: ready };
}
let shared: ReturnType<typeof loadFaces> | undefined;
export const faceAtlas = () => shared ??= loadFaces();

// Each original portrait fills one quadrant, with top-down coordinates from the hairline.
export const FACE_GLSL = /* glsl */ `
uniform sampler2D uFaces;
uniform float uFacesReady;
vec3 portrait(float id, vec2 faceUV) {
  vec2 tile = vec2(mod(id, 2.0), floor(id * 0.5));
  vec2 uv = (tile + clamp(faceUV, 0.015, 0.985)) * 0.5;
  return texture2D(uFaces, vec2(uv.x, 1.0 - uv.y)).rgb;
}
`;
