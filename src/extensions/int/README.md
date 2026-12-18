# Cami Intelligence (int)

`int` est la couche d’assistance locale de Cami pour l’écriture et la correction du code.

## Fonctionnalités
- Complétion contextuelle et snippets pour JavaScript, TypeScript, Python et autres langages courants
- Complétion à partir des symboles déjà présents dans le fichier
- Analyse locale des constructions risquées: `var`, `debugger`, `console.log`, blocs d’erreur vides
- Indices au survol dans Monaco
- Action rapide pour envoyer une sélection a Cami Gole

## Activation
L’assistant est activé par défaut. Il peut etre desactive par le panneau Extensions lorsque son manifeste est installe.

## Fichiers
- `manifest.json` : manifeste compatible avec Cami
- `../../renderer/intelligence.ts` : fournisseurs Monaco et analyse en temps reel
