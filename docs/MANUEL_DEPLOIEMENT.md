# Manuel de déploiement — Doc2AI v0.2.0

Ce manuel décrit l'installation et le déploiement de **Doc2AI**, il s'adresse à un utilisateur technique dont le **seul prérequis est Docker**. Aucune
connaissance de la stack n'est nécessaire.

> **Périmètre** — Seul **Google Drive** est opérationnel. Le support SharePoint /
> OneDrive (Microsoft) est présent dans la configuration mais **désactivé et non
> fonctionnel**. Ce manuel ne documente donc que Google Drive.

> **Une instance, un utilisateur** — Doc2AI s'installe sur le poste du développeur qui
> l'utilise, et seul son compte Google peut s'y connecter (`OWNER_EMAIL`). Un collègue
> qui veut convertir sa documentation installe sa propre instance. Le modèle de sécurité
> est détaillé dans [SECURITE.md](SECURITE.md).

---

## 1. Prérequis

### Logiciels

- **Docker** et **Docker compose** sont installés
- **Git** (uniquement si vous récupérez le code par clone plutôt que par archive).
- **OpenSSL** pour générer les secrets.
- Un **compte Google** avec accès à la [Google Cloud Console](https://console.cloud.google.com/)
  afin de créer les identifiants OAuth.

### Ports réseau

Les ports suivants doivent être **libres** sur la machine hôte (ils sont configurables) :

| Port | Service |
|---|---|
| `5173` | Frontend (interface web) |
| `3000` | Backend (API), utilisé par Google pour le retour de connexion |

Les deux ports sont publiés **sur `127.0.0.1` uniquement** : Doc2AI répond sur la machine
qui l'héberge, et pas aux autres postes du réseau local. Redis n'est pas publié du tout ;
seul le backend lui parle, sur le réseau interne de Docker.

---

## 2. Configurer le fichier `.env`

Copiez le modèle et renseignez les valeurs :

```bash
cp .env.example .env
```

| Variable | Rôle | À renseigner |
|---|---|---|
| `BACKEND_PORT` | Port hôte de l'API (toujours 3000 en interne) | Défaut `3000`, à changer si occupé |
| `FRONTEND_PORT` | Port hôte de l'interface web | Défaut `5173` |
| `DATABASE_URL` | Base SQLite | Laisser par défaut |
| `OWNER_EMAIL` | Adresse du compte Google **seul autorisé** à se connecter | **Obligatoire** : votre adresse Gmail |
| `ENCRYPTION_KEY` | Clé de chiffrement des jetons Google en base (32 caractères) | **Générer** (voir ci-dessous) |
| `NODE_ENV` | Mode d'exécution (Docker force `production`) | Laisser par défaut |
| `LOG_LEVEL` | Verbosité des journaux (`info`/`debug`/`warn`/`error`) | Défaut `info` |
| `SYNC_INTERVAL_MINUTES` | Intervalle de vérification des sources, en minutes | Défaut `15` |
| `MICROSOFT_CLIENT_ID` | SharePoint/OneDrive — **non opérationnel en v0.1.0** | Laisser tel quel |
| `MICROSOFT_CLIENT_SECRET` | idem | Laisser tel quel |
| `MICROSOFT_TENANT_ID` | idem | Laisser tel quel |
| `GOOGLE_CLIENT_ID` | Identifiant OAuth Google | **Obligatoire** (voir ci-dessous) |
| `GOOGLE_CLIENT_SECRET` | Secret OAuth Google | **Obligatoire** (voir ci-dessous) |
| `GOOGLE_REDIRECT_URI` | URL de retour OAuth, doit correspondre à la Google Cloud Console | Défaut OK si `BACKEND_PORT=3000` |
| `REDIS_URL` | Connexion Redis (`redis` = nom du service Docker) | Laisser par défaut |
| `EXPORT_PATH` | Dossier racine hôte où écrire les Markdown (monté en volume) | Voir ci-dessous |

### Générer la clé de chiffrement

`ENCRYPTION_KEY` doit faire **exactement 32 caractères**. La commande suivante en produit
une, aléatoire ; collez le résultat entre guillemets :

```bash
openssl rand -hex 16
```

> Conservez cette clé avec votre `.env` : sans elle, les jetons Google stockés en base
> ne peuvent plus être déchiffrés, et il faut se reconnecter.

### Obtenir les identifiants OAuth Google

1. Dans la [Google Cloud Console](https://console.cloud.google.com/), créez ou sélectionnez un projet.
2. **API et services → Bibliothèque** : activez **Google Drive API**.
3. **API et services → Écran de consentement OAuth** : configurez l'écran (type « Externe »).
4. Toujours dans **Écran de consentement OAuth**, section **Utilisateurs de test** :
   ajoutez le compte Google que vous utiliserez dans Doc2AI (le même que `OWNER_EMAIL`). **Cette étape est
   indispensable** : l'application OAuth créée reste en mode « Test », et Google refuse
   la connexion (« Accès bloqué », erreur `access_denied`) à tout compte non déclaré ici.
5. **API et services → Identifiants → Créer des identifiants → ID client OAuth**, type
   **Application Web**.
6. Dans **URI de redirection autorisés**, ajoutez exactement la valeur de `GOOGLE_REDIRECT_URI` :
   ```
   http://localhost:3000/api/auth/google/callback
   ```
7. Copiez le **Client ID** et le **Client secret** affichés dans `GOOGLE_CLIENT_ID` et
   `GOOGLE_CLIENT_SECRET`.

### `EXPORT_PATH`

Dossier racine de l'hôte autorisé en écriture ; vous en choisirez un **sous-dossier** comme
destination dans l'interface. Ex. avec `EXPORT_PATH=/Users/username/Documents` et le
sous-dossier `mes-projets/doc2ai`, les fichiers sont écrits dans
`/Users/username/Documents/mes-projets/doc2ai`. Valeur par défaut : `./exports`.

---

## 3. Lancer l'application

Depuis la racine du projet (là où se trouvent `docker-compose.yml` et votre `.env`) :

```bash
docker compose up -d
```

Elle construit les images si nécessaire, puis démarre les trois services en arrière-plan
(`-d`). **La première exécution prend environ 30 secondes** (compilation du frontend et du
backend, téléchargement de Redis) ; les démarrages suivants sont quasi instantanés.

Suivre les journaux en direct (`Ctrl+C` quitte le suivi sans arrêter les conteneurs) :

```bash
docker compose logs -f
```

---

## 4. Vérifier le bon fonctionnement

### a) État des conteneurs

```bash
docker compose ps
```

Les trois services (`backend`, `frontend`, `redis`) doivent être à l'état `running` / `Up`.

### b) Santé de l'API backend

```bash
curl http://localhost:3000/api/health
```

Toute autre route de l'API répond `401` tant que vous n'êtes pas connecté : c'est le
comportement attendu.

### c) Interface web

Ouvrez **<http://localhost:5173>** dans un navigateur. L'écran de connexion de Doc2AI
doit s'afficher. Vous pouvez alors :

1. Vous connecter avec le compte Google déclaré dans `OWNER_EMAIL`.
2. Choisir les dossiers à surveiller et la destination d'export des fichiers Markdown.
3. Laisser le service de monitoring détecter les changements et convertir automatiquement
   les nouveaux documents (selon `SYNC_INTERVAL_MINUTES`).

Formats pris en charge : **DOCX**, **PDF** et **Google Docs** (exportés puis convertis
en Markdown). Les anciens fichiers Word (`.doc`) ne sont pas pris en charge : ouvrez-les
dans Word ou Google Docs et enregistrez-les en `.docx`.

---

## 5. Problèmes courants et solutions

**« port is already allocated » / « address already in use » au démarrage**
Un des ports (5173 ou 3000) est déjà utilisé. Modifiez `FRONTEND_PORT` ou `BACKEND_PORT`
dans `.env`, puis relancez `docker compose up -d`. Si vous changez le port backend, mettez
aussi à jour `GOOGLE_REDIRECT_URI` (et l'URI déclarée côté Google). Si vous changez le
port frontend, mettez à jour `CORS_ORIGIN` (`http://localhost:<port>`).

**La connexion Google échoue avec « redirect_uri_mismatch »**
L'URI de redirection déclarée dans la Google Cloud Console ne correspond pas exactement à
`GOOGLE_REDIRECT_URI`. Vérifiez qu'elles sont identiques au caractère près (protocole, port,
chemin `/api/auth/google/callback`), puis relancez `docker compose up -d`.

**La connexion Google échoue avec « Accès bloqué » (erreur 403 : access_denied)**
Votre application OAuth est en mode « Test », le statut par défaut dans la Google Cloud
Console : seuls les comptes déclarés comme utilisateurs de test peuvent se connecter (voir
l'étape 4 de la section 2). Ajoutez votre compte dans **API et services → Écran de
consentement OAuth → Utilisateurs de test**, puis relancez la connexion depuis l'interface.
Aucune reconstruction des conteneurs n'est nécessaire : cette configuration est entièrement
côté Google.

**« This Google account is not the owner of this Doc2AI instance »**
Le compte choisi chez Google n'est pas celui de `OWNER_EMAIL`. Reconnectez-vous avec le
bon compte, ou corrigez `OWNER_EMAIL` dans `.env` puis relancez `docker compose up -d`.
C'est le comportement attendu pour tout autre compte : une instance n'a qu'un propriétaire.

**Je veux ouvrir l'interface depuis une autre machine**
Ce n'est pas prévu : les ports ne répondent que sur la machine hôte. Passez par un tunnel
SSH depuis l'autre machine (`ssh -L 5173:localhost:5173 -L 3000:localhost:3000 utilisateur@poste`),
puis ouvrez `http://localhost:5173`. Ne publiez pas les ports sur le réseau.

**La page <http://localhost:5173> ne répond pas**
Attendez ~30 s après le premier `up`. Sinon, consultez les journaux :
```bash
docker compose logs -f frontend
docker compose logs -f backend
```

**Le backend redémarre en boucle**
Le backend refuse de démarrer si sa configuration est incomplète. Vérifiez dans `.env` :
`OWNER_EMAIL` (une adresse e-mail), `ENCRYPTION_KEY` (exactement 32 caractères),
`GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`. `docker compose logs backend` affiche la
variable en cause.

**Les fichiers convertis n'apparaissent pas sur l'hôte**
Vérifiez que `EXPORT_PATH` pointe vers un dossier existant et accessible en écriture, et que
Docker Desktop est autorisé à partager ce dossier (Docker Desktop → Settings → Resources →
File sharing sur macOS/Windows). Le sous-dossier choisi dans l'UI est créé sous `EXPORT_PATH`.

**J'ai modifié le `.env` mais rien ne change**
Recréez les conteneurs pour qu'ils relisent le fichier :
```bash
docker compose up -d --force-recreate
```
Seule exception, `EXPORT_PATH` : le chemin affiché dans l'interface est fixé à la
construction du frontend. Après l'avoir modifié, reconstruisez : `docker compose up -d --build`.

**Repartir de zéro (⚠️ efface les données)**
Voir la section 6.

---

## 6. Arrêt et désinstallation

### Arrêter (en conservant les données)

```bash
docker compose down
```

Arrête et supprime les conteneurs et le réseau. Les **volumes de données sont conservés** :
un `docker compose up -d` ultérieur retrouve votre base et vos fichiers.

### Redémarrer

```bash
docker compose up -d
```

### Désinstallation complète (⚠️ suppression des données)

Pour supprimer aussi les volumes (base de données SQLite, cache Redis, stockage temporaire) :

```bash
docker compose down -v
```

Les fichiers Markdown déjà exportés sur l'hôte dans `EXPORT_PATH` **ne sont pas** supprimés
par cette commande ; retirez-les manuellement si besoin.

Pour aussi libérer l'espace disque des images construites :

```bash
docker compose down -v --rmi local
```

Enfin, supprimez le dossier du projet cloné/extrait si vous n'en avez plus besoin.

---

## Annexe — Stack technique et choix des technologies

Doc2AI est un outil mono-utilisateur installé sur le poste d'un développeur. Ce contexte
guide la plupart des choix ci-dessous : un seul prérequis pour l'installation (Docker),
aucun serveur à administrer, et le moins de pièces mobiles possible.

### Langage

| Technologie | Rôle | Pourquoi ce choix |
|---|---|---|
| **TypeScript** | Backend et frontend | Un seul langage des deux côtés. Le typage statique signale à la compilation les incohérences entre l'API et l'interface (formes des réponses, champs manquants), que JavaScript seul ne détecte qu'à l'exécution. |

### Backend

| Technologie | Rôle | Pourquoi ce choix |
|---|---|---|
| **Bun 1.x** | Environnement d'exécution, gestionnaire de paquets, exécuteur de tests | Exécute TypeScript sans étape de transpilation séparée et remplace à lui seul Node.js, npm et Jest. Le backend est passé de Node.js à Bun en #21. Image Docker officielle légère (`oven/bun:1-alpine`). |
| **Express 4** | Serveur HTTP, API REST `/api` | Écosystème de middlewares éprouvés dont dépend la sécurité de l'API : `helmet`, `cors`, `express-rate-limit`, `pino-http`. |
| **SQLite** (`bun:sqlite`) | Base de données | Un seul utilisateur par instance : aucune concurrence d'écriture à gérer. La base est un fichier, sans serveur à installer ; la sauvegarder revient à copier ce fichier. PostgreSQL aurait ajouté un service à administrer sans besoin correspondant. |
| **Drizzle ORM** | Accès aux données, migrations | Requêtes typées et paramétrées (pas de SQL construit par concaténation), migrations SQL versionnées et lisibles dans `backend/drizzle/`. A remplacé Prisma en #21 : plus léger, sans moteur binaire, et compatible avec `bun:sqlite`. |
| **Redis + Bull** | File des conversions | Les conversions s'exécutent en arrière-plan, avec réessais, sans bloquer l'API. Redis n'est joignable que depuis le réseau Docker interne. |
| **mammoth**, **pdf-parse** | Conversion DOCX et PDF vers Markdown | Bibliothèques spécialisées et maintenues. Les Google Docs sont exportés au format DOCX par l'API Google, puis suivent le même chemin que les fichiers Word. |
| **API Google Drive v3** (via `axios`) | Lecture des dossiers et des fichiers | Appels REST directs avec OAuth 2.0, en lecture seule (`drive.readonly`), plutôt que le SDK `googleapis` complet, beaucoup plus volumineux pour les quelques appels utilisés. |
| **pino** | Journalisation | JSON structuré, exploitable par un outil d'analyse ; masquage natif des champs sensibles (cookie de session, jetons OAuth). |

### Frontend

| Technologie | Rôle | Pourquoi ce choix |
|---|---|---|
| **React 19** | Interface | Composants fonctionnels et hooks ; la logique d'accès aux données est isolée dans des hooks (`useSources`, `useAuth`…), ce qui la rend testable séparément. |
| **Vite 7** | Serveur de développement et build | Rechargement à chaud en développement, build statique optimisé pour la production. |
| **Tailwind CSS 4 + shadcn/ui (Radix UI)** | Composants et styles | Les composants Radix gèrent la navigation au clavier, le focus dans les fenêtres modales et les attributs ARIA : l'accessibilité repose sur une bibliothèque largement auditée plutôt que sur une réimplémentation maison. |
| **react-hook-form + Zod** | Formulaires | Chaque formulaire décrit ses règles dans un schéma ; les erreurs sont rattachées aux champs concernés. Le serveur revalide ce qui touche à la sécurité, comme le dossier de destination. |
| **nginx** | Service des fichiers du frontend | Sert l'application compilée et relaie `/api` vers le backend : le navigateur ne s'adresse qu'à une seule origine. |

### Exploitation et qualité

| Technologie | Rôle | Pourquoi ce choix |
|---|---|---|
| **Docker Compose** | Déploiement | Seul prérequis pour l'utilisateur. Les ports sont publiés sur `127.0.0.1` uniquement, avec un contrôle de santé par conteneur. |
| **Uptime Kuma** (profil `monitoring`, optionnel) | Supervision | Interroge `/api/monitoring/health` et alerte en cas de panne ou d'état dégradé (voir [SUPERVISION.md](SUPERVISION.md)). |
| **GitHub Actions** | Intégration continue | Formatage, lint, tests et build du frontend et du backend sur chaque pull request. |
| **Dependabot** | Mises à jour des dépendances | Surveille chaque semaine les paquets Bun, les images Docker et les actions GitHub, et signale les vulnérabilités connues. |
| **ESLint, Prettier, `bun test`, Vitest** | Qualité du code | Mêmes commandes en local et en CI. |

---

## Annexe — Commandes utiles

| Commande | Description |
|---|---|
| `docker compose up -d` | Démarrer tous les services (build si nécessaire) |
| `docker compose up -d --build` | Forcer la reconstruction puis démarrer |
| `docker compose ps` | Lister l'état des conteneurs |
| `docker compose logs -f` | Suivre les journaux de tous les services |
| `docker compose logs -f backend` | Suivre uniquement les journaux du backend |
| `docker compose down` | Arrêter les services (données conservées) |
| `docker compose down -v` | Arrêter et supprimer les volumes (données effacées) |

> **Note sur `./start.sh`** — Le script `start.sh` présent à la racine est **réservé au
> développement**. Il exécute `docker compose down`, puis une reconstruction complète sans
> cache (`docker compose build --no-cache`), un `up -d` et un suivi des logs, et gère une
> allocation de ports spécifique à l'environnement de développement (variable
> `CONDUCTOR_PORT`). **Ne l'utilisez pas pour un déploiement** : la reconstruction sans cache
> est lente et inutile en production. Utilisez `docker compose up -d`.
