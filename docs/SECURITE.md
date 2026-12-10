# Sécurité — Doc2AI

Ce document décrit le modèle de sécurité de Doc2AI à partir de la version **0.2.0** :
contre quoi l'application se protège, comment, et **où le vérifier**. Chaque mesure
renvoie au fichier qui l'implémente et, quand elle se prête à un test automatisé, au
test qui la prouve.

Public visé : mainteneur, relecteur de code, évaluateur.

---

## 1. Modèle de menace

### Ce que l'application protège

| Actif | Pourquoi il est sensible |
|---|---|
| Le jeton d'actualisation Google (*refresh token*) | Il donne un accès durable, en lecture, à **tout** le Google Drive du propriétaire |
| La session de l'utilisateur | Elle permet de créer, modifier ou supprimer des sources, et donc de faire écrire des fichiers sur le disque |
| Les documents convertis | Ils reproduisent le contenu des documents du Drive |
| Le disque de l'hôte | Le backend écrit dans `EXPORT_PATH`, un dossier de l'hôte monté dans le conteneur |

### Contexte de déploiement

Doc2AI est un outil **auto-hébergé et mono-utilisateur** : un développeur l'installe sur
son propre poste, pour son propre usage. Un collègue qui veut convertir sa documentation
installe **sa propre instance**, avec son propre compte Google. Il n'existe pas de
serveur partagé.

### Attaquants considérés

| Attaquant | Exemple concret |
|---|---|
| Une machine du **même réseau local** | Un autre poste sur le Wi-Fi du bureau ou d'un espace de coworking |
| Un **site web** ouvert dans le navigateur de l'utilisateur | Une page piégée qui fait émettre des requêtes vers `http://localhost` (CSRF) |
| Une **autre application locale**, servie sur un autre port | Un serveur de développement sur `http://localhost:8080` : même *site* que Doc2AI au sens du navigateur |
| Un **script injecté** dans la page Doc2AI | Une faille XSS résiduelle |
| Une personne qui obtient **une copie de la base ou des journaux** | Une sauvegarde égarée, des logs collés dans un ticket |

**Hors périmètre** : un attaquant qui contrôle déjà la session du système d'exploitation de
l'utilisateur. Il peut lire le fichier `.env` et la clé de chiffrement ; aucune mesure
applicative ne peut l'en empêcher.

---

## 2. Modèle d'accès

### Un propriétaire par instance

Le compte Google autorisé est déclaré dans `.env` :

```env
OWNER_EMAIL="vous@gmail.com"
```

Seul ce compte peut ouvrir une session. Tout autre compte Google est refusé à la fin du
parcours OAuth, **avant** qu'une session ne soit créée et sans que son jeton ne soit
conservé. Sans `OWNER_EMAIL` valide, le backend refuse de démarrer.

### Authentification

1. Le navigateur demande l'URL de connexion (`GET /api/auth/google`). Le backend tire une
   valeur `state` aléatoire de 256 bits. Il la place dans l'URL envoyée à Google **et**
   dans un cookie `HttpOnly` de 10 minutes.
2. Google renvoie le navigateur sur `GET /api/auth/google/callback`. Le backend vérifie
   que le `state` reçu est identique à celui du cookie (comparaison à temps constant).
   Sinon, il s'arrête là : le code d'autorisation n'est même pas échangé.
3. Le backend échange le code contre les jetons Google, lit l'identité du compte et la
   compare à `OWNER_EMAIL`.
4. S'il s'agit du propriétaire : le jeton d'actualisation est **chiffré et stocké côté
   serveur**, puis une session est ouverte. Le navigateur ne reçoit qu'un cookie de
   session opaque. **Aucun jeton Google ne transite par le navigateur.**

### Session

| Propriété | Valeur | Raison |
|---|---|---|
| Jeton | 256 bits aléatoires (`crypto.randomBytes`) | Impossible à deviner |
| Stockage côté serveur | Empreinte **SHA-256** du jeton uniquement | Une copie de la base ne permet pas de rejouer une session |
| Cookie | `HttpOnly`, `SameSite=Strict`, `Path=/` | Illisible par un script ; jamais envoyé par un autre site |
| `Secure` | Activé automatiquement si `CORS_ORIGIN` est en `https://` | Sur `http://localhost`, un cookie `Secure` n'est pas renvoyé par tous les navigateurs |
| Durée | 24 h, absolue | Reconnexion Google quotidienne |
| Déconnexion | Suppression de la session **en base**, puis du cookie | Le jeton cesse de fonctionner immédiatement |

### Refus par défaut

Toutes les routes de l'API exigent une session valide, **sauf quatre** :

| Route publique | Pourquoi elle doit l'être | Ce qu'elle révèle |
|---|---|---|
| `GET /api/health` | Sonde de vivacité du `HEALTHCHECK` Docker | Que le processus répond |
| `GET /api/monitoring/health` | Interrogée par Uptime Kuma, qui n'a pas de session | Le verdict (`ok` / `degraded` / `down`) ; le détail des sondes est réservé au propriétaire connecté |
| `GET /api/auth/google` | Point de départ de la connexion | Une URL Google |
| `GET /api/auth/google/callback` | Retour de Google | Rien : redirection vers l'interface |

