import { expect, test } from "vitest";
import { type AssetList, findAssets } from "./assets";
import type { AssetFiles, ImageImport } from "./backend";
import { parseData } from "./projectData";

const slice = (name: string) => ({ name, x: 0, y: 0, width: 8, height: 8 });
const sliced = (...names: string[]): ImageImport => ({ isSprite: true, slices: names.map(slice) });

let asked: string[];

function find(files: Partial<AssetFiles>, assets?: object, imports: Record<string, ImageImport> = {}) {
  asked = [];
  return findAssets({ images: [], sounds: [], ...files }, assets ? parseData(JSON.stringify({ assets })) : null, async (images) => {
    asked.push(...images);
    return images.map((image) => imports[image] ?? null);
  });
}

const names = (list: AssetList | undefined) => list?.list.map(({ name }) => name);

test("by default, scripts name what's in any Resources folder, by its path there", async () => {
  const { portraits, sounds, groups } = await find({
    images: [
      "Assets/Art/Resources/Faces/mira 10.png",
      "Assets/Art/Resources/Faces/mira 2.png",
      "Assets/Art/loose.png",
      "Assets/Editor/Resources/icon.png",
      "Assets/Resources/v1.2.png",
    ],
    sounds: ["Assets/Resources/bell.ogg", "Assets/Sound/loose.ogg"],
  });
  expect(names(portraits)).toEqual(["Faces/mira 2", "Faces/mira 10", "v1.2"]);
  expect(names(sounds)).toEqual(["bell"]);
  expect(groups.size).toBe(0);
  expect(portraits.find("faces/MIRA 2")?.path).toBe("Assets/Art/Resources/Faces/mira 2.png");
  expect(portraits.find("mira 2")).toBeUndefined();
});

test("listed folders replace the default, and name files by their path in the folder", async () => {
  const { portraits, sounds } = await find(
    { images: ["Assets/Art/Mira/happy.png", "Assets/Artist/no.png", "Assets/Resources/a.png"], sounds: ["Assets/Resources/b.wav"] },
    { portraits: { folders: ["Assets\\Art\\", 7] } },
  );
  expect(names(portraits)).toEqual(["Mira/happy"]);
  expect(names(sounds)).toEqual(["b"]);
});

test("a folder listed from Resources keeps the names Unity loads by, and one listed by its path doesn't", async () => {
  const images = ["Assets/Art/Resources/Scenes/park.png", "Assets/Resources/Scenes/beach.png", "Assets/Resources/a.png"];
  const byResources = await find({ images }, { portraits: { folders: ["Resources/Scenes"] } });
  expect(names(byResources.portraits)).toEqual(["Scenes/beach", "Scenes/park"]);
  const byPath = await find({ images }, { portraits: { folders: ["Assets/Art/Resources/Scenes"] } });
  expect(names(byPath.portraits)).toEqual(["park"]);
});

test("a file in two listed folders is named from the first", async () => {
  const { portraits } = await find({ images: ["Art/Mira/a.png"] }, { portraits: { folders: ["Art/Mira", "Art"] } });
  expect(names(portraits)).toEqual(["a"]);
});

test("a sliced image goes by its file's name in Resources, and by its slices' elsewhere", async () => {
  const images = ["Art/sheet.png", "Resources/mira.png"];
  const { portraits } = await find(
    { images },
    { portraits: { folders: ["Resources", "Art"] } },
    { "Art/sheet.png": sliced("left", "right"), "Resources/mira.png": sliced("mira_0", "mira_1") },
  );
  expect(portraits.list.map(({ name, slice }) => [name, slice?.name])).toEqual([
    ["left", "left"],
    ["mira", "mira_0"],
    ["right", "right"],
  ]);
});

test("an image Unity doesn't import as a sprite says so, and one not imported yet doesn't", async () => {
  const { portraits } = await find({ images: ["Resources/a.png", "Resources/b.png"] }, undefined, {
    "Resources/a.png": { isSprite: false, slices: [] },
  });
  expect(portraits.list.map(({ notSprite }) => notSprite)).toEqual([true, false]);
});

test("a group takes the images and sounds whose own names match its pattern", async () => {
  const { groups } = await find(
    {
      images: ["Resources/Places/Scene (1).png", "Resources/Places/other.png", "Resources/Scene 2.png"],
      sounds: ["Resources/Places/scene hum.ogg"],
    },
    {
      groups: {
        Scenes: { folders: ["Resources/Places"], pattern: "Scene*" },
        Numbered: { pattern: "Scene (?)" },
        Broken: 3,
      },
    },
  );
  expect(names(groups.get("Scenes"))).toEqual(["Places/Scene (1)", "Places/scene hum"]);
  expect(names(groups.get("Numbered"))).toEqual(["Places/Scene (1)"]);
  expect(groups.get("Broken")?.list).toHaveLength(4);
});

test("only the images in use are asked about, once each", async () => {
  await find(
    { images: ["Resources/a.png", "Art/b.png"], sounds: ["Resources/c.ogg"] },
    { groups: { All: { folders: ["Resources"] } } },
  );
  expect(asked).toEqual(["Resources/a.png"]);
});
