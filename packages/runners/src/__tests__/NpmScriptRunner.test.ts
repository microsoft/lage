import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { Target } from "@lage-run/target-graph";
import { EventEmitter } from "events";
import { PassThrough } from "stream";

const spawnMock = jest.fn((_cmd: string, _args: string[]) => {
  const childProcess = Object.assign(new EventEmitter(), { pid: 1, stdout: new PassThrough(), stderr: new PassThrough() });
  setImmediate(() => childProcess.emit("exit", 0));
  return childProcess;
});

jest.mock("child_process", () => ({ spawn: spawnMock }));

// jest.mock() is not hoisted above imports when jest is imported from @jest/globals.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/consistent-type-imports
const { NpmScriptRunner } = require("../NpmScriptRunner.js") as typeof import("../NpmScriptRunner.js");

describe("NpmScriptRunner arguments", () => {
  beforeEach(() => {
    jest.spyOn(process.stdout, "write").mockReturnValue(true);
  });

  async function getSpawnArgs(params: { npmCmd: string; taskArgs: string[]; targetTaskArgs?: string[] }) {
    const { npmCmd, taskArgs, targetTaskArgs } = params;
    const target: Target = {
      id: "a#build",
      label: "a - build",
      packageName: "a",
      task: "build",
      cwd: __dirname,
      dependencies: [],
      dependents: [],
      depSpecs: [],
      options: { taskArgs: targetTaskArgs },
    };

    await new NpmScriptRunner({ nodeOptions: undefined, npmCmd, taskArgs }).run({ target, weight: 1 });

    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(spawnMock.mock.calls[0][0]).toBe(npmCmd);
    return spawnMock.mock.calls[0][1];
  }

  it("separates script arguments with -- for npm", async () => {
    const args = await getSpawnArgs({ npmCmd: "npm", taskArgs: ["--foo"], targetTaskArgs: ["bar"] });
    expect(args).toEqual(["run", "build", "--", "--foo", "bar"]);
  });

  it.each(["yarn", "pnpm"])("passes script arguments without an extra -- for %s", async (npmCmd) => {
    const args = await getSpawnArgs({ npmCmd, taskArgs: ["--foo"], targetTaskArgs: ["bar"] });
    expect(args).toEqual(["run", "build", "--foo", "bar"]);
  });

  it.each(["npm", "yarn"])("keeps the leading -- for %s when the script arguments contain another --", async (npmCmd) => {
    const args = await getSpawnArgs({ npmCmd, taskArgs: ["--foo", "--", "bar"] });
    expect(args).toEqual(["run", "build", "--", "--foo", "--", "bar"]);
  });

  it("does not add a leading -- for pnpm when the script arguments contain another --", async () => {
    const args = await getSpawnArgs({ npmCmd: "pnpm", taskArgs: ["--foo", "--", "bar"] });
    expect(args).toEqual(["run", "build", "--foo", "--", "bar"]);
  });

  it.each(["npm", "yarn", "pnpm"])("does not add -- for %s when there are no script arguments", async (npmCmd) => {
    const args = await getSpawnArgs({ npmCmd, taskArgs: [] });
    expect(args).toEqual(["run", "build"]);
  });
});
