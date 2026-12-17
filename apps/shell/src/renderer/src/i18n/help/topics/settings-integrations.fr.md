# Paramètres, langue, thème et intégrations MCP

## Ouvrir les paramètres

Le bouton des paramètres en bas à gauche de l’accueil ouvre le panneau des paramètres. Il comporte trois sections : Général, Intégrations et À propos.

![Paramètres ▸ Général, où se trouvent la langue, le thème, l’enregistrement automatique et l’interrupteur des statistiques d’utilisation](img/settings-general.png)

## Langue

- Les paramètres proposent **23 langues d’interface** : anglais, chinois simplifié, japonais, coréen, français, allemand, espagnol, thaï, indonésien, russe, arabe, portugais, italien, polonais, tchèque, néerlandais, malais, hébreu, hindi, chinois traditionnel, vietnamien, turc, hongrois.
- Le changement s’applique immédiatement et est conservé ; la barre de menus native est reconstruite dans la langue choisie.

## Thème

Clair / Sombre / Suivre le système. Suivre le système suit l’apparence de l’OS, et les éditeurs changent de apparence en même temps sans clignotement.

## Général

- **Envoyer des statistiques d'utilisation anonymes** — activé par défaut. Utilise Google Analytics 4 et envoie votre adresse IP publique et les métadonnées de transport ; le contenu des documents et les noms de fichiers ne sont jamais collectés, et chaque événement ne porte qu'un type comme « ouverture d'un .docx ». Vous pouvez le désactiver ici à tout moment.
- **Enregistrer automatiquement tous les documents** active l'enregistrement automatique par défaut dans tous les éditeurs ; vous pouvez toujours le désactiver pour une fenêtre.
- **Dossiers exclus** — les fichiers de ces dossiers sont exclus des récents, de la recherche et de la restauration de session.
- **Emplacement d'enregistrement** avec un bouton **Modifier** et **Application par défaut pour les documents Office** pour attribuer .docx / .xlsx / .pptx à GenOffice.

## À propos

- **Version**, le lien GitHub du projet et un bouton **Mettre une étoile sur GitHub**.
- **Canal de mise à jour** : Stable ou Bêta. Une modification prend effet immédiatement et déclenche une recherche de mise à jour ; elle ne rétrograde pas une installation Bêta vers Stable.

## Associations d’applications par défaut

Les paramètres peuvent enregistrer GenOffice comme gestionnaire de .docx / .xlsx / .pptx / .pdf et formats similaires (enregistrement d’application par défaut au niveau de la plateforme ; confirmez lorsque l’on vous le demande).

## Mentions relatives aux logiciels tiers et mises à jour

- Aide ▸ Mentions relatives aux logiciels tiers : l’inventaire complet des licences open source livré avec l’application.
- Aide ▸ Vérifier les mises à jour : déclenche une vérification manuelle ; une version plus récente propose l’installation.

## Intégration MCP (pour les utilisateurs avancés / clients MCP)

**Intégrations** est le panneau qui relie GenOffice aux outils externes et aux agents de codage, et il a son propre article : Connecter un agent de codage. La version courte — utilisez la ligne de commande locale ou MCP, suivez la section correspondante, puis démarrez une session depuis votre client.

![Paramètres ▸ Intégrations : l’état du lanceur CLI et les options de configuration MCP](img/settings-integrations.png)

Sous **Serveur HTTP local**, l’application peut aussi lancer le serveur elle-même — un interrupteur d’activation et un port —, et **Avancé** ajoute l’URL du test de santé et le fichier journal, au lieu de le laisser à l’assistant. Elle n’écoute que sur localhost.

## Aide-mémoire de la ligne de commande

| Commande           | Ce qu’elle fait                 |
| ------------------ | ------------------------------- |
| `genoffice <file>` | ouvrir un fichier               |
| `genoffice mcp`    | démarrer le serveur MCP local   |
| `genoffice --help` | toutes les commandes et options |
