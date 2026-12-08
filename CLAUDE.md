# FORMAST — Exercices d'évacuation (exevac)

Appli web terrain (téléphone/tablette, hors ligne) : chrono d'un exercice d'évacuation, repères horodatés, photos,
rapport PDF au modèle FORMAST, transfert au serveur, envoi par e-mail. Interface et commentaires en **français**.

@AGENTS.md

## À lire avant toute intervention
- `docs/INTEGRATION.md` — architecture, contrat d'API, format d'échange, comment brancher ou transplanter l'appli.
- `docs/REVUE.md` — revue de sécurité et de robustesse : ce qui est corrigé, ce qui reste ouvert, ce qui n'est pas testé.
- `README.md` — mise en ligne (Vercel), variables d'environnement, usage.

## Commandes
```bash
npm install
cp .env.example .env            # DATABASE_URL (PostgreSQL)
npm run db:push                 # crée / met à jour les tables
npm run dev                     # http://localhost:3000 (pas de mode hors ligne en dev)
npm run check                   # typage + tests unitaires (vitest) — à lancer avant chaque commit
npm run build && npm start      # production : service worker actif
node scripts/smoke.mjs          # contrôle de bout en bout de l'API (serveur lancé en accès libre)
```

## Règles du projet
- **Next.js 16** (App Router) : les API ont changé, lire `node_modules/next/dist/docs/` avant d'écrire (voir AGENTS.md).
  `params` est une promesse ; les pages qui lisent la base doivent rester dynamiques (`await connection()` dans `guestUser()`).
- **Une seule source de vérité pour le rapport** : `src/lib/evacuation/model.ts` (type `EvacReport`, listes de questions,
  `sanitizeReport`). Tout ce qui entre (requête, IndexedDB, base) passe par `sanitizeReport`. Ajouter un champ = le type,
  `emptyReport`, `sanitizeReport` (avec une borne), `toExport`, le PDF si besoin, et un test.
- **Ne pas réordonner** `OBJECTIVES`, `SCENARIOS`, `PROCEDURES`, `CHARGES` : les réponses sont stockées par position et
  les coordonnées du PDF (`pdf.ts`) suivent le même ordre. Les clés d'axes (`p3`, `c1`) en dépendent aussi.
- `model.ts` et `pdf.ts` sont **isomorphes** (navigateur hors ligne + serveur) : aucun import Node, Prisma ou `next/*`.
- `src/lib/evacuation/template.ts` est le PDF d'origine en base64 (gros fichier) : ne pas l'ouvrir ni le reformater.
- Toute route d'API passe par `evacAccess()` (`src/lib/evacuation/server.ts`) ; écriture ⇒ `{ write: true }` (contrôle
  d'origine + limite de débit). Lecture par un rapport précis ⇒ `loadReport()` qui applique `visibleWhere()`.
- Le jeton machine (`EVACUATION_API_TOKEN`) est **en lecture seule** : ne jamais l'accepter sur une écriture.
- Service worker (`public/evacuation-sw.js`) : si sa logique change, incrémenter `CACHE` (`evacuation-v1`). Ne jamais
  mettre `/api` en cache.
- Base de données : `prisma db push` au build (pas de migrations). Un changement de schéma destructif fait échouer le
  déploiement — passer à `prisma migrate` avant toute évolution qui touche des données existantes.
- Secrets : jamais dans le dépôt ni dans une variable `NEXT_PUBLIC_*`. `SESSION_SECRET` ne doit plus changer une fois des
  comptes créés (il chiffre les secrets de double authentification).
- Commits en français, à l'impératif descriptif ; pas de pull request sans demande explicite.
