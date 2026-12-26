// Runs the demo's story through the hub's API. No browser is needed.
// Each scenario builds on the ones before it, so the first failure ends the run.
module.exports = {
  default: {
    paths: [`${__dirname}/story.feature`],
    require: [`${__dirname}/steps/*.js`],
    format: ['pretty'],
    failFast: true,
  },
};