Dans [`backend/src/routes/index.ts`](../backend/src/routes/index.ts), ces routes sont
déclarées **avant** `router.use(requireAuth)`. Tout ce qui est déclaré après, y compris
une route ajoutée plus tard, est protégé sans action particulière. Un chemin inconnu
répond lui aussi `401` : sans session, l'API ne laisse rien énumérer.

Le test [`routes/access.test.ts`](../backend/src/routes/access.test.ts) **découvre les
routes depuis le routeur lui-même** et appelle chacune sans session. Une route accessible
sans session qui ne figure pas dans `PUBLIC_ROUTES` fait échouer la CI. Ajouter une route
publique est donc un acte délibéré et relu. Le test a été vérifié par mutation : en
retirant `requireAuth`, il signale 28 routes non protégées.

### Propriété des données

Chaque source appartient au compte qui l'a créée (colonne `sources.ownerId`). Tout ce
qui dépend d'une source est filtré par propriétaire : la source elle-même, ses tâches de
conversion, ses journaux, ses statistiques. Une source d'un autre compte répond `404`,
exactement comme une source inexistante, pour ne pas révéler son existence.

Dans un déploiement normal, un seul compte existe. Le filtre n'en est pas moins utile :
si `OWNER_EMAIL` change, les sources de l'ancien compte, qui lisent **son** Drive avec
**son** jeton, restent inaccessibles au nouveau.

---

## 3. Mesures, par risque de l'OWASP Top 10 (2025)

| Risque | Mesures | Où | Preuve |
|---|---|---|---|
| **A01 — Broken Access Control** | Refus par défaut sur toute l'API ; propriété des sources ; contrôle de l'en-tête `Origin` sur les requêtes qui modifient l'état (CSRF, y compris depuis un autre port de `localhost`) ; ports publiés sur `127.0.0.1` uniquement ; Redis non publié. SSRF : le backend n'appelle que des URL Google fixées dans le code, aucune URL fournie par l'utilisateur | `middleware/auth.ts`, `routes/index.ts`, `services/ownership.ts`, `docker-compose.yml` | `routes/access.test.ts`, `middleware/auth.test.ts` |
| **A02 — Security Misconfiguration** | Content-Security-Policy `'self'` sur l'API (Helmet) **et sur l'interface web** (nginx), qui n'en avait pas avant 0.2.1 ; autres en-têtes de sécurité dans chaque `location` nginx qui sert l'interface ; CORS limité à l'origine du frontend ; configuration validée au démarrage (`OWNER_EMAIL`, `ENCRYPTION_KEY`, identifiants Google), arrêt immédiat sinon ; suppression des endpoints inutilisés (`POST /api/conversions`, qui acceptait un chemin de fichier fourni par le client, et `POST /api/sources/test-credentials`) ; plateformes non opérationnelles refusées côté serveur | `app.ts`, `frontend/security-headers.conf`, `config/env.ts`, `services/sourceService.ts` | `routes/access.test.ts`, `services/sourceService.test.ts` |
| **A03 — Software Supply Chain Failures** | `bun audit` en CI : une vulnérabilité critique ou élevée dans les dépendances d'exécution fait échouer la PR, et la CI repasse chaque semaine sur `main` (Dependabot ne voit pas les dépendances transitives de `bun.lock`). Vulnérabilités modérées restantes justifiées et suivies (#70). Dependabot (mises à jour mineures groupées) ; version de Bun et images figées ; lockfile gelé ; image de production sans dépendances de développement ; dépendances inutilisées supprimées | `.github/workflows/ci.yml`, `.github/dependabot.yml`, `.bun-version`, `Dockerfile` | CI (`bun audit --production --audit-level=high`, `bun install --frozen-lockfile`) |
| **A04 — Cryptographic Failures** | Jeton Google chiffré en AES-256-GCM, **un seul exemplaire** par compte ; jeton de session stocké sous forme d'empreinte SHA-256 ; aucun secret dans le bundle JavaScript (le `client_secret` Google n'est plus injecté au build du frontend) ; identifiants jamais renvoyés par l'API, même chiffrés | `services/accountService.ts`, `services/sessionService.ts`, `frontend/Dockerfile` | `services/sessionService.test.ts`, `services/accountService.test.ts`, `routes/access.test.ts` |
| **A05 — Injection** | Requêtes paramétrées par l'ORM Drizzle ; échappement React ; dossier de destination validé **côté serveur** (`..`, chemin absolu et caractères interdits sont refusés) ; **nom des fichiers Drive réduit à son dernier segment** avant l'écriture sur le disque (un fichier nommé `../data/dev.db` reste dans le dossier de téléchargement) ; clés `__proto__`, `constructor` et `prototype` retirées des requêtes | `utils/configParser.ts`, `services/sourceService.ts`, `integrations/base/driveConnector.ts`, `middleware/validation.ts` | `services/sourceService.test.ts`, `utils/configParser.test.ts`, `googledriveConnector.test.ts`, `middleware/validation.test.ts` |
| **A06 — Insecure Design** | Modèle mono-propriétaire assumé et documenté ; les jetons ne quittent jamais le backend ; le navigateur n'envoie aucun identifiant, le serveur les prend dans le compte connecté ; accès Google en **lecture seule** (`drive.readonly`), car l'application ne fait que lire le Drive | `controllers/authController.ts`, `services/connectorConfig.ts` | `controllers/authController.test.ts` |
| **A07 — Authentication Failures** | Authentification déléguée à Google, aucun mot de passe stocké ; paramètre `state` lié au navigateur (CSRF de connexion) ; liste blanche `OWNER_EMAIL` ; pas de session sans identité Google vérifiée ; sessions limitées à 24 h et révocables | `controllers/authController.ts`, `services/sessionService.ts` | `controllers/authController.test.ts`, `services/sessionService.test.ts` |
| **A08 — Software or Data Integrity Failures** | Chiffrement authentifié GCM : toute altération du jeton en base est détectée au déchiffrement ; lockfile gelé ; fusion sur `main` conditionnée à la CI | `utils/encryption.ts` | `utils/encryption.test.ts` |
| **A09 — Security Logging & Alerting Failures** | Journalisation de chaque refus : `401` (méthode, chemin, IP), origine étrangère (`403`), connexion d'un compte non autorisé (adresse refusée), `state` invalide. **Aucun secret dans les journaux** : cookie de session, jetons OAuth et corps des requêtes envoyées à Google sont masqués. Supervision par Uptime Kuma | `middleware/auth.ts`, `config/logger.ts`, `docs/SUPERVISION.md` | `config/logger.test.ts` |
| **A10 — Mishandling of Exceptional Conditions** | Échec sécurisé : une erreur pendant la vérification de session aboutit à un refus (`401`), jamais à un accès ; une identité Google illisible n'ouvre pas de session ; gestionnaire d'erreurs centralisé ; arrêt propre sur `SIGTERM`/`SIGINT` | `middleware/auth.ts`, `middleware/errorHandler.ts`, `app.ts` | `middleware/auth.test.ts`, `middleware/errorHandler.test.ts` |

