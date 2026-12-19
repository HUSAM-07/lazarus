/**
 * Render layers. Layer 0 is everything; FX_LAYER holds short-lived effects
 * (smoke, fire, sparks, flashes, flying fragments). The main camera sees both;
 * the reflection probe's cube camera sees only layer 0, because a smoke puff
 * a few metres from the probe would fill a whole cube face and wash the hull
 * out white for seconds.
 */
export const FX_LAYER = 2;
