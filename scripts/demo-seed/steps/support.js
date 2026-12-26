// The words the steps understand, and the chapters of the written story.
const { Before, When, defineParameterType, setDefaultTimeout } = require('@cucumber/cucumber');
const { NAMES, PRINTERS, personOf, printerOf, centsOf, chapter, at, wait } = require('../hub');

setDefaultTimeout(60 * 60 * 1000); // until() gives up long before, saying what it waited for

const type = (name, regexp, transformer) => defineParameterType({ name, regexp, transformer });
type('person', new RegExp(Object.values(NAMES).join('|')), personOf);
type('printer', new RegExp(Object.values(PRINTERS).join('|')), printerOf);
type('money', /\$\d+\.\d\d/, centsOf);
type('time', /\d\d:\d\d/, String);
// Such as "Admin 50%, Alice 30% and Ben 20%".
type('shares', /\w+ \d+%(?:(?:, | and )\w+ \d+%)*/, (text) => [...text.matchAll(/(\w+) (\d+)%/g)].map(([, who, percent]) => [personOf(who), percent]));

Before(({ pickle }) => { chapter(pickle.name); });

When('it is {time} on day {int}', (time, day) => at(day, time));
When('{int} minutes go by', wait);
