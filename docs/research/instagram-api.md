# API Instagram : photos, stories et repérage du menu du jour

Recherche pour l'issue #6, faite le 2026-12-28 dans la documentation officielle de Meta (Graph API v27.0). Aucun appel n'a été fait avec le compte réel du café.

Conventions de lecture :

- **Doc** : la page liée le dit.
- **Déduction** : conclusion tirée des docs, que Meta n'écrit pas.
- **À vérifier** : seul un essai avec le compte réel peut trancher.

## En bref

- **Photos récentes : oui.** Compte professionnel, `GET /{ig-user-id}/media`, sans app review si l'app ne sert que ce compte et que la personne qui la connecte y a un rôle.
- **Stories actives : oui.** `GET /{ig-user-id}/stories`, pendant 24 h, par polling : aucun webhook n'annonce une nouvelle story.
- **Reconnaître la story du menu : aucun signal fiable n'est documenté.** Seul le champ `caption` pourrait porter un marqueur ; son contenu réel sur une story est à vérifier. Sinon, il faut analyser l'image ou choisir dans le back office.
- **API à utiliser : Instagram API with Unified Login.** Pas besoin de Page Facebook, mais il faut un business portfolio.

## 1. Quelle API et quel login

Il existe trois variantes ([Overview](https://developers.facebook.com/documentation/instagram-platform/overview)) :

| | Unified Login | Instagram Login | Facebook Login |
|---|---|---|---|
| Usage recommandé | nouvelles intégrations | intégrations existantes | intégrations existantes liées à une Page |
| Page Facebook liée | non | non | **oui** |
| Business portfolio | **oui** | non | selon la configuration |
| Host | `graph.facebook.com` | `graph.instagram.com` | `graph.facebook.com` |
| Permission de lecture | `instagram_basic` | `instagram_business_basic` | `instagram_basic` + `pages_read_engagement` |

- **Doc** : une app nouvellement créée ne peut plus configurer Instagram Login, et les nouveautés ne sortent que sur Unified Login ([guide de migration](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide)). Beaucoup de tutoriels, et même des pages Meta comme [Create an app](https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app), décrivent encore l'ancien parcours.
- **Doc** : l'onglet « API setup with Unified login » n'apparaît que si l'app appartient à un business portfolio et utilise Facebook Login for Business ([Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started)).
- **Doc** : la configuration par défaut impose `instagram_basic` et `instagram_manage_messages` ([Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started)). Le site n'a pas besoin des messages : **à vérifier** si on peut retirer cette permission, sinon prévenir le café.

### Type de compte

- **Doc** : seuls les comptes professionnels (Business ou Creator) sont servis ; un compte personnel ne peut pas se connecter ([guide de migration](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide), [IG Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media)).
- **Doc** : tout compte professionnel possède déjà un business portfolio ([guide de migration](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide)).
- **À vérifier** : le type actuel du compte du café, et qui contrôle son portfolio.

## 2. App review, rôles et tokens

- **Doc** : pas d'app review pour une app réservée à une entreprise qu'on possède ou gère ; le Standard Access suffit ([App Review](https://developers.facebook.com/documentation/instagram-platform/app-review), [Overview](https://developers.facebook.com/documentation/instagram-platform/overview#access-levels)).
- **Doc** : le Standard Access ne permet de demander une permission qu'aux personnes ayant un rôle sur l'app ([Access levels](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels)).
- **Doc** : la Business Verification n'est pas nécessaire non plus si toutes les personnes qui utilisent l'app y ont un rôle ([Business Verification](https://developers.facebook.com/documentation/development/release/business-verification)).
- **Doc** : le portfolio propriétaire de l'app doit être distinct de celui du client ; pour tester ce parcours, il faut un rôle sur l'app **et** le contrôle total du portfolio client ([Facebook Login for Business](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)).
- **Déduction** : le portfolio du développeur possède l'app ; une personne qui contrôle celui du café reçoit un rôle sur l'app et fait la connexion une fois. L'app peut rester en Development mode, puisque le site ne lit que ce compte. **À vérifier** de bout en bout.

### Durée de vie du token

- **Doc** : Unified Login délivre un Business Integration System User Access Token, lié au portfolio et non à une personne. Il survit au départ de celle qui l'a créé ([Authentication](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication)).
- **Doc** : il n'expire jamais par défaut ; l'expiration se choisit dans la configuration, et une durée de 60 jours est possible ([Facebook Login for Business](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)).
- **Doc** : il cesse de marcher si le café retire l'app ou déplace le compte vers un autre portfolio ; il faut alors reconnecter ([Authentication](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication)).
- **Doc** : si un token expirant est choisi, son renouvellement passe par une API qui exige `business_management` ([Permissions](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/permissions)).
- Pour mémoire, les tokens de 60 jours à rafraîchir par `GET /refresh_access_token` concernent Instagram Login ([Refresh Access Token](https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token)), fermé aux nouvelles apps.
- **Déduction** : prendre le token sans expiration, le garder côté serveur, et signaler dans le back office toute erreur d'accès avec un bouton « reconnecter ».

## 3. Lire les photos récentes

```http
GET https://graph.facebook.com/v27.0/{ig-user-id}/media
  ?fields=id,caption,alt_text,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp
```

- **Doc** : renvoie les médias du compte, jusqu'aux 10 000 plus récents, sans les stories ([IG User Media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media)).
- **Doc** : `media_type` vaut `IMAGE`, `VIDEO` ou `CAROUSEL_ALBUM` ; `thumbnail_url` n'existe que pour les vidéos ([IG Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media)).
- **Doc** : depuis le 30 juillet 2026, `media_url` est absent des vidéos à musique sous licence, même pour le propriétaire du compte. Il faut le traiter comme optionnel et se rabattre sur `thumbnail_url` ou `permalink` ([Changelog](https://developers.facebook.com/documentation/instagram-platform/changelog)).
- **À vérifier** : la référence IG Media note `caption` et `media_product_type` « Available for Instagram API with Facebook Login only », sans citer Unified Login. **Déduction** : ils devraient marcher, car Unified Login partage le host et la permission.

## 4. Lire les stories actives

```http
GET https://graph.facebook.com/v27.0/{ig-user-id}/stories
  ?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp
```

Limites documentées ([Stories](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/stories)) :

- une story n'est disponible que 24 h ;
- les lives et les stories nées du repartage d'une autre story ne sont pas renvoyés ;
- une seule caption est renvoyée par story, même s'il y en a plusieurs ;
- `media_url` manque pour une vidéo à musique sous licence.

La page de référence ne montre que des réponses contenant `id`. **Déduction** : les autres champs s'obtiennent par `fields`, car les objets renvoyés sont des IG Media. **À vérifier** aussi : une photo publiée avec de la musique devient-elle une vidéo sans `media_url` ?

## 5. Reconnaître la story du menu

| Signal | Utilisable ? | Source |
|---|---|---|
| `caption` | **Peut-être.** Le champ existe, mais aucune doc ne dit si le texte ou le hashtag tapé sur la story y figure | [Stories](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/stories) |
| Recherche par hashtag | **Non.** « Hashtags on Stories are not supported. » Elle exige en plus une app review | [Hashtag Search](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/hashtag-search) |
| API des mentions | **Non.** « Mentions on Stories are not supported. » | [Mentions](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/mentions) |
| Stickers (hashtag, lieu, lien) | **Non.** Aucun champ correspondant sur IG Media | [IG Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media) |
| `alt_text` | **Improbable.** Lisible sur IG Media, mais non pris en charge pour les stories à la publication par API | [IG Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media), [Changelog](https://developers.facebook.com/documentation/instagram-platform/changelog) |
| Webhook « nouvelle story » | **Non.** Seul `story_insights` concerne les stories, et il part à la fin des 24 h | [Webhook fields](https://developers.facebook.com/documentation/instagram-platform/webhooks/fields), [Set up Webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup) |
| Highlights | **Non.** Aucun endpoint dans la référence pour les lister | [Référence IG User](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user) |
| `timestamp` | **Oui, comme indice** (heure de publication), pas comme preuve | [IG Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media) |

Deux détours existent, tous deux écartés :

- **Mentionner un second compte professionnel** dans la story : ce compte recevrait un webhook `story_mention`, mais Meta interdit alors de stocker ou mettre en cache le média ([Story Mention](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/story-mention)). C'est aussi un geste de plus chaque jour.
- **Link sticker** : son URL n'est exposée que lorsqu'une personne répond à la story par message ([Changelog, 12 décembre 2025](https://developers.facebook.com/documentation/instagram-platform/changelog)).

## 6. URLs des médias et copie locale

- **Doc** : les URLs CDN ne renvoient plus le média quand le contenu est supprimé ou expiré ([Overview](https://developers.facebook.com/documentation/instagram-platform/overview#content-publishing)). Aucune durée de validité chiffrée n'a été trouvée.
- **Déduction** : ne pas enregistrer une `media_url` comme une adresse permanente. Soit on relit l'API régulièrement, soit on copie l'image.
- **Doc** : les Platform Terms n'interdisent pas de conserver des données. Ils imposent de les supprimer quand elles ne servent plus un but légitime, à la demande de l'utilisateur ou de Meta, ou à l'arrêt du service ([Platform Terms, 3.d](https://developers.facebook.com/terms/)).
- **Doc, point de vigilance** : les Developer Policies disent « Don't use the Instagram Platform to simply display User Content, import or backup content […] without our prior permission » ([Developer Policies, section 6](https://developers.facebook.com/devpolicy/)). Pris à la lettre, cela vise aussi un simple affichage de photos.
- **Déduction** : le risque paraît faible pour un café qui affiche ses propres publications, mais aucune page n'autorise explicitement la copie. Mesures prudentes : accord écrit du café, copie limitée aux médias affichés, menu supprimé après la journée, photo retirée du site quand elle l'est d'Instagram.
- L'alternative oEmbed ne couvre pas les stories ([oEmbed](https://developers.facebook.com/documentation/instagram-platform/oembed)).

## 7. Rate limits

- **Doc** : `4800 × impressions` appels par 24 h glissantes, où les impressions sont les affichages du contenu du compte sur la même période ([Overview](https://developers.facebook.com/documentation/instagram-platform/overview#rate-limiting)).
- **Déduction** : un polling toutes les 10 minutes fait 144 appels par jour, très en dessous de la limite dès la première impression. Le site doit lire la base, jamais appeler l'API à chaque visite.

## 8. Options pour le menu du jour, classées

Toutes partagent le même socle : un job lit `/stories` toutes les 10 minutes pendant le service et copie les images du jour.

1. **Classification automatique de l'image, avec correction dans le back office.** Un modèle de vision ou un OCR décide si la story est un menu ; en cas de doute, rien n'est publié et l'équipe choisit. C'est la seule option sans geste quotidien. Limites : erreurs possibles, coût et fournisseur à choisir. Le fournisseur devient un Service Provider au sens des [Platform Terms](https://developers.facebook.com/terms/).
2. **Marqueur dans le texte de la story**, par exemple `#menudujour`, **seulement si `caption` le renvoie**. Ce serait la solution la plus simple et la plus sûre : si le test réussit, elle passe en tête.
3. **Choix dans le back office.** Les stories du jour s'affichent, une personne clique sur celle du menu. Fiable et simple, mais un geste par jour. C'est aussi le repli de l'option 1.
4. **Publier depuis le back office.** L'équipe envoie la photo une fois ; le site l'affiche et l'API la publie en story. Fiable et sans ambiguïté, mais change l'habitude du café. Limites : permission `instagram_content_publish`, JPEG, pas de stickers ([IG User Media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media)).
5. **Post dans le feed avec un hashtag dans la légende**, lu par `/media`. Repérage sûr, mais remplit la grille du compte d'un menu par jour.
6. **Afficher toutes les stories d'une tranche horaire.** Très simple, mais affiche aussi les stories sans rapport avec le menu.

**Recommandation** : tester `caption` d'abord. S'il est vide, livrer l'option 3, puis ajouter l'option 1 par-dessus. Prévoir dans tous les cas l'envoi manuel d'une image, pour les jours sans story ou les pannes d'API.

## 9. À vérifier avec le compte réel

1. Type du compte (Business ou Creator) et accès au business portfolio.
2. Parcours complet Unified Login sans app review ni Business Verification, app en Development mode.
3. Contenu de `caption` pour quatre stories de test : texte tapé, hashtag tapé, sticker hashtag, photo sans texte.
4. Champs renvoyés avec Unified Login, dont `caption` et `media_product_type`.
5. Format d'une photo publiée avec musique, et présence de `media_url`.
6. Possibilité de retirer `instagram_manage_messages` de la configuration.
7. Habitudes réelles : heure de publication, une ou plusieurs stories, photo d'ardoise ou visuel, repartage d'un post.
