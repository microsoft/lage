const { registerWorker } = require("./registerWorker.fixture.js");

function fn() {
  return new Promise((resolve) => setTimeout(resolve, 500));
}

registerWorker(fn);
