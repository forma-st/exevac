# Revue avant intégration — sécurité et robustesse

Revue de l'ensemble du code (serveur, API, client, service worker, dépendances), suivie de corrections.
Vérifié après corrections : typage, 19 tests unitaires, construction de production, 22 contrôles d'API
(`scripts/smoke.mjs`), envoi d'e-mail vers un faux serveur SMTP local, ouverture de l'appli dans Chromium sans erreur console.

## Corrigé dans cette passe
| Sujet | Défaut | Correction |
| --- | --- | --- |
| Dépendance | `nodemailer` 6.9 : failles connues (analyse des adresses, déni de service) | passage à 10.6.4 |
| E-mail | une adresse du type `bcc:x@y.fr` était acceptée comme destinataire | validation stricte (ASCII, sans `:`, guillemets ni commentaires) ; objet ramené sur une ligne |
| PDF | un « mot » de plusieurs milliers de caractères bloquait la génération pendant plus de 5 s (navigateur et serveur) | césure par dichotomie ; test de non-régression |
| Secret | le chiffrement des secrets 2FA retombait sur une valeur par défaut si `SESSION_SECRET` manquait en production | erreur explicite ; 32 caractères minimum |
| Écritures | aucune limite de taille ni de débit sur les transferts (remplissage de la base possible, surtout en accès libre) | rapport ≤ 200 Ko, photo refusée avant lecture si trop grosse, 600 écritures/h par adresse IP |
| Photos | un rapport pouvait écraser et s'approprier une photo d'un autre rapport en réutilisant son identifiant | refus (409) |
| CSRF | une origine illisible (`null`) provoquait une erreur 500 au lieu d'un refus | refus 403 |
| Données | un rapport illisible en base provoquait une erreur 500 | traité comme introuvable |
| Compte invité | les actions d'administration et la connexion n'excluaient pas explicitement le compte technique `public` | exclu partout ; profil non modifiable en accès libre |
| Adresse IP | `X-Forwarded-For` (falsifiable hors Vercel) lu en premier pour les limites de débit | en-têtes de l'hébergeur d'abord |
| En-têtes | règles héritées d'un autre projet ; micro autorisé sans raison | nettoyé ; `noindex` sur tout le site |
| API | liste limitée à 500 sans moyen de parcourir la suite | `?since=` en ordre croissant, reprise par lots |
| Outillage | aucun test, aucune vérification automatique | `npm run check`, tests, script de contrôle d'API, GitHub Actions |

## Ouvert — à décider avant une diffusion large
1. **Accès libre** (`REQUIRE_LOGIN` absent) : toute personne qui connaît l'adresse voit, télécharge, modifie et supprime
   tous les rapports, et la liste « sur le serveur » de chaque appareil montre ceux de tous les formateurs. Si l'e-mail
   est configuré, elle peut aussi envoyer des messages depuis l'adresse de FORMAST (limité à 15/h par IP, 150/jour).
   → Passer à `REQUIRE_LOGIN=1`. Le code des comptes est en place et a été testé.
2. **Première connexion** : avec `REQUIRE_LOGIN=1` et aucun compte, `/setup` est ouvert au premier venu. Créer le compte
   administrateur immédiatement après le déploiement.
3. **Conflits** : le dernier transfert écrase le précédent, sans avertissement, si un même rapport est modifié sur deux appareils.
4. **Suppression définitive**, sans corbeille ; non signalée à un outil tiers.
5. **Photos en base** (jusqu'à 72 Mo par rapport) : convenable au démarrage ; prévoir un stockage de fichiers si le volume monte.
6. **Schéma sans migrations** (`prisma db push` au build).
7. **Données personnelles** : les photos peuvent montrer des personnes ; aucune durée de conservation automatique des
   rapports (seul le journal de sécurité est purgé à 12 mois). Les données sur l'appareil ne sont pas chiffrées.
8. **CSP** : `script-src 'unsafe-inline'` (pas de nonce). Risque faible ici (React échappe tout, aucun HTML injecté), à durcir si possible.
9. **Polices Google** chargées depuis `fonts.googleapis.com` : hors ligne, police du système ; à héberger soi-même pour éviter l'appel externe.
10. **Limites de débit** stockées en base, non atomiques (deux requêtes simultanées peuvent dépasser d'une unité) ; l'adresse IP
    n'est fiable que derrière un hébergeur qui la fixe (Vercel : oui).
11. **`npm audit`** signale encore `effect` (via l'outil en ligne de commande Prisma) et `tar` (via Tailwind) : outils de
    construction, pas de code exécuté à la réception d'une requête. À suivre avec les mises à jour de Prisma et Tailwind.

## Non testé
Déploiement Vercel réel ; iPhone et Android réels (Safari, installation sur l'écran d'accueil, appareil photo) ;
bouton « Partager » ; option Resend ; envoi par une vraie messagerie ; montée en charge.
