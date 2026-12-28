# Hébergement toujours allumé : app, Postgres et images

Recherche pour l'issue #8. Prix lus le **28 décembre 2026** sur les pages ou les
API publiques des fournisseurs. **[Fait]** : écrit dans la source citée.
**[Inférence]** : calcul ou jugement de cette note.

## En bref

- **L'app et la base peuvent rester allumées pour environ 80 à 320 € TTC par an**, pré-production comprise.
- **Le cache CDN peut disparaître.** Aucune page ne l'utilise encore, et sa raison d'être tombe avec une base toujours allumée.
- **Trois candidats** : Clever Cloud (le moins de maintenance pour le prix), un VPS OVHcloud (le moins cher, mais un serveur à entretenir), Scalingo (le plus simple, plus cher).
- **Rester sur Netlify avec sa base toujours allumée** est l'option la plus chère du comparatif, environ 718 € TTC par an, et l'app elle-même s'endort encore.

## Hypothèses de calcul

- Production : 1 instance Node et 1 Postgres, sans haute disponibilité.
- Pré-production : la même chose en plus petit, **allumée toute l'année**. L'éteindre entre deux releases réduit la facture sur les offres à l'usage.
- Images : 10 Go. Emails : moins de 100 par jour.
- 512 Mo de RAM pour l'app. **La mémoire réelle n'a pas été mesurée.**
- TTC = HT + 20 % (calculé, sauf OVHcloud qui l'affiche). La TVA réelle dépend du titulaire du compte, surtout chez les fournisseurs américains.
- 1 € = 1,0695 $, [taux BCE du 24 décembre 2026](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml).
- Le domaine n'est pas compté : il se paie quelle que soit l'option.

## Coût complet

App + Postgres + images + pré-production. Les totaux sont des **[Inférences]** :
des sommes de prix documentés, détaillées plus bas.

| Option | HT/mois | HT/an | TTC/mois | TTC/an | Maintenance |
|---|---:|---:|---:|---:|---|
| OVHcloud VPS-1, sans engagement | 5,66 € | 68 € | 6,79 € | 82 € | forte |
| OVHcloud VPS-2, engagement 12 mois | 9,12 € | 109 € | 10,94 € | 131 € | forte |
| OVHcloud VPS-2, sans engagement | 10,40 € | 125 € | 12,48 € | 150 € | forte |
| Hetzner CPX22 (Helsinki), hors backups | 23,98 € | 288 € | 28,78 € | 345 € | forte |
| Railway Hobby (usage estimé) | ~15,40 € | ~185 € | ~18,50 € | ~221 € | faible |
| Clever Cloud, pré-prod sur le plan DEV gratuit | 15,85 € | 190 € | 19,02 € | 228 € | faible |
| Clever Cloud, pré-prod dédiée | 22,25 € | 267 € | 26,70 € | 320 € | faible |
| Render | ~24,90 € | ~299 € | ~29,90 € | ~359 € | faible |
| Netlify Personal + Neon toujours allumé | ~27,80 € | ~333 € | ~33,30 € | ~400 € | faible |
| Scalingo, app en 256 Mo | 28,87 € | 346 € | 34,64 € | 416 € | faible |
| Scalingo, app en 512 Mo | 36,07 € | 433 € | 43,28 € | 519 € | faible |
| Fly.io, Postgres Basic | ~47,50 € | ~570 € | ~57,00 € | ~684 € | moyenne |
| Netlify Pro, Netlify Database « Always on » | ~49,90 € | ~598 € | ~59,80 € | ~718 € | la plus faible |

## VPS auto-géré

### OVHcloud

**[Fait]**

- VPS-1 : 2 vCores, 4 Go, 40 Go NVMe. VPS-2 : 4 vCores, 8 Go, 75 Go NVMe. Affichés à partir de 3,81 € HT (4,57 € TTC) et 7,21 € HT (8,65 € TTC) par mois ([page VPS](https://www.ovhcloud.com/fr/vps/)).
- Ces prix supposent 12 mois d'engagement. Sans engagement : 4,49 € et 8,49 € HT ([catalogue public OVHcloud](https://api.ovh.com/1.0/order/catalog/public/vps?ovhSubsidiary=FR), plans `vps-2027-model1` et `vps-2027-model2`).
- Un backup hebdomadaire est inclus. Le backup quotidien sur 7 jours coûte 1,10 € HT (VPS-1) ou 1,84 € HT (VPS-2) par mois (mêmes sources).
- Ces backups restent dans le même centre de données ([page VPS](https://www.ovhcloud.com/fr/vps/)).
- Object Storage : 0,007 € HT par Go et par mois, trafic sortant à 0 € ([catalogue Public Cloud](https://api.ovh.com/1.0/order/catalog/public/cloud?ovhSubsidiary=FR), `storage-standard` et `bandwidth_storage-standard_out`).
- Gravelines, Roubaix et Strasbourg font partie des datacenters proposés (codes GRA, EU-WEST-RBX et SBG du catalogue VPS).

**[Inférence]** Calcul du VPS-2 : 8,49 + 1,84 + 0,07 = 10,40 € HT. Production et
pré-production partagent le serveur, avec deux bases et deux utilisateurs
Postgres distincts : une pré-production qui sature le serveur gêne la production.

### Hetzner

**[Fait]**

- CX23 (2 vCPU, 4 Go) à 5,99 € HT et CX33 (4 vCPU, 8 Go) à 8,99 € HT, tous deux marqués **« not available »** ([Cost-Optimized](https://www.hetzner.com/cloud/cost-optimized/)).
- CPX22 (2 vCPU, 4 Go) : 16,99 € HT à Helsinki, 19,99 € HT à Nuremberg ([Regular Performance](https://www.hetzner.com/cloud/regular-performance/)).
- IPv4 : 0,50 € HT par mois ([Primary IPs](https://docs.hetzner.com/cloud/servers/primary-ips/overview/)).
- Object Storage : 6,49 € HT par mois de base, 1 To compris ([Object Storage](https://www.hetzner.com/storage/object-storage/)).
- Backups quotidiens, 7 conservés ([documentation](https://docs.hetzner.com/cloud/servers/backups-snapshots/overview/)). Prix non trouvé.

**[Inférence]** Aujourd'hui, Hetzner n'est plus le choix bon marché qu'il était :
à mémoire égale, un CPX22 coûte près de quatre fois un VPS-1.

### Scaleway

**Non chiffré.** Les pages de prix des instances et des bases refusent la lecture
automatique (HTTP 403). Un extrait de moteur de recherche annonce une hausse au
1er janvier 2027 ([billet de Scaleway](https://www.scaleway.com/en/blog/navigating-the-hardware-supercycle-and-impact-on-scaleway-pricing/)) : à lire dans un navigateur avant d'y penser.

### Coolify ou Dokploy

**[Fait]**

- Coolify auto-hébergé est gratuit. Coolify Cloud, qui héberge le panneau et pas les apps, coûte 5 $ par mois pour 2 serveurs ([prix](https://coolify.io/pricing)).
- Coolify demande au moins 2 cœurs, 2 Go de RAM et 10 Go de disque ([installation](https://coolify.io/docs/start-with-self-hosted)).
- Coolify déploie à chaque push sur la branche choisie ([déploiements automatiques](https://coolify.io/docs/applications/deployments/automatic-deployments)), planifie des backups Postgres et les copie vers un stockage S3 ([backups](https://coolify.io/docs/databases/backups)).
- Dokploy déploie aussi à chaque push ([auto-deploy](https://docs.dokploy.com/docs/core/auto-deploy)) et sauvegarde vers S3 ([backups](https://docs.dokploy.com/docs/core/databases/backups)).
- Un build Node peut prendre 1 à 2 Go de RAM, et un serveur à court de mémoire peut se figer ([Dokploy](https://docs.dokploy.com/docs/core/installation)).

**[Inférence]**

- Prendre le VPS-2 si le serveur fait aussi les builds. Le VPS-1 suffit si GitHub Actions construit l'image Docker.
- Restent à la charge du développeur : mises à jour de l'OS, de Docker, du panneau et de Postgres, pare-feu, accès SSH, monitoring, disque plein, tests de restauration. C'est la vraie différence avec les plateformes, pas le prix.

## Plateformes managées

| | Région UE | Déploiement GitHub | Backups Postgres | Stockage d'images |
|---|---|---|---|---|
| Clever Cloud | Paris | push sur une branche | quotidien, 7 jours | Cellar (S3) |
| Scalingo | Paris | push sur une branche | quotidien, et PITR 7 jours | à prendre ailleurs |
| Railway | Amsterdam | push sur une branche | à programmer sur Hobby | buckets privés |
| Render | Francfort | push sur une branche | PITR 3 jours | à prendre ailleurs |
| Fly.io | Francfort | GitHub Actions | 1 jour ou 10 jours selon le plan | Tigris, en extension |

Les sources sont dans chaque section.

### Clever Cloud

**[Fait]**

- Node.js : `pico` (256 Mo) à 0,00625 €/h, `nano` (512 Mo) à 0,00833 €/h ([API de prix](https://api.clever-cloud.com/v4/billing/price-system?zone_id=par), [API des instances](https://api.clever-cloud.com/v2/products/instances)).
- PostgreSQL dédié : 4,90 € par mois (512 Mo de stockage) ou 5,25 € (1 Go), avec 512 Mo de RAM et 7 backups quotidiens ([API des add-ons](https://api.clever-cloud.com/v2/products/addonproviders)).
- Plan DEV gratuit : 256 Mo, **5 connexions, aucun backup** (même API, [documentation](https://www.clever.cloud/developers/doc/deploy/databases/postgresql/)).
- Cellar, compatible S3 : 0,0000139 €/Go/h, les 100 premiers Mo gratuits (API de prix).
- Chaque push sur la branche choisie est déployé, sans attendre les checks ([GitHub](https://www.clever.cloud/developers/doc/tools/github/)).
- Un hook `CC_PRE_RUN_HOOK` peut lancer les migrations avant le démarrage ([build hooks](https://www.clever.cloud/developers/doc/manage/build-hooks/)).

**[Inférence]**

- Sur 720 heures : `nano` 6,00 €, `pico` 4,50 €, 10 Go d'images environ 0,10 €.
- Pré-prod dédiée : 6,00 + 5,25 + 0,10 + 6,00 + 4,90 = 22,25 €. Avec `pico` et le plan DEV : 15,85 €.
- Le plan DEV impose de réduire le pool de `node-postgres` : il ouvre jusqu'à 10 connexions par défaut ([documentation](https://node-postgres.com/apis/pool)).
- L'API ne dit pas si ses prix sont HT. Cette note les traite comme HT : dans le cas contraire, la facture baisse.

### Scalingo

**[Fait]**

- Containers : S (256 Mo) à 7,20 €, M (512 Mo) à 14,40 € HT par mois. Ils ne dorment jamais. PostgreSQL Starter 512M, 10 Go compris : 7,20 € HT ([prix](https://scalingo.com/pricing)).
- Facturation à la minute (même page). Hébergement à Paris ([régions](https://doc.scalingo.com/platform/internals/regions)).
- Backups quotidiens et PITR sur 7 jours en Starter ([politique](https://doc.scalingo.com/databases/about/backup-policies)).
- Le hook `postdeploy` passe avant que le trafic n'atteigne la nouvelle version ([hook](https://doc.scalingo.com/platform/app/postdeploy-hook)) : la place des migrations.
- Déploiement automatique d'une branche ([GitHub](https://doc.scalingo.com/platform/deployment/deploy-with-github)). Les review apps recréent les add-ons **sans leur contenu** ([review apps](https://doc.scalingo.com/platform/app/review-apps)).
- Le système de fichiers est éphémère : les images vont dans un stockage externe ([fichiers](https://doc.scalingo.com/platform/app/filesystem)).

**[Inférence]** App M 14,40 + base 7,20 + pré-prod S 14,40 + Object Storage OVHcloud
0,07 = 36,07 € HT. Pré-production éteinte : 21,67 € HT, soit 312 € TTC par an.

### Railway

**[Fait]**

- Hobby : 5 $ par mois, 5 $ d'usage compris. RAM à environ 10 $/Go, CPU à 20 $/vCPU, volumes à 0,15 $/Go, stockage objet à 0,015 $/Go ([prix](https://railway.com/pricing)).
- Région Amsterdam ([régions](https://docs.railway.com/deployments/regions)). Environnements persistants, chacun sur sa branche ([environnements](https://docs.railway.com/environments)).
- Backups quotidiens, hebdomadaires ou mensuels, sans programmation par défaut sur Hobby ([backups](https://docs.railway.com/volumes/backups)).
- Buckets privés seulement : l'app doit servir les images ou signer leurs URLs ([buckets](https://docs.railway.com/storage-buckets)).
- Partenaire officiel de TanStack Start ([hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)).

**[Inférence]** Estimation : 1,5 Go de RAM et 0,05 vCPU pour les quatre services,
2 Go de volumes et 10 Go d'images, soit 16,45 $. La facture suit l'usage réel :
elle est moins prévisible qu'un forfait.

### Render

**[Fait]** Web service 512 Mo à 7 $, Postgres 256 Mo à 6 $, stockage à 0,30 $/Go,
PITR de 3 jours en Hobby ([prix](https://render.com/pricing)). Francfort est
disponible ([régions](https://render.com/docs/regions)). Une pre-deploy command
existe ([déploiements](https://render.com/docs/deploys)).

**[Inférence]** 2 × (7 + 6 + 0,30) = 26,60 $, plus un stockage d'images externe.
Rien de mieux que Clever Cloud ici, pour plus cher.

### Fly.io

**[Fait]**

- Machine 512 Mo à 3,69 $ en Virginie ; 1 Go à 6,70 $ en Virginie contre 7,73 $ à Francfort ([prix](https://docs.fly.io/about/pricing)).
- Postgres Developer à 4 $ : **se met en pause** sans connexion, se réveille en 15 à 25 secondes, garde un backup 1 jour ([plan Developer](https://docs.fly.io/postgres/developer-plan)). Le plan Basic, sans pause, coûte 38 $ ([prix](https://docs.fly.io/about/pricing)).
- Le déploiement depuis GitHub passe par un workflow GitHub Actions ([guide](https://docs.fly.io/launch/continuous-deployment-with-github-actions)).
- Paris et Amsterdam ferment en 2027 au profit de Francfort ([régions](https://docs.fly.io/reference/regions)).

**[Inférence]** Le plan abordable est exactement ce que l'on veut quitter, et le
plan toujours allumé est trop cher. À écarter. Total estimé avec une machine de
512 Mo à environ 4,26 $ à Francfort.

## Rester sur Netlify

**[Fait]**

- Pro : 20 $ par mois et 3 000 crédits, puis 10 $ les 1 500 ; 5 000 crédits à 33,33 $. Personal : 9 $ et 1 000 crédits ([prix](https://www.netlify.com/pricing.md)).
- « Always on » pour Netlify Database est réservé à Pro et Enterprise ([sleep on inactivity](https://docs.netlify.com/build/data-and-storage/netlify-database/configure-sleep-on-inactivity/)).
- La base coûte 10 crédits par unité, au minimum 1 unité par heure d'éveil ([facturation](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/)).
- Crédits épuisés : tous les sites de l'équipe sont mis en pause ([crédits](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/)). L'auto recharge l'évite en Personal et en Pro.
- **Netlify Server**, un vrai processus Node, sort d'Early Access le 7 janvier 2027 ([annonce](https://www.netlify.com/changelog/2026-12-08-netlify-server-pricing/)). Il s'arrête aujourd'hui après 5 minutes sans requête. Garder une instance allumée est annoncé pour après l'Early Access ([documentation](https://docs.netlify.com/build/server/)).
- Une requête de fonction est limitée à 6 Mo, soit 4,5 Mo pour une image ([fonctions](https://docs.netlify.com/build/functions/configuration/)).
- Netlify Blobs peut stocker des fichiers à Francfort ([Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).
- Neon en direct : 0,106 $ par CU-heure et 0,35 $ par Go ([prix](https://neon.com/pricing)). Le réglage « always on » existe, et 0,25 CU est une taille admise ([plans](https://neon.com/docs/introduction/plans)).

**[Inférence]**

- Base toujours allumée : 730 h × 10 = **7 300 crédits par mois**, avant tout déploiement. Le palier à 5 000 crédits et deux recharges font 53,33 $.
- Un `small` Netlify Server toujours allumé ajouterait 730 × 3 = 2 190 crédits, soit environ 14,60 $.
- Personal + Neon : 9 + 19,35 + 0,35 + environ 1 $ de pré-production = 29,70 $. L'app reste une fonction qui peut démarrer à froid. L'isolation automatique des bases par branche est perdue, et avec elle la règle « jamais de connection string » de `docs/conventions/platform.md`.
- Une photo de téléphone peut dépasser 4,5 Mo : il faudrait envoyer l'image directement au stockage, par URL signée.

## Emails

**[Fait]**

- Resend gratuit : 3 000 emails par mois, 100 par jour ([prix](https://resend.com/pricing.md)).
- L'envoi peut partir d'Irlande, mais les données du compte (metadata, logs) restent aux États-Unis ([régions](https://resend.com/docs/dashboard/domains/regions)).
- Brevo, gratuit : 300 emails par jour ([prix](https://www.brevo.com/pricing/)).
- Le repo a déjà deux adapters, Resend (HTTP) et SMTP (`src/platform/mailer.server.ts` et voisins).

**[Inférence]** 0 € quelle que soit l'option, et aucun code à écrire pour garder
Resend. Hors de Netlify, l'adapter SMTP peut servir en production, si le
fournisseur laisse sortir ce trafic. Ne pas héberger de serveur mail.

## Ce qui est lié à Netlify dans le repo

Lu sur `origin/dev`, commit `35cfaa1`. **[Fait]** pour l'existant,
**[Inférence]** pour le changement proposé.

### Bloquant ou risqué si l'on part

| Où | Aujourd'hui | À faire |
|---|---|---|
| `src/domain/auth/instance.server.ts` | Le rate limit lit l'IP dans `x-nf-client-connection-ip` | **Sécurité** : lire le header posé par le nouveau proxy. Sans cela, un client peut inventer ce header, ou tous partagent un seul compteur |
| `vite.config.ts` | Plugin Netlify ; `CONTEXT`, `URL` et `DEPLOY_PRIME_URL` figés au build | Remplacer le plugin par Nitro, la voie [Node.js / Docker de TanStack Start](https://tanstack.com/start/latest/docs/framework/react/guide/hosting) ; fournir `SITE_URL` autrement |
| `src/platform/env.server.ts` | `NETLIFY_CONTEXT`, `NETLIFY_DB_URL`, `NETLIFY_DB_DRIVER` | Renommer (`APP_ENV`, `DATABASE_URL`), supprimer le driver |
| `src/mocks/start.server.ts`, `src/middleware/noindex.ts`, Sentry | Dépendent du contexte Netlify | Suivre `APP_ENV`. Sans valeur `production`, le site reste en `noindex` |
| Migrations | Netlify applique `netlify/database/migrations` avant de publier | Étape de déploiement à créer : `drizzle-kit migrate` avant la bascule. Déplacer le dossier (aussi dans `drizzle.config.ts`, `e2e/global-setup.ts`, `src/test/global-setup.ts`) |
| `.github/rulesets/main.json` | Exige le check `netlify/cafe-de-toulouse/deploy-preview` | Le retirer, sinon plus aucun merge sur `main` |
| `Dockerfile` | Image de dev et de CI seulement | Ajouter une image de production pour un VPS ; facultatif sur une plateforme à buildpack |
| Pré-production | Netlify crée une copie isolée de la base par branche | Une base et un secret à part, à remplir par un dump anonymisé ou un seed |

### Mécanique

- `src/platform/db/database.server.ts` : `drizzle-orm/netlify-db` et `@neondatabase/serverless` deviennent `drizzle-orm/node-postgres`. Le chemin `pg` existe déjà et sert en local et dans les tests.
- `src/platform/background.server.ts` : hors de Netlify, la tâche s'exécute déjà sans `waitUntil`. Il manque l'attente des tâches en cours à l'arrêt du processus.
- `src/middleware/log-request.server.ts` : `x-nf-request-id` a déjà un repli sur un UUID.
- `netlify.toml`, `scripts/checks/versions.ts`, `renovate.json` : la version de Node n'a plus qu'une source, le `Dockerfile`.
- `package.json` : retirer `@netlify/cache`, `@netlify/database`, `@netlify/functions`, `@netlify/vite-plugin-tanstack-start` et `@neondatabase/serverless`. Retirer Deno du `Dockerfile`.
- `docker-compose.yml`, `playwright.config.ts`, `e2e/`, `scripts/db/` : nouveaux noms de variables.
- `AGENTS.md`, `docs/conventions/`, `docs/decisions/` et l'ADR 0007 : à réécrire ou remplacer.

**Pré-production.** Les plateformes suivent une branche au nom fixe, alors que le
git flow crée `release/<version>`. Le plus simple est un workflow GitHub Actions
qui déploie toute branche `release/**` vers la même pré-production.

**Images.** Le repo n'a encore aucun code d'upload. Un client S3 fonctionnerait
avec OVHcloud, Cellar, Hetzner ou Railway : le choix du stockage reste réversible.

## Peut-on supprimer le cache CDN ?

**Oui.**

**[Fait]**

- L'ADR 0007 le justifie par la facturation du temps d'éveil de la base.
- `cachedPage` et `cachedRead` ne sont appelés par aucune route ni server function : seuls les tests appellent `cachedPage`.
- Il ne fonctionne que sur Netlify : headers `Netlify-*` et `purgeCache` de `@netlify/cache`.

**[Inférence]**

- Avec une base et une app toujours allumées, une page coûte quelques requêtes SQL locales. Ce trafic ne justifie pas un cache.
- À supprimer : `src/lib/cdn-cache.ts`, `src/lib/seconds-until-midnight.ts`, `src/middleware/cached-read.ts`, `src/middleware/cdn-cache.server.ts`, `src/platform/cdn-cache.server.ts`, leurs tests, l'appel dans `src/server.ts`, la purge de `transaction.server.ts` et les `databaseHooks` de better-auth, `docs/conventions/cache.md`. Un nouvel ADR remplace le 0007.
- Des contraintes disparaissent avec lui : attendre toutes les données dans le loader, déclarer les search params, éviter les dates relatives.
- À garder : le cache navigateur des assets au nom haché et des images, qui n'a rien à purger.
- En restant sur Netlify avec une base qui s'endort, l'ADR 0007 garde tout son sens.

## Recommandation : trois candidats

1. **Clever Cloud, de 228 à 320 € TTC par an.** Paris, app et base toujours allumées, backups, stockage S3 et déploiement GitHub chez un seul fournisseur, sans serveur à entretenir. **Mon premier choix** au vu de « la simplicité avant le gratuit ».
2. **VPS-2 OVHcloud avec Coolify, de 131 à 150 € TTC par an.** Le moins cher, chez le fournisseur du domaine, et extensible à d'autres projets. À choisir seulement si administrer un serveur est accepté, pannes comprises.
3. **Scalingo, de 312 € (pré-prod éteinte) à 519 € TTC par an.** PITR compris et migrations bien placées dans le déploiement. À choisir si ce confort vaut l'écart avec Clever Cloud.

L'écart entre 1 et 2 est d'environ 80 à 190 € par an : c'est le prix de ne pas
administrer de serveur.

## Non vérifié

- La mémoire de l'app en production. Elle décide entre 256 et 512 Mo, et du VPS-1.
- Le build avec Nitro : ni essayé, ni mesuré. La documentation de TanStack Start le dit encore en développement actif.
- Les prix Scaleway, le prix des backups Hetzner, le caractère HT des prix de l'API Clever Cloud.
- La TVA appliquée par les fournisseurs américains.
- Si le réglage « Always on » de Netlify Database s'étend aux branches de pré-production.
- Chez Render, si un minimum de stockage est facturé. Chez Railway, la consommation réelle.
