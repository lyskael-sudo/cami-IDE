# Extensions Cami

Cami extensions are JSON manifests. They do not contain or execute JavaScript, Node.js, shell commands, HTML, or CSS. This keeps third-party extensions isolated while still allowing them to contribute editor commands, command-palette menu aliases, text panels, Monaco themes, and basic language configuration.

## Local installation

Open **Extensions** from the activity bar, choose **Installer un manifeste local**, and select a `.json` file. Installed extensions are stored in Cami's user data directory, separately from the workspace. They can be enabled, disabled, updated from the catalogue, or uninstalled in the same view.

## GitHub catalogue

The configured catalogue repository is [`lyskael-sudo/ext-cami-IDE`](https://github.com/lyskael-sudo/ext-cami-IDE). The repository must contain a `registry.json` at its root and one manifest at the path declared for each entry:

```text
registry.json
extensions/
└── sample-tools/
    └── manifest.json
```

The catalogue format is versioned. `sha256` must be the SHA-256 digest of the exact UTF-8 bytes of the referenced manifest:

```json
{
  "version": 1,
  "extensions": [
    {
      "id": "sample-tools",
      "version": "1.0.0",
      "description": "Exemples de commandes et de contributions.",
      "manifestPath": "extensions/sample-tools/manifest.json",
      "sha256": "REPLACE_WITH_THE_64_CHARACTER_SHA256"
    }
  ]
}
```

Generate the digest after the manifest is finalized:

```sh
sha256sum extensions/sample-tools/manifest.json
```

The manifest path is constrained to `extensions/<id>/manifest.json`; Cami checks the digest and validates all contribution data before saving it. The marketplace cannot list extensions until `registry.json` and manifests have been published to the configured repository.

## Manifest format

Every manifest has `id`, `name`, `publisher`, `version` (semantic `x.y.z`), `description`, and a `contributes` object. Empty contribution arrays may be omitted.

```json
{
  "id": "sample-tools",
  "name": "Sample Tools",
  "publisher": "Cami Community",
  "version": "1.0.0",
  "description": "Adds a navigation command, a help panel, a theme and a small language configuration.",
  "contributes": {
    "commands": [
      { "id": "open-explorer", "title": "Open Explorer", "action": "show-explorer" }
    ],
    "menus": [
      { "id": "sample-menu", "title": "Sample: Open Explorer", "command": "open-explorer" }
    ],
    "panels": [
      { "id": "help", "title": "Sample Help", "content": "This panel is rendered as plain text." }
    ],
    "themes": [
      {
        "id": "sample-dark",
        "label": "Sample Dark",
        "base": "vs-dark",
        "colors": { "editor.background": "#101820", "editor.foreground": "#d8e2ec" },
        "rules": [{ "token": "keyword", "foreground": "#80cbc4", "fontStyle": "bold" }]
      }
    ],
    "languages": [
      {
        "id": "samplelang",
        "extensions": [".sample"],
        "aliases": ["Sample Language"],
        "keywords": ["let", "return"],
        "lineComment": "//",
        "blockComment": ["/*", "*/"],
        "brackets": [["{", "}"], ["(", ")"]]
      }
    ]
  }
}
```

Supported command actions are `open-settings`, `show-explorer`, `show-search`, `show-git`, `show-debug`, `show-tasks`, `show-gole`, and `toggle-terminal`. Menus are additional named entries in the command palette and must reference a command in the same manifest. Panels are plain text, not HTML or Markdown. Theme colors must be hex colors. Language contributions provide extension mapping, keyword highlighting, comments, and bracket pairs; they do not install language servers.

Only publish extensions you trust. SHA-256 detects mismatched catalogue content but is not a publisher signature; repository write access controls what appears in this catalogue.
