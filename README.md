# Planet Graph

A calm 3D graph view for [Obsidian](https://obsidian.md). Folders become planets with rings, notes gather around them, and when you pick a note its links light up while the rest of the vault fades back.

![Overview](docs/overview.png)

## Features

- **Folders as planets.** Every folder is a hub with a ring, so the structure of the vault is visible at a glance, even when notes have few links between them.
- **Focus on a note.** Click a note to fly to it: its links get highlighted, a pulse marks it, and a side card lists its neighbors. Click again (or ⌘/Ctrl-click) to open it.
- **Live.** Uses Obsidian's own link index and updates as you write, rename or delete notes.
- **Search.** Press `/`, type, press Enter; Enter again jumps to the next match.
- **Filter by folder.** Click a folder in the legend to hide it, ⌥/Alt-click to show only that folder. The legend can be collapsed.
- **Fits your theme.** Background, labels and panels follow your light or dark theme. Folder colors are assigned automatically and can be overridden.
- **Offline.** All libraries are bundled, nothing is loaded from the network.

![Selected note](docs/selected.png)

## Controls

| Action | How |
| --- | --- |
| Rotate | drag |
| Zoom | pinch / scroll |
| Pan | ⇧ + drag |
| Select a note | click |
| Open a note | click the selected note again, ⌘/Ctrl-click, or Enter |
| Search | `/` |
| Back to overview | `Esc` or ⌂ |

## Settings

- **Excluded paths**: one folder or file per line (`Templates`, `Private.md`). Excluded notes never reach the graph.
- **Folder colors**: one per line, `Folder: #hex`.
- **Auto-rotate**: slowly spin the graph until you touch it.

## Install

Not in the community catalog yet. Two ways:

1. **BRAT**: install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, then *Add beta plugin* → `spasster/obsidian-planet-graph`.
2. **Manually**: download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/spasster/obsidian-planet-graph/releases/latest) into `<vault>/.obsidian/plugins/planet-graph/`, then enable *Planet Graph* in *Settings → Community plugins*.

Open it with the orbit icon in the left ribbon or the command *Open planet graph*. Desktop only.

## Build

```bash
npm install
npm run build                    # → dist/
npm run build -- /path/to/vault  # also copies into the vault's plugins folder
npm run typecheck
```

Built with TypeScript, [3d-force-graph](https://github.com/vasturiano/3d-force-graph), [three.js](https://threejs.org) and esbuild. Pushing a tag builds a GitHub release automatically.

## License

MIT
