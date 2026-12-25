// Playback offsets and durations in seconds for the per-speaker audio sprites.
export const regularVoiceCues = {
  len: {
    hello: [0, 4.72],
    work: [4.9, 5.38],
    lead: [10.46, 5.52],
    later: [16.16, 6.44],
    call: [22.78, 3.72],
    door: [26.68, 6.79],
  },
  inez: {
    hello: [0, 5.49],
    work: [5.67, 5.53],
    lead: [11.38, 5.47],
    later: [17.03, 5.53],
    call: [22.74, 2.46],
  },
  jo: {
    hello: [0, 3.11],
    work: [3.29, 5.59],
    lead: [9.06, 5.5],
    later: [14.74, 5.47],
    call: [20.39, 3.83],
  },
  dev: {
    hello: [0, 3.28],
    work: [3.46, 5.5],
    lead: [9.14, 5.55],
    later: [14.87, 3.63],
    call: [18.68, 2.06],
  },
} as const;

export type RegularVoiceId = keyof typeof regularVoiceCues;
export type RegularCue = keyof typeof regularVoiceCues.inez;
