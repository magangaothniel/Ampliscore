import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

export function loadStripeHandler(route, modules, env) {
  const source = readFileSync(new URL(`../src/app/api/stripe/${route}/route.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process"])(name => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  }, exports, { env });
  return exports.POST;
}
