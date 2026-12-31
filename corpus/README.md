# Test corpus

Dialog Writer has its own parser, which has to read scripts exactly as Dialog's does. The corpus is what holds it to that: a set of scripts, each with the result Dialog's own parser gives for it.

- `scripts/`: the scripts, written for these tests. Some are wrong on purpose.
- `expected/`: one `.json` per script, written by the generator. Don't edit these by hand.
- `generator/`: a small Unity project that runs Dialog's parser over the scripts.

## Adding or changing a script

Edit `scripts/`, then run:

```sh
npm run corpus
```

Read the change in `expected/` before committing it: it's what Dialog really does, which may not be what you meant the script to show. Do the same after a change to Dialog's format.

You need:

- A Mac with the Unity version named in `generator/ProjectSettings/ProjectVersion.txt`, installed through Unity Hub. For an editor somewhere else, or another system, set `UNITY_EDITOR` to its executable.
- [UnityPackages](https://github.com/yontalane/UnityPackages) cloned beside this repo. It can be open in Unity meanwhile.

Running the app's tests needs neither.

## What an expected file holds

- `data`: the `DialogData` Dialog produces, with every field.
- `randomSelections`: the queries whose starting response Dialog picks at random (`[select = ?]`), by their index in `nodes` and `lines`. Their `initialSelection` is written as 0. A query with only one response always starts on it, so it isn't listed.
- `warnings`: the lines Dialog drops, each with its line number and the reason from Unity's Console.
