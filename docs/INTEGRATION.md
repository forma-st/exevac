# Dossier d'intégration

Ce document permet à une autre équipe (ou une autre session Claude Code) de brancher cette appli à un autre outil,
ou de la transplanter dans une autre base de code, sans relire tout l'historique.

## 1. Ce que fait l'appli
Un formateur ouvre `/evacuation` sur son téléphone, saisit le contexte, appuie sur **Départ**, coche les repères
(heure + temps depuis le départ), prend des photos, appuie sur **Arrêt**, répond aux questions, et obtient le rapport
PDF **au modèle FORMAST d'origine**. Tout fonctionne hors ligne ; le transfert au serveur est proposé au retour du réseau.

## 2. Architecture

```
Téléphone (navigateur, PWA)                         Serveur (Next.js 16, Vercel)                 PostgreSQL (Prisma)
┌────────────────────────────────┐                 ┌─────────────────────────────────┐          ┌──────────────────┐
│ src/app/evacuation/*           │  POST rapport   │ src/app/api/evacuation/*        │          │ EvacuationReport │
│  EvacuationApp / ExerciseEditor│ ──────────────► │  evacAccess() → sanitizeReport  │ ───────► │ EvacuationPhoto  │
│ IndexedDB « formast-evacuation»│  POST photos    │  PDF régénéré (même code)       │          │ User, AuditLog,  │
│ PDF généré sur place (pdf-lib) │ ◄────────────── │  e-mail (SMTP ou Resend)        │          │ RateHit, Setting │
│ service worker (hors ligne)    │  GET liste/JSON │ src/app/(bureau)/* : /rapports… │          └──────────────────┘
└────────────────────────────────┘                 └─────────────────────────────────┘
                                                          ▲ GET (jeton, lecture seule)
                                                   Logiciel de gestion de formation
```

| Dossier / fichier | Rôle | Dépendances |
| --- | --- | --- |
| `src/lib/evacuation/model.ts` | type `EvacReport`, questions, validation, calculs, export | aucune (isomorphe) |
| `src/lib/evacuation/pdf.ts` + `template.ts` | PDF : gabarit d'origine complété aux coordonnées des champs | `pdf-lib` (isomorphe) |
| `src/lib/evacuation/store.ts` | IndexedDB (rapports, photos), réduction des photos | navigateur |
| `src/lib/evacuation/sync.ts` | transfert / reprise d'un rapport | navigateur, `/api/evacuation` |
| `src/lib/evacuation/server.ts` | contrôle d'accès, lecture, limites | Prisma, `auth.ts`, `security.ts` |
| `src/app/evacuation/` | interface terrain (2 composants client) | Tailwind v4, `globals.css` |
| `public/evacuation-sw.js`, `evacuation.webmanifest`, icônes | hors ligne, installation sur l'écran d'accueil | chemin `/evacuation` |
| `src/app/api/evacuation/` | API (voir §4) | |
| `src/lib/auth.ts`, `security.ts`, `src/app/login`, `setup`, `deux-facteurs`, `(bureau)` | comptes, 2FA, journal, écrans de bureau | `jose`, `bcryptjs`, `qrcode` |
| `src/lib/mailer.ts` | envoi d'e-mails facultatif | `nodemailer` ou API Resend |

## 3. Modèle de données

**Sur l'appareil** — IndexedDB `formast-evacuation` (version 1) : magasins `reports` (`{ id, ownerId, report, dirty, syncedAt }`),
`photos` (`{ id, reportId, blob }` JPEG ≤ 1600 px), `meta`. `localStorage` : `exevac-theme`, `exevac-auteur`, `exevac-mail-<id>`.

**Sur le serveur** — `prisma/schema.prisma`. `EvacuationReport.id` est l'UUID créé sur l'appareil ; `data` contient le
rapport complet en JSON (source de vérité) ; les colonnes `clientName`, `exerciseDate`, `status`, `startedAt`… n'en sont
que des copies pour les listes. `EvacuationPhoto.data` contient le JPEG (≤ 3 Mo, 24 photos au plus par rapport).

**Règles de synchronisation**
- Le client envoie le rapport entier ; le serveur le valide (`sanitizeReport`) et l'enregistre (création ou remplacement).
- La réponse liste `missingPhotos` ; le client envoie ensuite une photo par requête. Les photos retirées du rapport sont supprimées.
- **Le dernier transfert gagne** : pas de fusion ni de détection de conflit entre deux appareils.
- Suppression = définitive (rapport + photos), sans corbeille ni trace autre que le journal de sécurité.

## 4. Contrat d'API

Toutes les réponses JSON sont `Cache-Control: no-store`. Erreurs : `{ "error": "message en français" }` avec le statut HTTP.

