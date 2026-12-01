# @lage-run/task-reporter

A library for standardizing how tasks are logged to the console.

## Example usage

1. Create a reporter:

```ts
import { TaskReporter } from "@lage-run/task-reporter";

const taskReporter = new TaskReporter({
  productName: `Foobar`,
  version: `1.2.3`,
  showStarted: false,
  showPending: true,
  showCompleted: true,
  showSummary: true,
  showTaskDetails: true,
});
```

2. Add tasks with the reporter `addTask` method:

```ts
const task = taskReporter.addTask(`build something`, /* initially idle */ true);

// When you are starting the task, you can call start:
try {
  task.start();
} finally {
  task.complete({ status: "complete" /* etc */ });
}
```

3. Include details when a task fails:

```ts
task.complete({
  status: "fail",
  message: "Reason",
  details: "Additional error details",
});
```

A variety of helper functions are available for formatting.

```ts
import { cyan, bold, red } from "@lage-run/task-reporter";

task.complete({ status: "fail", message: cyan(bold(`I am an ${red(`error`)}`)) });
```

4. When all your tasks are completed, or if you encountered an exit-early scenario, call `taskReporter.complete()` to end task logging. Any pending tasks will be marked as skipped, and running tasks will be marked as aborted.

```ts
taskReporter.complete();
taskReporter.dispose();
```
