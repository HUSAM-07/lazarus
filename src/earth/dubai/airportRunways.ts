/** The play runway uses the flatter northern part of DXB, parallel to the scheduled traffic. */
export const AIRLINER_RUNWAY={x0:510,x1:4090,z:-5495,y:6.15,half:31} as const;
export const AIRLINER_START={x:780,y:AIRLINER_RUNWAY.y,z:AIRLINER_RUNWAY.z} as const;
export const AIRLINER_BOARDING={x:AIRLINER_START.x+15,y:AIRLINER_START.y,z:AIRLINER_START.z+38} as const;