| Méthode et chemin | Accès | Effet |
| --- | --- | --- |
| `GET /api/evacuation/session` | session | `{ user: { id, name, role }, email: bool }` (`email` = messagerie configurée) |
| `GET /api/evacuation/reports` | session ou jeton | liste (500 max). `?mine=1`, `?since=<ISO>` (ordre croissant de `updatedAt`, pour reprise par lots) |
| `POST /api/evacuation/reports` | session | corps = `EvacReport` (≤ 200 Ko) → `{ ok, missingPhotos: string[] }` |
| `GET /api/evacuation/reports/:id` | session ou jeton | format d'échange (§5) ; `?raw=1` = `EvacReport` brut |
| `DELETE /api/evacuation/reports/:id` | session (auteur ou admin) | suppression définitive |
| `GET /api/evacuation/reports/:id/pdf` | session ou jeton | PDF (`?inline=1` pour l'afficher) |
| `POST /api/evacuation/reports/:id/photos` | session | `multipart/form-data` : `id` (UUID), `file` (JPEG ≤ 3 Mo) |
| `GET /api/evacuation/reports/:id/photos/:photoId` | session ou jeton | `image/jpeg` |
| `POST /api/evacuation/reports/:id/email` | session | `{ to: "a@x.fr, b@y.fr", message? }` → `{ ok, to }` ; 503 si non configuré |

- **Session** : cookie `__Host-exevac_session` (JWT HS256, 7 jours). En accès libre (`REQUIRE_LOGIN` ≠ `1`), tout visiteur est
  l'utilisateur technique `public`.
- **Jeton** : `Authorization: Bearer $EVACUATION_API_TOKEN` (24 caractères au moins), lecture seule, voit tous les rapports.
- **Écritures** : l'en-tête `Origin` doit correspondre à l'hôte (protection CSRF) ; 600 écritures par heure et par adresse IP.
- Statuts à prévoir : 400 données invalides, 401 session expirée, 403 origine ou propriétaire, 404, 409 photo, 413 trop gros,
  429 limite de débit, 502 échec d'envoi d'e-mail, 503 messagerie non configurée.

## 5. Format d'échange `formast.rapport-evacuation/v1`
Produit par `toExport()` dans `model.ts` (c'est la référence ; un test en fige la forme). Champs principaux :

```jsonc
{
  "schema": "formast.rapport-evacuation/v1",
  "id": "uuid", "statut": "BROUILLON | EN_COURS | TERMINE",
  "creeLe": "ISO", "modifieLe": "ISO",
  "formateur": { "id": "…", "nom": "…", "email": "…" },
  "client": { "nom": "…", "adresse": "…" }, "dateExercice": "AAAA-MM-JJ",
  "objectifs": [{ "libelle": "…", "retenu": true, "precision": "" }], "objectifAutre": "",
  "scenario": { "cas": [{ "libelle": "Déclenchement DM", "retenu": true }], "precisions": "", "texte": "" },
  "particularites": { "pcSecurite": "oui|non|null", "alarmeGenerale": "oui|non|null", "temporisationMinutes": "…", "typeEtablissement": "", "autre": "" },
  "chronologie": { "depart": "ISO", "finEvacuation": "ISO", "arret": "ISO", "tempsEvacuationSecondes": 234,
                   "tempsEvacuationAffiche": "3 min 54 s", "dureeExerciceSecondes": 300,
                   "evenements": [{ "horodatage": "ISO", "secondesDepuisDepart": 27, "libelle": "…" }] },
  "procedures": [{ "question": "…", "reponse": "oui|non|sp|null" }], "personnesNonEvacuees": "…",
  "chargesEvacuation": { "appreciation": "", "points": [{ "question": "…", "reponse": "oui|non|sp|null" }] },
  "moyensTechniques": "", "pointsForts": "", "axesAmelioration": "texte du rapport", "axesAmeliorationReleves": ["…"],
  "photos": [{ "id": "uuid", "legende": "", "priseLe": "ISO", "url": "…/photos/uuid" }],
  "pdf": "…/pdf"
}
```
Toute évolution incompatible doit créer `…/v2` et laisser `v1` en place.

## 6. Scénario A — garder l'appli à part et la relier à l'autre outil (recommandé pour commencer)
1. Définir `EVACUATION_API_TOKEN` côté exevac (et le même secret côté outil).
2. Dans l'outil, une tâche planifiée : `GET /api/evacuation/reports?since=<dernier updatedAt reçu>`, puis pour chaque
   rapport `GET …/:id` (JSON), `GET …/:id/pdf` et les `photos[].url`. Répéter tant que 500 lignes reviennent.
   Clé d'idempotence : `id` ; comparer `modifieLe` pour savoir s'il faut réimporter.
3. Rapprocher `client.nom` / `dateExercice` / `formateur.email` des clients, sessions et formateurs de l'outil
   (l'appli ne connaît pas leurs identifiants : prévoir un rapprochement manuel en cas de doute, ou ajouter un champ
   `sessionId` au rapport — voir « Ajouter un champ » dans `CLAUDE.md`).
4. Limites connues : une suppression dans exevac n'est pas signalée (comparer périodiquement la liste complète) ;
   pas de webhook ; un rapport peut être reçu en `BROUILLON` ou `EN_COURS` puis modifié.

## 7. Scénario B — transplanter le module dans une autre appli Next.js
À copier tels quels : `src/lib/evacuation/` (6 fichiers), `src/app/evacuation/`, `src/app/api/evacuation/`,
`public/evacuation-sw.js`, `public/evacuation.webmanifest`, `public/evacuation-icon-*.png`, `public/logo-formast.png`,
les modèles `EvacuationReport` / `EvacuationPhoto` du schéma Prisma, `src/lib/mailer.ts` si l'e-mail est voulu, et `tests/`.

Points de raccord à adapter (tout le reste en découle) :
| Point | Où | Ce qu'il faut fournir |
| --- | --- | --- |
| Utilisateur courant | `currentUser()` importé par `server.ts` et `evacuation/page.tsx` | un objet `{ id, name, email, role }` ; `role === "ADMIN"` voit tout |
| Base | `@/lib/db` | une instance Prisma exposant `evacuationReport`, `evacuationPhoto` |
| Journal et limites | `audit`, `consume`, `requestInfo` de `security.ts` | équivalents de l'outil hôte (ou copier `AuditLog` / `RateHit`) |
| Relation auteur | `EvacuationReport.userId → User` | pointer sur la table des utilisateurs de l'hôte |
| Styles | classes Tailwind v4 + jetons de `globals.css` (`--color-surface`, `--color-strong`, `--color-mid`, `.btn-primary`, `.badge`, `.logo`…) | reprendre ces jetons ou les faire correspondre à ceux de l'hôte |
| Chemin | `/evacuation` est écrit dans le service worker (`PAGE`, portée), le manifeste (`start_url`, `scope`), `EvacuationApp.tsx` (`register`, `caches.match`) et `sync.ts` (`/api/evacuation`) | changer les cinq ensemble si le chemin change |
| En-têtes | `next.config.ts` | la CSP de l'hôte doit autoriser `img-src blob: data:`, `frame-src blob:` (aperçu PDF), et ne pas bloquer le service worker |

Pièges : le service worker n'est enregistré qu'en production ; sa portée est `/evacuation` (un fichier servi depuis
`/public` ne peut pas couvrir un chemin plus large sans l'en-tête `Service-Worker-Allowed`) ; si l'hôte a déjà un service
worker, fusionner plutôt qu'en ajouter un second sur la même portée ; les données IndexedDB sont liées au **domaine** —
changer de domaine laisse les rapports non transférés sur l'ancien, il faut donc faire transférer tout le monde avant.

## 8. Variables d'environnement
| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `DATABASE_URL` | oui | PostgreSQL (Prisma Postgres, Neon…) |
| `SESSION_SECRET` | si `REQUIRE_LOGIN=1` | ≥ 32 caractères ; signe les sessions, chiffre les secrets 2FA ; ne plus le changer ensuite |
| `REQUIRE_LOGIN` | non | `1` = comptes obligatoires ; sinon accès libre |
| `EVACUATION_API_TOKEN` | non | ≥ 24 caractères ; lecture seule pour l'outil tiers |
| `EMAIL_FROM` + `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` ou `RESEND_API_KEY` | non | envoi des rapports |
| `EMAIL_COPY_TO`, `EMAIL_REPLY_TO` | non | copie systématique, adresse de réponse |

## 9. Consigne prête à donner à l'autre session
> Tu reprends le dépôt `forma-st/exevac`. Lis d'abord `CLAUDE.md`, `docs/INTEGRATION.md` et `docs/REVUE.md`.
> Lance `npm install && npm run check` pour vérifier l'état de départ. Objectif : [scénario A : importer les rapports
> dans <outil> par l'API à jeton | scénario B : intégrer le module dans <dépôt>]. Ne modifie pas l'ordre des listes de
> `model.ts` ni les coordonnées de `pdf.ts`. Avant toute diffusion, traite les points « ouverts » de `docs/REVUE.md`
> (en priorité : accès par comptes). Termine chaque étape par `npm run check` et, sur un serveur lancé,
> `node scripts/smoke.mjs`.
