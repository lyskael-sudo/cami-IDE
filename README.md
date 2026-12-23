# Cami

# Cami IDE

<p align="center">
  <a href="https://github.com/lyskael-sudo/cami-IDE">
    <img src="assets/icons/cami.png" width="400" alt="Cami-IDE">
  </a>
</p>

Cami est un IDE de bureau en cours de création, conçu pour offrir une expérience de développement inspirée des éditeurs modernes comme VS Code. Il est construit avec Electron, React, TypeScript et Monaco Editor.

> **État du projet :** prototype fonctionnel en évolution. Plusieurs fonctions centrales d’un IDE sont déjà présentes, mais Cami n’a pas encore la parité avec un IDE mature. Les fonctions décrites ci-dessous reflètent le code du dépôt, pas une promesse de compatibilité complète.

**Dernière mise à jour :** 28 novembre 2026

## Sommaire

- [Fonctionnalités disponibles](#fonctionnalités-disponibles)
- [Langages et outils externes](#langages-et-outils-externes)
- [Ce qui manque pour un IDE complet](#ce-qui-manque-pour-un-ide-complet)
- [Technologies et architecture](#technologies-et-architecture)
- [Prérequis](#prérequis)
- [Installation et développement](#installation-et-développement)
- [Dépannage de Gole et DeepSeek](#dépannage-de-gole-et-deepseek)
- [Mesure des performances](#mesure-des-performances)
- [Configuration d’un espace de travail](#configuration-dun-espace-de-travail)
- [Raccourcis](#raccourcis)
- [Sécurité et limites connues](#sécurité-et-limites-connues)
- [Feuille de route](#feuille-de-route)
- [Maintenir cette documentation](#maintenir-cette-documentation)

## Fonctionnalités disponibles

### Édition

- Éditeur Monaco, thème sombre, coloration syntaxique et workers dédiés.
- Aperçu Markdown côte à côte, actualisé en direct pendant l’édition et sécurisé contre le HTML actif.
- Onglets, fichiers modifiés non enregistrés, sauvegarde individuelle ou globale.
- Deux panneaux d’édition, déplacement entre les fichiers ouverts et restauration d’une session.
- Explorateur de fichiers avec création, renommage et suppression vers la corbeille.
- Ouverture rapide de fichiers et recherche textuelle dans l’espace de travail.
- Chargement différé de Monaco, des services LSP et des panneaux lourds jusqu’à leur première utilisation.
- Réglages persistants : thèmes Monaco Cami Sombre, Cami Clair, Contraste Élevé et Dracula, taille de police, tabulations, retour à la ligne, minimap, numéros de ligne absolus/relatifs/masqués, ligatures, coloration des paires, défilement épinglé et taille de police du terminal. L’interface de Cami reste sombre ; le choix de thème s’applique à l’éditeur Monaco.
- Icônes de langages dans les onglets, l’explorateur, la palette de fichiers et la barre d’état (C, C++, CSS, Docker, Go, HTML, JavaScript, JSON, PHP, Python, Ruby, Rust, TypeScript et YAML), avec une icône générique pour les autres fichiers.
- Fermeture groupée des onglets et indicateur visuel et accessible des fichiers modifiés.

### Développement

- Terminal intégré basé sur xterm.js et node-pty.
- Lancement de Gole avec choix persistant du navigateur (Cami/WebKit, Chromium, Firefox, Brave, LibreWolf ou Tor Browser) et du fournisseur IA (DeepSeek, Gemini ou API compatible OpenAI/locale). Les API compatibles prennent une URL de base, un modèle et une clé facultative.
- Fournisseurs Gole **OpenAI-Compatible / Local API** pour Ollama ou llama.cpp Server, et **OpenRouter** avec choix du modèle. Ces fournisseurs utilisent `POST /chat/completions` sans navigateur. Les réglages, dont les clés API, sont enregistrés avec des permissions restreintes dans `userData/gole/preferences.json`, jamais dans les fichiers du workspace.
- Gole demande une approbation explicite avant chaque modification de fichier, commande shell, lancement de sous-agent ou appel MCP; l’utilisateur peut refuser une action ou arrêter la tâche.
- Confiance par workspace persistée dans `userData/workspace-trust.json`. Un workspace non approuvé utilise le mode restreint : édition en lecture seule, aucune tâche, aucun terminal, aucun serveur LSP/DAP ni outil Gole autorisé.
- Chat Gole intégré à la barre latérale : tapez `/` dans le champ de message pour ouvrir les commandes, notamment `/new` ou `/clear` pour démarrer une session vierge, `/settings` pour les réglages et `/help` pour l’aide. L’état d’exécution, les appels d’outils et les réponses sont visibles dans Cami ; les changements de fichiers sont repris par l’explorateur et l’éditeur.
- Gestionnaire d’extensions dans la barre d’activité : installation locale de manifestes, activation/désactivation, désinstallation et catalogue GitHub. Les extensions peuvent déclarer des commandes et alias de menu, panneaux textuels, thèmes Monaco et langages avec commentaires, paires et mots-clés.
- Gole reçoit la consigne d’écrire en français et en anglais, côte à côte, les commentaires et docstrings qu’il ajoute ou modifie ; il doit éviter les commentaires inutiles. C’est une instruction au modèle, pas une garantie mécanique.
- Vue Git : état du dépôt, diff, staging, commit et changement de branche.
- Tâches issues des scripts `package.json` ou des fichiers `.cami/tasks.json` et `.vscode/tasks.json`, avec validation JSON, champs obligatoires et vérification des exécutables dans `PATH`.
- Commande **« Cami: Initialize C / C++ / Rust Workspace Tasks »** dans `Ctrl/Cmd+Shift+P`, qui crée `.cami/tasks.json` et `.cami/language-servers.json` sans écraser les fichiers existants.
- Exécution directe de certains fichiers : JavaScript, TypeScript (si `tsx` ou `ts-node` est installé), Python, Go, Ruby, PHP et scripts shell.
- Débogueur Node.js et prise en charge d’adaptateurs compatibles avec le protocole DAP, selon leur configuration.
- Intégration Language Server Protocol (LSP) : diagnostics, complétion, navigation, symboles, renommage et formatage, selon le serveur utilisé.
- Palette de commandes, symboles, tâches et configurations de débogage.

### Langages

Monaco reconnaît déjà un ensemble de langages pour la coloration syntaxique. Cela ne signifie pas que chaque langage dispose automatiquement de diagnostics, de complétion ou d’un débogueur.

| Langage | Édition / coloration | Outils de langage |
|---|---|---|
| C | Oui (`.c`, `.h`) | `clangd` externe |
| C++ | Oui (`.cc`, `.cpp`, `.cxx`, `.hpp`) | `clangd` externe |
| Rust | Oui (`.rs`) | `rust-analyzer` externe |
| JavaScript / TypeScript | Oui | Services intégrés à Monaco et options LSP |
| Python, Go, PHP, Ruby | Oui | Serveur LSP externe pris en charge |
| CSS, HTML, JSON, YAML, Shell, Dockerfile, et autres | Selon l’extension | Certains serveurs intégrés, ou configuration LSP personnalisée |

**C, C++ et Rust sont donc déjà reconnus par Cami.** Les serveurs `clangd` et `rust-analyzer` ne sont pas fournis par Cami : ils doivent être installés séparément et disponibles dans le `PATH`. L’exécution directe d’un fichier C, C++ ou Rust n’est pas encore proposée par le bouton d’exécution automatique ; utilisez une tâche de workspace ou le terminal. Le débogage de ces langages nécessite une configuration d’adaptateur DAP compatible.

## Ce qui manque pour un IDE complet

Les éléments suivants sont des besoins identifiés, pas des fonctionnalités actuellement garanties :

- Étendre les tests automatisés aux composants React, aux appels IPC Electron complets et à davantage de scénarios d’intégration.
- Installation, activation, désactivation et mise à jour d’extensions depuis une interface dédiée.
- Des workflows plus complets de compilation, exécution et débogage pour C, C++, Rust et d’autres langages.
- Des fonctions Git plus avancées : pull, push, résolution de conflits et historique visuel complet.
- Des préférences persistantes plus étendues, des thèmes configurables et des paramètres par workspace.
- Une expérience de recherche et d’indexation validée sur de très grands dépôts.
- Des mesures reproductibles du temps de démarrage et de la consommation mémoire sur les plateformes prises en charge.
- Une stratégie de mises à jour, de signature et de publication avec documentation utilisateur.
- L’accessibilité, la localisation et les tests de compatibilité à compléter.

## Technologies et architecture

- **Application desktop :** Electron
- **Interface :** React 19 et TypeScript strict
- **Éditeur :** Monaco Editor
- **Terminal :** xterm.js et node-pty
- **État de l’interface :** Zustand
- **Build :** Vite et vite-plugin-electron
- **Distribution :** electron-builder

```text
cami/
├── src/
│   ├── main/         # Fenêtre Electron, IPC, fichiers, Git, tâches, LSP, débogage
│   ├── preload/      # API typée et limitée exposée à l’interface
│   └── renderer/     # Interface React, Monaco et état applicatif
├── gole/             # Agent Gole intégré et son navigateur compagnon C++
├── native/
│   └── webkit-browser/ # Navigateur GTK/WebKit réparti en modules C++
├── scripts/          # Tests, build et création du paquet DEB
├── index.html
├── vite.config.ts
├── electron-builder.yml
└── package.json
```

Le renderer n’accède pas directement aux API Node.js : les opérations passent par le preload et des handlers IPC du processus principal. La fenêtre active `contextIsolation`, `sandbox` et `webSecurity`, et désactive `nodeIntegration`.

## Prérequis

- Node.js **22.12 ou plus récent** (voir `engines` dans `package.json`).
- npm.
- Les dépendances natives nécessaires à `node-pty` sur le système de développement.
- Pour lancer Gole dans Cami sous Linux : GTK 3, WebKitGTK 4.1, JSON-GLib, CMake et Ninja. Gole se trouve dans `cami/gole`. `../install-cami-gole-deps.sh --npm-only` installe les dépendances npm et compile le navigateur natif. `CAMI_GOLE_ENTRY` et `GOLE_WEBKIT_BINARY` permettent de configurer des chemins personnalisés.
- Pour les fonctions de langage, les outils correspondants installés séparément : par exemple `clangd` pour C/C++ et `rust-analyzer` pour Rust.

## Installation et développement

Depuis le dossier `cami` :

```bash
npm ci
npm run dev
```

Dans le panneau **Gole**, choisissez un navigateur et un fournisseur IA, puis cliquez sur **Appliquer** avant d’envoyer un message. Le choix est enregistré dans les données utilisateur de Cami. Par défaut, Gole utilise **Navigateur Cami** (WebKitGTK, Linux uniquement) et **DeepSeek**. Chromium, Firefox, Brave, LibreWolf et Tor Browser nécessitent que le navigateur choisi soit installé et disponible ; leurs fenêtres ne sont pas positionnées par Cami. Gemini est également disponible, sous réserve d’une connexion valide chez Google.

Pour Ollama, llama.cpp Server, OpenRouter ou un autre endpoint compatible OpenAI, sélectionnez **OpenAI-Compatible / Local API**, renseignez l’URL de base et le modèle, puis ajoutez une clé uniquement si l’endpoint en exige une. Cet mode utilise directement `POST /chat/completions` : il ne nécessite ni navigateur web ni session persistante. La configuration Gole est stockée dans le dossier utilisateur de Cami avec des permissions restreintes sur les plateformes Unix ; elle ne doit pas être placée dans `gole.config.json` ou les fichiers du workspace.

Gole et le navigateur Cami/WebKit sont inclus dans le paquet Linux ; le paquet utilise le runtime Node embarqué par Electron. Les données de Gole sont stockées dans le dossier utilisateur de Cami ; au premier lancement, les fichiers de `~/.gole` sont copiés sans écraser les données déjà présentes. L’ancien dossier n’est pas supprimé. Les profils de navigateur conservent localement les cookies et les données de site. Cami ne mémorise ni ne stocke les mots de passe des fournisseurs web et ne peut garantir qu’une session restera valide. Consultez la section [Dépannage de Gole et DeepSeek](#dépannage-de-gole-et-deepseek) en cas de demande de reconnexion.

Le chat Gole est aussi disponible avec l’icône robot de la barre d’activité. Ouvrez d’abord un workspace, puis envoyez un message : Cami démarre Gole en arrière-plan avec ce workspace et affiche les étapes d’outils et la réponse. Les fichiers modifiés sont détectés par le watcher de Cami ; les buffers propres déjà ouverts sont rechargés, tandis que les buffers non enregistrés sont conservés et un avertissement est ajouté à la vue Sortie en cas de conflit. Les commandes de Gole s’exécutent dans son propre processus (elles ne sont pas saisies dans le terminal xterm de Cami), mais leurs résultats sont également ajoutés à Sortie. Avec **Navigateur Cami**, le navigateur C++/WebKitGTK s’ouvre dans une fenêtre GTK séparée, positionnée près de Cami (à droite si l’espace le permet, sinon à gauche). Le gestionnaire de fenêtres peut ajuster cette position, notamment sous Wayland ; la fenêtre reste déplaçable.

Le serveur Vite de développement utilise `127.0.0.1:5173`.

La barre de menus de Cami reste visible par défaut sous Linux et Windows. Elle comprend les menus Fichier, Édition, Sélection, Accéder, Affichage, Exécution, Terminal et Aide. Sur macOS, les menus sont affichés dans la barre de menus système.

Pour prévisualiser une application web, cliquez **Aperçu Web** dans la barre d’état, choisissez **Serveur statique** ou **Serveur PHP** : le site s’affiche directement dans le panneau de Cami et se recharge au besoin. Le raccourci est `Ctrl+Shift+W`; l’action figure aussi dans le menu **Affichage**, la palette de commandes et l’écran d’accueil. Le serveur statique sert HTML, CSS, JavaScript et les ressources du workspace ; PHP lance `php -S` et exécute les fichiers `.php` si PHP est installé. Approuvez le workspace avant de démarrer un serveur. Les deux serveurs écoutent uniquement sur l’interface locale et s’arrêtent avec Cami. Une adresse HTTP/HTTPS saisie manuellement peut toujours s’ouvrir dans la fenêtre navigateur Chromium ou WebKitGTK. Le menu de langage dans la barre d’état permet aussi de choisir le mode d’édition du fichier actif ; le clic droit sur un onglet propose les actions de fermeture, de copie du chemin et d’ouverture dans l’autre volet.

Commandes disponibles :

```bash
npm run typecheck  # Vérification TypeScript
npm run build      # Vérification TypeScript puis builds renderer, main et preload
npm test           # Vérification TypeScript et tests de Gole
npm run native:build # Compilation du navigateur C++/GTK/WebKit
npm run dist       # Build, navigateur natif Linux et création des installateurs
npm run dist:dir   # Build, navigateur natif Linux et application non installée
npm run preview:dist # Lancer la version compilée dans un profil de test séparé
./scripts/test.sh      # Tests automatisés
./scripts/build.sh     # Navigateur natif, application empaquetée et commande de lancement
./scripts/build-deb.sh # Création et vérification du paquet .deb Linux
```

Sur Linux, `npm run dist:dir` recompile maintenant aussi le navigateur natif WebKit avant de l’inclure dans l’application. Lancez ensuite la version fraîchement compilée avec `npm run preview:dist` (ou `./release/linux-unpacked/cami --cami-preview-instance` depuis la racine). Le mode de test est visuellement marqué **TEST** et utilise un profil persistant séparé de l’installation habituelle : le workspace sélectionné et son approbation sont restaurés au prochain lancement, sans partager les préférences ni les données avec Cami installé. Son verrou d’instance reste distinct de celui de l’application habituelle. Un simple `npm run build` ne met à jour que les fichiers de compilation et ne rafraîchit pas l’application empaquetée. Le lancement depuis l’icône d’une installation système démarre toujours cette installation ; pour voir la dernière version, utilisez `npm run preview:dist`.

La configuration electron-builder prévoit des cibles Windows (NSIS), macOS (DMG et ZIP) et Linux (AppImage et DEB), en x64 et arm64. La création de paquets dépend de l’OS hôte, des outils natifs et de la disponibilité des binaires précompilés ; les cibles doivent être vérifiées sur les plateformes de publication.

## Dépannage de Gole et DeepSeek

### Gole redemande une connexion pendant une analyse

Une demande de reconnexion peut signaler une session expirée, mais aussi un problème côté fournisseur. Dans les captures examinées le 15 novembre 2026, DeepSeek affichait que le compte était suspendu jusqu’au **18 novembre 2026 à 19:15** (le fuseau horaire n’était pas indiqué). La page de suspension ne présentait pas de formulaire de connexion : elle pouvait donc être prise à tort pour un problème de session ou de saisie du message.

Cami détecte maintenant le message de suspension et l’affiche comme tel, au démarrage comme pendant la récupération d’une session. Il ne peut ni lever la suspension ni confirmer que le compte est de nouveau autorisé : seul DeepSeek peut le faire. Contactez le fournisseur ou attendez la fin annoncée. Réinstaller Cami, effacer les cookies ou enregistrer le mot de passe dans Cami ne lève pas une suspension et peut faire perdre des données de session.

### Rétablir et vérifier le fonctionnement

1. Vérifiez que DeepSeek a effectivement levé la suspension. Si le fournisseur affiche encore ce message, la reconnexion dans Cami ne peut pas résoudre le problème.
2. Lancez une version de Cami qui contient le diagnostic de suspension. Ouvrez le navigateur compagnon et reconnectez-vous uniquement si DeepSeek affiche une page de connexion normale.
3. Envoyez d’abord un court message sans effet sur vos fichiers, puis fermez et relancez Cami pour vérifier que la session du profil WebKit est toujours disponible.
4. Lancez ensuite une petite analyse de dossier. Si une reconnexion normale survient, reconnectez-vous dans le navigateur compagnon ; Gole reprend le message interrompu. Il ne rejoue pas les actions d’outils déjà terminées.
5. Si le problème revient, notez le texte exact affiché par DeepSeek et par Gole. Une nouvelle mention de suspension doit être traitée par DeepSeek ; une page de connexion sans suspension correspond à une session expirée ; une autre erreur nécessite d’examiner les journaux de Gole et la version de Cami.

Les cookies et données de site sont conservés dans le profil WebKit de Cami, sous réserve des règles du fournisseur, de l’expiration de la session et des paramètres du compte. Les mots de passe ne sont pas enregistrés par Cami. Cette séparation est intentionnelle : la persistance du profil aide à retrouver une session, mais ne garantit ni la connexion permanente ni la réactivation d’un compte suspendu.

## Mesure des performances

Lors d’une mesure locale sous Linux, avec un workspace restauré mais sans fichier éditeur ouvert, le chargement différé a donné les résultats suivants :

| Mesure | Avant | Après |
|---|---:|---:|
| Bundle JavaScript d’entrée, non compressé | 4 720 241 octets | 323 621 octets |
| Heap JavaScript utilisé par le renderer | 18 160 508 octets | 9 604 728 octets |
| RSS du renderer | 244 804 KiB | 139 440 KiB |

Sur cette comparaison ponctuelle, le bundle d’entrée baisse d’environ 93 %, le heap de 47 % et le RSS du renderer de 43 %. Ce n’est pas encore un benchmark reproductible : les valeurs dépendent de la machine et ne mesurent pas l’édition d’un fichier. Les principales fonctions Monaco sont désormais chargées à la demande ; le chunk Monaco dédié reste volumineux (environ 2,74 Mo non compressé). La consommation mémoire lors de l’édition, avec LSP et workers actifs, reste à mesurer.

## Configuration d’un espace de travail

Cami accepte des tâches dans `.cami/tasks.json` ou `.vscode/tasks.json`. Exemple de tâche pour compiler un fichier Rust :

```json
{
  "tasks": [
    {
      "label": "Compiler le projet Rust",
      "type": "process",
      "command": "cargo",
      "args": ["build"],
      "options": {
        "cwd": "${workspaceFolder}"
      },
      "group": "build"
    }
  ]
}
```

Les commandes de tâches exécutent des programmes du système dans le dossier du workspace. Pour C ou C++, configurez de la même façon `cmake`, `ninja`, `make` ou le compilateur de votre choix.

Les serveurs LSP personnalisés peuvent être déclarés dans `.cami/language-servers.json` :

```json
{
  "servers": [
    {
      "id": "clangd-custom",
      "label": "clangd",
      "languages": ["c", "cpp"],
      "command": "clangd",
      "args": []
    }
  ]
}
```

Les configurations de lancement et de débogage sont lues depuis `.cami/launch.json` ou `.vscode/launch.json`. La prise en charge dépend du type de configuration et de la présence de l’exécutable ou de l’adaptateur concerné.

Depuis la palette de commandes, **Cami: Initialize C / C++ / Rust Workspace Tasks** crée les modèles `.cami/tasks.json` et `.cami/language-servers.json`. La génération ne remplace jamais un fichier existant. Les erreurs de JSON, les champs obligatoires manquants ou les binaires absents sont affichés dans la sortie Cami.

## Raccourcis

Les raccourcis utilisent `Ctrl` sous Windows/Linux et `⌘` sous macOS, sauf indication contraire.

| Raccourci | Action |
|---|---|
| `Ctrl/⌘+P` | Ouvrir rapidement un fichier |
| `Ctrl/⌘+Shift+P` | Palette de commandes |
| `Ctrl/⌘+O` | Ouvrir un dossier |
| `Ctrl/⌘+N` | Nouveau fichier |
| `Ctrl/⌘+Shift+N` | Nouveau dossier |
| `Ctrl/⌘+S` | Enregistrer |
| `Ctrl/⌘+Alt+S` | Tout enregistrer |
| `Ctrl/⌘+W` | Fermer l’onglet actif |
| `Ctrl/⌘+Shift+F` | Recherche |
| `Ctrl/⌘+B` | Afficher/masquer la barre latérale |
| `Ctrl/⌘+J` | Afficher/masquer le panneau inférieur |
| `Ctrl/⌘+\`` | Afficher/masquer le terminal |
| `F5` | Démarrer ou continuer le débogage |
| `Shift+F5` | Arrêter le débogage |
| `F9` | Ajouter/retirer un point d’arrêt |
| `F10` / `F11` / `Shift+F11` | Pas à pas / entrer / sortir |

Les raccourcis indiqués sont ceux déclarés par l’application ; certains peuvent dépendre du focus ou du système.
Les barres latérales et le panneau inférieur peuvent aussi être redimensionnés par glisser-déposer ; leurs tailles et leur visibilité sont enregistrées localement.

## Sécurité et limites connues

- Les extensions Cami actuelles sont déclaratives : aucun JavaScript d’extension n’est exécuté. Les actions de commandes sont choisies parmi une liste autorisée; le contenu des panneaux est affiché comme texte. Le registre configuré est [`lyskael-sudo/ext-cami-IDE`](https://github.com/lyskael-sudo/ext-cami-IDE). Il doit contenir `registry.json` et les manifestes décrits ci-dessous pour que le catalogue en ligne soit disponible.
- Format du catalogue et manifeste complet : voir [EXTENSIONS.md](./EXTENSIONS.md). Les chemins doivent suivre `extensions/<id>/manifest.json`; le hachage est vérifié avant l’installation.
- Un manifeste utilise `id`, `name`, `publisher`, `version`, `description` et `contributes`, avec les listes optionnelles `commands` (`id`, `title`, action autorisée), `menus` (`id`, `title`, référence à une commande), `panels` (`id`, `title`, `content`), `themes` (`id`, `label`, `base`, couleurs hexadécimales et règles de tokens) et `languages` (`id`, `extensions`, `aliases`, `keywords`, commentaires et paires). Les actions disponibles sont `open-settings`, `show-explorer`, `show-search`, `show-git`, `show-debug`, `show-tasks`, `show-gole` et `toggle-terminal`.
- Les tâches, compilateurs, serveurs LSP et adaptateurs DAP configurés par un workspace peuvent lancer des processus locaux. N’ouvrez et n’exécutez que des projets auxquels vous faites confiance.
- Les opérations de lecture et d’écriture de fichiers sont limitées au workspace et les liens symboliques sont résolus avant l’accès.
- Le terminal intégré donne accès au shell de l’utilisateur : il a volontairement les capacités du compte qui exécute Cami.
- Le chat Gole peut lire et modifier les fichiers et exécuter des commandes locales avec les droits de l’utilisateur. N’envoyez pas d’informations sensibles à un fournisseur IA et ne l’utilisez que dans un workspace de confiance.
- Les intégrations IA sélectionnables sont DeepSeek, Gemini et OpenAI-Compatible / Local API. HackerAI, Venice et Mistral sont encore des adaptateurs incomplets dans Gole et ne sont donc pas proposés comme choix fonctionnels.
- Les serveurs de langage externes ont leurs propres dépendances, consommation mémoire et niveau de sécurité ; Cami ne les inclut pas dans ses installateurs.
- Le build signale encore des chunks volumineux associés à Monaco ; l’impact sur la mémoire une fois un fichier ouvert reste à mesurer.
- `npm test` vérifie TypeScript, les frontières de chemins et la confiance workspace, les conflits de fichiers, les configurations compilées et exécute les tests de Gole.

## Feuille de route

Cette liste décrit des axes de travail ; elle ne constitue pas un engagement de livraison.

1. Rendre reproductibles les mesures de mémoire et de démarrage, puis profiler de grands espaces de travail et les plateformes prises en charge.
2. Réduire progressivement le coût des chunks Monaco et mesurer l’usage mémoire avec un fichier et un serveur de langage actifs.
5. Compléter les workflows de compilation, d’exécution et de débogage C/C++/Rust et les documenter.
6. Évaluer une implémentation native en Rust uniquement pour un composant identifié comme coûteux par profilage. Un module Rust isolé ne réduit pas, à lui seul, la mémoire de base d’Electron et peut même l’augmenter s’il ajoute un processus.
7. Ajouter progressivement les fonctions attendues d’un IDE de production (extensions, Git avancé, accessibilité, distribution et mises à jour).

## Maintenir cette documentation

À chaque changement visible par l’utilisateur, mettre à jour dans ce README les fonctionnalités, les prérequis, les commandes, les configurations et les limites concernées. Distinguer les fonctions disponibles, celles qui dépendent d’outils externes et celles qui restent à faire. Mettre également à jour la date en tête du document.
