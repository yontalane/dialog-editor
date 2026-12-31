// Rebuilds corpus/expected by running Dialog's own parser in a headless Unity.
// See corpus/README.md for what it needs.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const corpus = import.meta.dirname;
const project = join(corpus, "generator");
const log = join(project, "Logs", "generate.log");

const version = readFileSync(join(project, "ProjectSettings/ProjectVersion.txt"), "utf8").match(/m_EditorVersion: (\S+)/)[1];
const unity = process.env.UNITY_EDITOR ?? `/Applications/Unity/Hub/Editor/${version}/Unity.app/Contents/MacOS/Unity`;
if (!existsSync(unity)) {
  console.error(`No Unity at ${unity}.\nInstall Unity ${version}, or set UNITY_EDITOR to an editor's executable.`);
  process.exit(1);
}

mkdirSync(join(project, "Logs"), { recursive: true });
console.log(`Running Unity ${version}...`);
const { status } = spawnSync(unity, [
  "-batchmode", "-nographics", "-quit",
  "-projectPath", project,
  "-executeMethod", "CorpusGenerator.Generate",
  "-corpus", corpus,
  "-logFile", log,
]);

const output = existsSync(log) ? readFileSync(log, "utf8") : "";
const done = output.match(/^Corpus: .*$/m);
if (status !== 0 || !done) {
  console.error(output.split("\n").slice(-60).join("\n"));
  console.error(`\nUnity failed (exit code ${status}). The full log is ${log}`);
  process.exit(1);
}
console.log(done[0]);
