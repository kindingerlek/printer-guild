const { get } = require('./hub');

// An expense category by the name the story uses.
async function categoryOf(who, title) {
  const { categories } = await get(who, '/api/expense-options');
  return categories.find((c) => c.name === title) || (() => { throw new Error(`There is no expense category called ${title}`); })();
}
module.exports = { categoryOf };
