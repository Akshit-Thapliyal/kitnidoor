// Written by `npm run eta:evaluate -- --tune`. Do not edit by hand.

/** The predicted seconds that the measured errors below belong to. */
export const ERROR_AT_S = [60, 210, 450, 750, 1050];

/** Real minus predicted time on validation days, in seconds. */
export const ERRORS = {
  learned: {
    p10: [-26, -52, -91, -146, -206],
    p20: [-15, -30, -54, -81, -119],
    p80: [25, 49, 93, 154, 202],
  },
  newRoute: {
    p10: [-62, -109, -178, -261, -327],
    p20: [-40, -87, -134, -190, -225],
    p80: [98, 85, 137, 238, 317],
  },
};
