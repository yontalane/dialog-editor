import { expect, test } from "vitest";
import { corpus } from "../format/corpus";
import { type Indexes, ProjectIndex } from "./indexes";
import { parseData } from "./projectData";

const index = (text: string, data?: string) =>
  new ProjectIndex().build(data ? parseData(data) : null, [], { path: "a.txt", text });

/** Each name with its uses as `role text`, reading the text at each use's position. */
const uses = (indexes: Indexes, kind: "speakers" | "variables" | "functions" | "keywords", text: string) =>
  Object.fromEntries([...indexes[kind]].map(([name, { uses }]) => [name, uses.map((use) => `${use.role} ${text.slice(use.from, use.to)}`)]));

test("finds speakers, variables, functions and keywords where they are", () => {
  const text = [
    "# Start",
    "Ma: Hi <<player>>, <<gold>> gold.",
    "SET: met = true",
    "IF: met = true => Start",
    "DO: Play, <<song>>",
    "IF FUNCTION: Has, key = true => Start",
    "LINE: Build",
    "- <<self>>? => Start",
  ].join("\n");
  const indexes = index(text);
  expect(uses(indexes, "speakers", text)).toEqual({ Ma: ["speaker Ma"] });
  expect(uses(indexes, "variables", text)).toEqual({ met: ["set met", "test met"] });
  expect(uses(indexes, "functions", text)).toEqual({ Play: ["call Play"], Has: ["call Has"], Build: ["call Build"] });
  expect(uses(indexes, "keywords", text)).toEqual({
    player: ["keyword <<player>>"],
    gold: ["keyword <<gold>>"],
    song: ["keyword <<song>>"],
    self: ["keyword <<self>>"],
  });
  expect(indexes.keywords.get("player")?.builtIn).toBe(true);
  expect(indexes.keywords.get("gold")?.builtIn).toBe(false);
});

test("reads the variables in Math and Compare parameters as Dialog splits them", () => {
  const text = [
    "# Start",
    "DO: Math, gold += 5",
    "DO: MathI, total = gold * price",
    "IF FUNCTION: Compare, total >= <<max>> = true => Start",
    "IF FUNCTION: CompareInt, 3 < lives = true => Start",
    "DO: Math, nonsense",
  ].join("\n");
  const indexes = index(text);
  expect(uses(indexes, "variables", text)).toEqual({
    gold: ["set gold", "test gold"],
    total: ["set total", "test total"],
    price: ["test price"],
    lives: ["test lives"],
  });
  expect(indexes.functions.get("Math")?.builtIn).toBe(true);
});

test("adds what dialog_data.json declares, used or not", () => {
  const indexes = index("# A\nMa: Hi\n", '{"characters": [{"name": "Ma"}, {"name": "Pa"}], "functions": {"Fade": {}}}');
  expect(indexes.speakers.get("Ma")?.declared?.data).toEqual({ name: "Ma" });
  expect(indexes.speakers.get("Pa")?.uses).toEqual([]);
  expect(indexes.functions.get("Fade")?.uses).toEqual([]);
});

test("layers the packages' files under the project's, and flags what two of them declare", () => {
  const from = (name: string, json: object) => ({ package: name, data: parseData(JSON.stringify(json)) });
  const packages = [
    from("com.first", {
      characters: [{ name: "Ma", color: "red" }, { name: "Jo" }],
      functions: { Join: { description: "first" } },
      variables: { Leader: {} },
    }),
    from("com.second", { characters: [{ name: "Ma" }], functions: { Join: {}, Leave: {} }, keywords: { Leader: {} } }),
  ];
  const project = parseData('{"characters": [{"name": "Jo", "color": "blue"}], "functions": {"Join": {}}}');
  const indexes = new ProjectIndex().build(project, packages, { path: "a.txt", text: "# A\nMa: Hi\n" });

  expect(indexes.speakers.get("Ma")?.declared).toMatchObject({ package: "com.first", data: { color: "red" } });
  expect(indexes.speakers.get("Ma")?.uses).toHaveLength(1);
  // The project's entry replaces the package's whole.
  expect(indexes.speakers.get("Jo")?.declared).toMatchObject({ package: null, data: { color: "blue" } });
  expect(indexes.functions.get("Join")?.declared).toMatchObject({ package: null, data: {} });
  expect(indexes.functions.get("Leave")?.declared?.package).toBe("com.second");
  // The same name in two sections is two things.
  expect(indexes.variables.get("Leader")?.declared?.package).toBe("com.first");
  expect(indexes.keywords.get("Leader")?.declared?.package).toBe("com.second");
  expect(indexes.clashes).toEqual([
    { section: "characters", name: "Ma", packages: ["com.first", "com.second"] },
    { section: "functions", name: "Join", packages: ["com.first", "com.second"] },
  ]);
});

test("resolves each script's links", () => {
  const { links } = index("==> B\n# A\n=> Gone\n## B\nMa: Hi\n- x => A\n").nodes.get("a.txt")!;
  expect(links.map(({ link, target }) => [link.value, target?.heading.name.value])).toEqual([
    ["B", "B"],
    ["Gone", undefined],
    ["A", "A"],
  ]);
});

test("every use in the corpus is at its position", () => {
  const project = new ProjectIndex();
  for (const [name, text] of corpus) project.set(name, text);
  const indexes = project.build(null, [], null);
  let count = 0;
  for (const kind of ["speakers", "variables", "functions"] as const) {
    for (const [name, { uses }] of indexes[kind]) {
      for (const use of uses) {
        const found = corpus.get(use.script)!.slice(use.from, use.to);
        // A name escaped or joined over lines isn't the same text in the source.
        if (!/[|\n]/.test(found)) expect(found, `${use.script}:${use.line}`).toContain(name);
        count++;
      }
    }
  }
  expect(count).toBeGreaterThan(50);
});
