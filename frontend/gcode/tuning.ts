// What the camera's lighter drawing (beads.js) goes by. Only the recorder in
// development builds (perf/) changes it, to compare on a real phone.
export const tuning = {
  ratio: 0, // of the resolution during a gesture; 0 for the usual one
  fps: 0, // at most; 0 to lower it if the device can't keep up, Infinity for never
  layers: 4, // that one wall may stand for
  holes: false, // leave walls out even where that opens holes
};
