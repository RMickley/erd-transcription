# erd-transcription

Tools for turning hand-drawn ER diagrams (student submissions as PNG) into
JSON and checking the result.

- **user-tools/** is for the people who do the transcription. A small web app:
  it shows a submission, you enter the diagram, and it is saved as JSON.
  Comes with points, an avatar and a shop.
- **dev-tools/** is for whoever reviews the transcriptions. A dashboard to check
  transcriptions and corrections, release finished sets and export them.
- **notation/** describes the ERD notation (erd_schlageter) that both use.

You need **Node.js 20+**. The dashboard also needs **Python 3.11**.

## Transcription app (user-tools)

```bash
cd user-tools
npm start                 # http://localhost:8080
```

You log in by picking a name from a list, no password. Set the names with `ERFASSER`:

```bash
ERFASSER=anna,ben npm start              # macOS / Linux
$env:ERFASSER = "anna,ben"; npm start    # Windows PowerShell
```

Optional: `npm run shop` in a second terminal starts the shop
(http://localhost:8081). Press `?` in the app for all keyboard shortcuts.
Results are saved in `user-tools/out/`. That folder is not in git, so back it up.

## Review dashboard (dev-tools)

```bash
pip install -r dev-tools/python/requirements.txt   # first time only
cd dev-tools/dashboard
npm ci                                              # first time only
npm run dev                                         # http://localhost:5180
```

The review status (what is checked and released) is stored in `dev-tools/state/`.
It is not in git, only the lists of notations and error classes are.

## Good to know

- The interface and most code comments are in German.
- `user-tools/README.md`, `user-tools/design.md` and `dev-tools/dashboard/README.md`
  are design notes from the earlier repo. Their paths are outdated, the ideas still hold.

## License

MIT, see [LICENSE](LICENSE). One exception: the German word list
`dev-tools/python/comparator/normalization/lang/data/lemmas-de.json` is derived from the
[Open German WordNet (OdeNet)](https://ikum.mediencampus.h-da.de/projekt/open-de-wordnet-initiative/)
and is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