---

## 4. Vérifier soi-même

Sur une instance démarrée avec les ports par défaut :

```bash
# 1. Sans session, l'API refuse tout (attendu : 401)
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/sources
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/api/sources   # via nginx

# 2. Depuis une autre machine du réseau, les ports sont fermés
#    (remplacer 192.168.1.10 par l'adresse IP du poste qui héberge Doc2AI)
nc -z -w 2 192.168.1.10 3000 || echo "fermé"
nc -z -w 2 192.168.1.10 6379 || echo "fermé"

# 3. Une requête qui modifie l'état depuis une origine étrangère est refusée (attendu : 403)
curl -s -o /dev/null -w "%{http_code}\n" -X DELETE \
  -H 'Origin: http://localhost:8080' http://localhost:5173/api/sources/x

# 4. Un retour OAuth sans state valide n'ouvre pas de session
curl -s -o /dev/null -w "%{redirect_url}\n" \
  "http://localhost:3000/api/auth/google/callback?code=abc&state=forge"
#    → http://localhost:5173/?auth_error=invalid_state

# 5. La sonde publique ne donne que le verdict
curl -s http://localhost:3000/api/monitoring/health
```

Dans le navigateur, après connexion : les outils de développement (onglet *Application*)
montrent le cookie `doc2ai_session` marqué `HttpOnly` et `SameSite=Strict`, et le
`localStorage` ne contient aucun jeton.

Les mêmes contrôles sont automatisés dans la suite de tests du backend (`bun run test`),
exécutée par la CI sur chaque pull request.

---

## 5. Limites connues

- **HTTP en clair sur `localhost`.** Le trafic ne quitte pas la machine (interface de
  boucle locale). Exposer Doc2AI au-delà, derrière un proxy inverse, impose HTTPS ; le
  cookie de session passe alors automatiquement en `Secure` dès que `CORS_ORIGIN` est
  en `https://`.
- **Accès distant.** Il n'est pas prévu. Pour consulter l'interface depuis une autre
  machine, passer par un tunnel SSH (`ssh -L 5173:localhost:5173 poste`) plutôt que de
  publier les ports sur le réseau.
- **Flux d'événements (SSE).** Les notifications temps réel (identifiant de source,
  nombre de fichiers) sont diffusées à toute session ouverte. Avec un seul compte par
  instance, cela n'expose rien à un tiers.
- **État du moteur de surveillance.** Démarrer ou arrêter la surveillance agit sur toute
  l'instance, par construction.
- **Limitation de débit.** Elle est globale : 1 000 requêtes par fenêtre de 15 minutes
  sur `/api`.
