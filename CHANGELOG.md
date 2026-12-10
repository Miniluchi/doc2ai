# Changelog

Toutes les modifications notables de Doc2AI sont consignées dans ce fichier.

Le format s'appuie sur [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/),
et le projet suit le [versionnage sémantique](https://semver.org/lang/fr/).

## [0.2.1] — 2026-12-10

Version corrective de sécurité, sans changement de configuration : une mise à jour
classique suffit (manuel de mise à jour, partie A). Au premier démarrage, une migration
répare les filtres des sources existantes.

### Sécurité

- **Dépendances vulnérables.** `bun audit` relevait 57 vulnérabilités connues dans le
  backend (2 critiques, 34 élevées) et 74 dans le frontend (1 critique, 34 élevées),
  dont plusieurs dans du code exécuté : `axios`, `@xmldom/xmldom` (utilisé par mammoth
  pour lire les `.docx`), `body-parser`, `proxy-addr` (critique : usurpation d'adresse
  IP). Dependabot n'en signalait aucune, et ses mises à jour étaient bloquées depuis
  août par sa limite de 5 PR ouvertes. Il ne reste aucune vulnérabilité critique ni
  élevée dans les dépendances d'exécution ; les 5 modérées restantes (`qs`, `uuid`) ne
  sont pas atteignables et sont suivies dans #70. (#71)
- **Audit des dépendances en CI** : `bun audit --production --audit-level=high` dans les
  deux jobs, et exécution hebdomadaire de la CI sur `main`, car de nouvelles
  vulnérabilités sont publiées sans que le code change. (#71)
- **Traversée de chemin par le nom d'un fichier Drive.** Un fichier nommé
  `../data/dev.db` dans un dossier surveillé était téléchargé hors du dossier
  temporaire. Seul le dernier segment du nom est conservé, et le chemin final est
  vérifié. (#72)
- **Content-Security-Policy sur l'interface web.** Seule l'API envoyait une CSP ;
  l'interface servie par nginx n'en avait pas, et les fichiers JavaScript perdaient
  `X-Content-Type-Options`. (#90)
- `sanitizeInput` retire les clés `__proto__`, `constructor` et `prototype` des
  requêtes. (#83)

### Corrigé

- `sanitizeInput` transformait les tableaux en objets : les filtres d'extensions
  étaient enregistrés sous la forme `{"0": ".docx"}`. Les tableaux restent des
  tableaux, et la migration `0002_normalize_source_filters` répare les sources
  existantes. (#83)
- Le format `.doc` était annoncé mais confié à mammoth, qui ne lit que le `.docx` :
  chaque fichier `.doc` échouait. Il n'est plus annoncé ni mis en file d'attente, et
  `.txt` disparaît du filtre par défaut. (#92)
- Accessibilité : le bouton de menu de chaque source, réduit à une icône, n'avait pas
  de nom accessible (WCAG 4.1.2) (#91). Ce menu masquait aussi le reste de la page aux
  technologies d'assistance tant qu'il était ouvert (`aria-hidden-focus`), un défaut
  que seul un audit dans un vrai navigateur fait apparaître ; il n'est plus modal.
  (#93)
- Accessibilité : trois des numéros d'étape de la fenêtre d'ajout de source n'avaient
  pas un contraste suffisant (2,9:1 à 4,3:1, pour un minimum de 4,5:1, WCAG 1.4.3). (#97)

### Ajouté

- Test d'accessibilité automatique (axe-core, WCAG 2.1 niveaux A et AA) sur l'écran de
  connexion, le tableau de bord, le menu d'une source et la fenêtre d'ajout de source.
  (#91, #93)

### Modifié

- Version de Bun figée (1.4.5, fichier `.bun-version`) dans la CI et dans les images
  Docker ; image nginx sur la branche stable 1.28. (#69)
- Mises à jour : helmet 8, node-cron 4, express-rate-limit 8, `@paralleldrive/cuid2` 3,
  vitest 4.1.12, jsdom 31 et les mises à jour mineures en attente. Dependabot regroupe
  désormais les mises à jour mineures et les correctifs dans une seule PR. (#71, #80,
  #81, #82, #84, #86, #88, #96)
- Dépendance `mime-types` supprimée : elle n'était importée nulle part. (#94)
- Mises à jour majeures de l'outillage de développement (TypeScript 7, ESLint 10,
  `eslint-plugin-react-hooks` 7, Vitest 5) reportées : chacune casse le lint ou les
  tests, aucune ne corrige de faille. Elles sont suivies dans #95, la migration vers
  Express 5 dans #70 ; Dependabot ne propose plus ces versions majeures.

## [0.2.0] — 2026-12-10

Version de sécurité : l'API devient inaccessible sans authentification. **Changement
non rétrocompatible** pour la configuration : voir la section « Passer de 0.1.x à
0.2.0 » du [manuel de mise à jour](docs/MANUEL_MISE_A_JOUR.md). Modèle de sécurité
complet : [docs/SECURITE.md](docs/SECURITE.md). Correctifs livrés par #65 et #66.

### Sécurité

- **L'API n'exigeait aucune authentification.** Le middleware `extractUserInfo` décodait
  un jeton JWT s'il y en avait un, mais laissait passer toutes les requêtes, et aucun
  jeton n'était jamais émis. Toutes les routes, y compris la création et la suppression
  de sources, étaient accessibles à quiconque joignait le port de l'API. Remplacé par
  une **session côté serveur** (cookie `HttpOnly`, `SameSite=Strict`, jeton de 256 bits
  dont seule l'empreinte SHA-256 est stockée) et un **refus par défaut** : toute route
  exige une session, sauf quatre routes publiques explicitement listées. Un test
  parcourt toutes les routes du routeur et échoue si l'une d'elles répond sans session.
- **Un seul compte autorisé par instance** (`OWNER_EMAIL`). Tout autre compte Google est
  refusé à la connexion, sans qu'une session ne soit créée.
- **Propriété des données** : chaque source est rattachée au compte qui l'a créée ; les
  sources, tâches de conversion et journaux d'un autre compte répondent `404`.
- **Les ports n'étaient pas limités à la machine hôte.** Le backend (3000), le frontend
  (5173) et Redis (6379, sans mot de passe) étaient publiés sur toutes les interfaces,
  donc joignables depuis le réseau local. Backend et frontend sont désormais publiés
  sur `127.0.0.1`, Redis n'est plus publié.
- **Le `client_secret` Google était inclus dans le JavaScript servi au navigateur**
  (variables `VITE_DEFAULT_*` injectées au build). Supprimé : le frontend ne reçoit plus
  aucun secret.
- **Le jeton d'actualisation Google transitait par le navigateur** : dans l'URL de
  retour (`/auth/callback?data=…`, conservée dans l'historique et les journaux nginx),
  puis dans le `localStorage`. Il reste désormais côté serveur, chiffré, en un seul
  exemplaire par compte ; les copies laissées dans le navigateur par les versions
  précédentes sont effacées.
- **Le flux OAuth n'avait pas de paramètre `state`** (CSRF de connexion). Le `state` est
  maintenant lié au navigateur par un cookie et vérifié au retour.
- **Protection CSRF** des requêtes qui modifient l'état : une origine autre que celle du
  frontend est refusée (`403`), y compris un autre port de `localhost`.
- **Des secrets apparaissaient dans les journaux** : le cookie de session de chaque
  requête, et, à chaque échec d'appel à Google, le corps de la requête avec le
  `client_secret` et le jeton d'actualisation. Ils sont désormais masqués.
- **Accès Google réduit à la lecture seule** (`drive.readonly`) : Doc2AI ne fait que lire
  le Drive.
- **Validation côté serveur du dossier de destination** (`..`, chemin absolu), qui
  n'était contrôlé que dans le formulaire.
- **Dépendance `drizzle-orm` vulnérable** (CVE-2026-39356, gravité élevée : échappement
  incorrect des identifiants SQL), signalée par Dependabot. Mise à jour en 0.45.4. (#66)

### Ajouté

- Annexe « Stack technique et choix des technologies » dans le manuel de déploiement :
  rôle de chaque technologie et raison de son choix.

### Supprimé

- `POST /api/conversions`, qui convertissait un fichier désigné par un chemin fourni par
  le client, et `POST /api/sources/test-credentials`, qui acceptait des identifiants
  arbitraires. Aucun des deux n'était utilisé par l'interface.
- Dépendance `jsonwebtoken` et variable `JWT_SECRET`, sans objet avec les sessions.
- Variable `REDIS_PORT`, Redis n'étant plus publié.

### Modifié

- Écran de connexion au lancement ; bouton de déconnexion dans l'en-tête.
- `/api/monitoring/health` reste public pour Uptime Kuma, mais ne donne que le verdict
  sans session ; le détail des sondes est réservé au propriétaire connecté.
- La documentation indiquait `openssl rand -base64 32` pour `ENCRYPTION_KEY`, qui produit
  44 caractères alors que le backend en exige exactement 32. Remplacé par
  `openssl rand -hex 16`.
- Manuel de déploiement : numérotation des sections corrigée (il manquait la section 6).

## [0.1.2] — 2026-08-05

Version de maintenance : correction d'un bug d'export silencieux, mise en place de la
supervision, nettoyage d'une dépendance inutilisée. Aucune nouvelle fonctionnalité.

### Corrigé

- **Un export en échec ne passe plus pour un succès.** Lorsque le dossier de
  destination n'était pas accessible en écriture, l'erreur était journalisée en
  simple avertissement puis ignorée : la tâche était marquée comme terminée, le
  fichier enregistré comme converti et la synchronisation comptée comme réussie,
  alors qu'aucun fichier n'atteignait le disque de l'utilisateur. Un export en échec
  fait désormais échouer la tâche, avec le chemin concerné dans le message d'erreur.
  (#52, #53)

### Ajouté

- **Système de supervision et d'alerte** (#51, #53) :
  - `healthcheck` Docker sur les trois conteneurs, et démarrage ordonné : le backend
    attend que Redis accepte réellement des connexions.
  - Trois sondes applicatives sur `/api/monitoring/health` — accessibilité en écriture
    des dossiers d'export, fraîcheur de la synchronisation, état de la boucle de
    surveillance — chacune rapportant la valeur observée et le seuil appliqué.
  - Séparation entre sonde de vivacité (`/api/health`, sans accès disque) et sonde
    approfondie (`/api/monitoring/health`).
  - Documentation du dispositif : `docs/SUPERVISION.md`.

### Modifié

- La vérification des dossiers d'export **écrit réellement un fichier témoin** au lieu
  de se fier aux droits déclarés. Sur un montage lié, les permissions peuvent indiquer
  « inscriptible » alors que le système de fichiers de l'hôte refuse l'écriture — cas
  dans lequel la sonde concluait à tort que tout allait bien. (#53)
- La vérification porte désormais sur la racine d'export **et sur le dossier de
  destination de chaque source active**, et non plus sur la seule racine. (#53)

### Supprimé

- Dépendance `bcryptjs` et ses types, déclarés mais jamais importés : le projet ne
  stocke aucun mot de passe, les identifiants OAuth étant chiffrés via `node:crypto`.
  (#49, #50)

## [0.1.1] — 2026-08-04

Version de maintenance : aucune nouvelle fonctionnalité, uniquement des correctifs
de sécurité, du nettoyage d'interface et de la documentation utilisateur.

### Sécurité

- Suppression de la dépendance `multer`, qui portait **8 vulnérabilités de niveau
  élevé** (CVE-2025-47935, CVE-2025-47944, CVE-2025-48997, CVE-2025-7338,
  CVE-2026-2359, CVE-2026-3304, CVE-2026-3520, CVE-2026-5079), toutes des vecteurs
  de déni de service. L'analyse a montré que la bibliothèque n'était **jamais
  importée** par l'application : elle a donc été retirée plutôt que mise à jour,
  ce qui élimine les 8 alertes sans risque de régression. (#46, #47)

### Ajouté

- Manuel de déploiement destiné à un utilisateur technique dont le seul prérequis
  est Docker (`docs/MANUEL_DEPLOIEMENT.md`).
- Manuel d'utilisation de l'application (`docs/MANUEL_UTILISATION.md`).
- Manuel de mise à jour, couvrant à la fois la mise à jour d'une installation
  existante et la publication d'une nouvelle version (`docs/MANUEL_MISE_A_JOUR.md`).

### Modifié

- Les options **SharePoint** et **OneDrive** du formulaire d'ajout de source sont
  désormais explicitement désactivées et signalées « (coming soon) », au lieu
  d'être proposées alors qu'elles ne fonctionnent pas. (#28)
- Mise à jour des dépendances applicatives : `axios` 1.6.2 → 1.19.0 (backend),
  `tailwindcss` 4.1.13 → 4.3.3, `@radix-ui/react-checkbox` et
  `@radix-ui/react-label` (frontend).

### Supprimé

- Bouton « Settings » et entrée de menu « Configure » de l'interface : ces
  contrôles n'étaient reliés à aucune fonctionnalité. (#28)
- Composants d'interface inutilisés (`sidebar`, hook `use-mobile`). (#28)

### Interne

Ces changements n'affectent pas l'application déployée, mais soutiennent sa
maintenance :

- Correction de la configuration Dependabot, qui ne générait aucune mise à jour de
  version : elle couvre désormais les dépendances backend et frontend (bun), les
  images Docker et les actions GitHub, avec une fréquence hebdomadaire. (#32)
- Ajout de formulaires d'issue structurés pour la consignation des anomalies et
  les propositions d'amélioration. (#45)
- Mise à jour des actions de CI (`actions/checkout`, `sonarqube-scan-action`) et
  des outils de développement (`prettier`, `eslint-plugin-react-refresh`,
  `@types/node`, `bcryptjs`).

## [0.1.0] — 2026-05-15

Première version publiée.

### Ajouté

- Conversion automatique de documents (DOCX/DOC, PDF, Google Docs) en Markdown.
- Connexion à Google Drive via OAuth et surveillance continue des dossiers choisis,
  avec conversion automatique des documents nouveaux ou modifiés.
- Mises à jour en temps réel de l'interface via Server-Sent Events. (#22)
- Déploiement conteneurisé complet (backend, frontend, Redis) via Docker Compose.
- Infrastructure de tests unitaires backend et frontend, intégrée à la CI. (#25, #26)
- Chaîne d'intégration continue : vérification du formatage, lint, tests et build
  sur chaque pull request. (#16, #26)

### Connu / limitations

- Seul **Google Drive** est opérationnel. Le support SharePoint / OneDrive est
  présent dans la configuration mais non fonctionnel.

[0.2.1]: https://github.com/Miniluchi/doc2ai/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Miniluchi/doc2ai/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/Miniluchi/doc2ai/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/Miniluchi/doc2ai/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/Miniluchi/doc2ai/releases/tag/v0.1.0
