# Roadmap: what each milestone gives you

## How it works

- Dialog Writer is a desktop app for macOS and Windows.
- It reads your Unity project from disk. Unity doesn't need to be open.
- Your script files stay the source of truth: the tool only edits text, so comments and spacing survive.
- The tool's own notes go in `//@` comment lines, which Dialog ignores, and in one optional project file, `dialog_data.json`.
- Builds are published as GitHub releases. Until Release 1 they're unsigned, so macOS and Windows warn you the first time you open one.
- "Work" counts tasks by size, smallest to largest: S, M, L. An L is about one session.

## Milestone 1: You can write scripts

You can:

- Open a folder of Dialog scripts and edit them.
- See every kind of line highlighted: headings by level, speakers, portraits, links, keywords and comments.
- See, as you type, every line Unity would drop, with the reason and line number Unity's Console gives.
- See flagged: links to missing nodes, duplicate node names, unreachable nodes and misplaced responses.
- Browse a script's nodes in an outline, nested by level.
- Download a test build for Mac or Windows.

Work: 1 S, 4 M, 6 L. About 6 to 11 sessions.

## Milestone 2: The editor knows your project

You can:

- Open a Unity project from a start screen with your recent projects.
- Keep scripts open in tabs.
- Autocomplete speakers, nodes, variables, functions and keywords.
- Get the functions, variables and keywords a Unity package gives your game, with their descriptions, from the package's own `dialog_data.json`.
- Pick a character, then a mood, and get the right portrait name.
- Autocomplete portraits and sounds with previews and play buttons, Aseprite art and sprite slices included.
- Hover over a portrait, sound, node, variable or function to see it.
- Cmd+click a link to go to its node, and find every use of a name.
- Rename a node, variable or character across the project, with Undo.
- Add a new speaker to the cast just by writing their line, with Undo.
- See unknown portraits, sounds and speakers flagged, and names used only once.
- Insert longer forms from snippets, pressing Tab to move between their blanks.
- Press Cmd+Enter for a new line with the same speaker.
- Show a script's file in Finder or Explorer.
- Count on a backup before every save, and a warning when a file changed on disk.

Work: 5 S, 3 M, 9 L. About 9 to 15 sessions.

## Milestone 3: Panels

You can:

- See every problem in the project in one list, and click one to jump to it.
- Browse your scripts with their descriptions, characters and problem counts, and filter them.
- Keep a cast list: descriptions, colors, aliases, and portraits by mood.
- See where each variable, keyword and function is set and used, with descriptions.
- Spot variables that are set but never tested, or tested but never set.
- Describe each function's parameter, so it autocompletes and gets checked.
- Browse portraits, sounds and asset groups with previews, and spot unused ones.
- Find and replace across scripts, in spoken text only or for one speaker.
- See the functions your game's code defines that no script uses yet.

Work: 2 S, 1 M, 6 L. About 6 to 8 sessions.

## Milestone 4: Project add-ons

You can:

- Add your project's own rules in a `DialogWriter/` folder: checks, asset previews, a character source, the order of scripts, and forms that write text for you.
- Write add-ons with autocomplete, from a typed API.
- Choose whether a project's add-ons run, the first time you open it.
- Keep working if an add-on breaks: it's switched off, with a notice.

Work: 1 S, 2 M, 3 L. About 3 to 6 sessions.

## Milestone 5: Release 1

You can:

- Install a signed app on Mac, or use an installer on Windows.
- Get updates automatically.
- Choose light or dark, the fonts and the colors.
- Follow a user guide.

Work: 2 S, 1 M, 4 L. About 4 to 6 sessions.

## Milestone 6: Play mode

You can:

- Play a script beside its text, with portraits, sounds and responses.
- Start anywhere, with variables set by hand.
- Answer your game's function checks yourself as it plays.
- Step back through what you've played and take the other branch.
- See add-ons show their own effects while it plays, such as a change of scene.

Work: 1 S, 2 M, 4 L. About 4 to 7 sessions.

## Milestone 7: See the graph

You can:

- See a script as boxes and arrows, alone or beside its text.
- See `##` and `###` nodes as canvases around the nodes they hold.
- Tell links apart: jumps, responses, conditions, fall-through, missing nodes.
- See portraits on lines and character colors on nodes.
- Lay the graph out automatically; zoom, pan and search; double-click to jump to the text.

Work: 1 S, 1 M, 5 L. About 5 to 7 sessions.

## Milestone 8: Edit in the graph

You can:

- Create, delete, rename, recolor and move nodes, into another canvas too.
- Link a line to a node by dragging; unlink; reorder lines.
- Add and edit lines with the character and mood pickers.
- Add sticky notes.
- Undo graph edits and typing alike, in order.

Work: 2 S, 4 M, 5 L. About 5 to 10 sessions.

## In all

- Work: 15 S, 18 M, 42 L.
- About 42 to 68 sessions, 28 to 45 of them up to Release 1.
- Milestone 6 and Milestones 7 and 8 can come in either order, chosen from feedback on Release 1.

## Not in the plan

- JSON scripts and `DialogDataContainer` assets.
- Running inside Unity.
- Linux.
- Changing the script format to suit the tool.
- A graph of a whole project: each script stands alone.
- Previews of prefabs, Addressables, or assets your game loads its own way, unless you list their folders.

## Extras, on request

- Localization.
- Exports: a voice recording sheet, a screenplay, the graph as an image.
- Optional auto-formatting.
- "Open in Dialog Writer" on a script in Unity.
