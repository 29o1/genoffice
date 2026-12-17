# Ligne de commande et agents

Chaque installation livre une commande `genoffice` qui pilote les mêmes moteurs que la fenêtre : les mêmes analyseurs, le même rédacteur, le même moteur de rendu. Un fichier enregistré par l’application et un fichier écrit par la commande sont le même fichier.

```sh
genoffice --help          # every command
genoffice guide slides    # the op reference, for writing your own
```

Voilà toute la surface sur un seul écran : chaque commande avec une ligne qui dit ce qu'elle fait, puis les options globales et les codes de sortie :

![La vraie sortie de genoffice --help : la bannière de version, chaque commande avec une description d'une ligne, ainsi que les options globales et les codes de sortie](img/cli.png)

## Obtenir la commande

macOS et Windows l'embarquent dans le bundle de l'app. Pour l'appeler par son nom, lancez une fois `genoffice install-cli` : il lie le binaire embarqué dans un répertoire de votre PATH — sur macOS `/usr/local/bin` quand ce n'est pas un préfixe Homebrew (les répertoires de Homebrew ne sont jamais touchés), sinon votre bin utilisateur — ou dans votre `PATH` utilisateur sous Windows.

## Les commandes à connaître

| Commande      | Ce qu’elle fait                                                                                                                                                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open`        | Ouvrir un document dans l’application ; démarre l’application si elle ne tourne pas.                                                                                                                                                                                                     |
| `selection`   | Ce que l’utilisateur a sélectionné dans ce fichier à l’instant, tant que l’application tourne — le pointeur vers « celui-ci » / « ici ». Renvoie une plage de blocs, une plage de la feuille, des éléments de diapositive ou une page, selon l’éditeur dans lequel se trouve le fichier. |
| `convert`     | Convertir entre formats avec les moteurs de l’application.                                                                                                                                                                                                                               |
| `create`      | Créer un document à partir de contenu structuré.                                                                                                                                                                                                                                         |
| `render`      | Un PNG par page, tel que le moteur de rendu le met en page.                                                                                                                                                                                                                              |
| `pdf`         | Lire la couche de texte d’un PDF page par page, sans lancer l’application.                                                                                                                                                                                                               |
| `info`        | Métadonnées et résumé de la structure d’un document.                                                                                                                                                                                                                                     |
| `merge`       | Remplir les espaces réservés `{{key}}` d’un modèle `.docx`, `.pptx` ou `.xlsx`.                                                                                                                                                                                                          |
| `guide`       | La référence des ops et les guides de conception, générés à partir des définitions mêmes contre lesquelles l’executor valide : ils ne peuvent donc pas diverger de ce que `apply` accepte. `--json` renvoie le tout avec le schéma de chaque op.                                         |
| `install-cli` | Placer `genoffice` sur le `PATH`.                                                                                                                                                                                                                                                        |
| `mcp`         | Exposer chaque commande comme un outil Model Context Protocol. Voir **Connecter un agent de codage**.                                                                                                                                                                                    |

## Édition : documents, tableurs, présentations

`genoffice docs`, `genoffice sheet` et `genoffice slides` lisent et modifient par le même chemin d’écriture que l’application, et partagent un même vocabulaire : un **op** est une seule modification, et une **spec** est une liste d’ops appliquées dans l’ordre.

```sh
genoffice sheet read report.xlsx
genoffice slides apply deck.pptx --ops ops.json --dry-run
genoffice docs apply brief.docx --ops ops.json
```

`--dry-run` rapporte ce qu’un lot ferait et n’écrit rien : c’est le moyen bon marché de vérifier une spec avant qu’elle ne s’applique. Toute modification acceptée par les moteurs de documents peut être scriptée et validée localement.

## Model Context Protocol

`genoffice mcp` expose chaque commande comme un outil MCP, et `genoffice mcp install <agent|all>` l’enregistre dans la configuration d’un agent de programmation. Pour ce côté-là, voir **Connecter un agent de codage**.

## Ce que la commande ne fait pas

Elle lit et écrit le fichier. Ce n’est pas l’application : il n’y a pas de fenêtre, et la boîte de dialogue de mise à jour de l’application ne s’applique pas. L’édition interactive se fait toujours dans la fenêtre ; `genoffice render` vous donne les pixels sans elle, et `genoffice slides` audite la mise en page d’un diaporama tout seul.
