// What a table row says about a sliced file. The filament it was sliced for gives
// the material and color, and is the roll the story later approves and prints it with.
const { story, printerOf, minutesOf, upload } = require('./hub');
const { picture } = require('./shapes');

function printOf(row) {
  const filaments = row.filament.split(' + '), weights = row.grams.split(' + ').map(Number);
  const details = filaments.map((f) => story.filaments[f] || (() => { throw new Error(`${f} isn't in the catalog`); })());
  return {
    shape: row['looks like'], printer: printerOf(row.printer), min: minutesOf(row.time), filaments,
    grams: Number(weights.reduce((sum, grams) => sum + grams, 0).toFixed(1)),
    ...(filaments.length > 1 ? { weights, colors: details.map((d) => d.color).join(';') } : { material: details[0].material, color: details[0].color }),
  };
}
// The slot of the printer that holds each filament of the print.
function slotsOf(print, spools) {
  return print.filaments.map((filament) => {
    const slot = spools.find((s) => s.printerId === print.printer && story.rolls.find((r) => r.id === s.spoolmanId)?.filament === filament);
    if (!slot) throw new Error(`${filament} isn't loaded in ${print.printer}`);
    return slot;
  });
}
// Sends a photo of a print, in the color of its filament, to go with a comment or a review.
const photoOf = async (who, { shape, color }) => (await upload(who, '/api/photos', picture(shape, color))).id;
module.exports = { printOf, slotsOf, photoOf };
