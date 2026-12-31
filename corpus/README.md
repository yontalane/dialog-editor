# Test corpus

Dialog Writer has its own parser, which has to read scripts exactly as Dialog's does. The corpus is what holds it to that: a set of scripts, each with the result Dialog's own parser gives for it.

- `scripts/`: the scripts, written for these tests. Some are wrong on purpose.
- `expected/`: one `.json` per script, written by the generator. Don't edit these by hand.
- `generator/`: a small Unity project that runs Dialog's parser over the scripts.

## The scripts

- `whole-script` uses the format the way a writer would.
- The rest each cover one kind of line, or one thing about files: line endings, byte order marks, empty files. Each holds the ordinary forms, the odd ones Dialog accepts, and the ones it drops. Comments in a script say what its odd lines show.
- `line-endings-*`, `byte-order-mark`, `invalid-utf-8`, `invisible-characters` and `unusual-letters` depend on exact bytes that a text editor may change on saving. After editing one, check that its diff holds only what you meant to change.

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
