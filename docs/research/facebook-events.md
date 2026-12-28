# Créer un événement Facebook depuis le back office

Recherche pour l'issue #7, faite le 28 décembre 2026. Version courante de la Graph API : v27.0, sortie le 4 novembre 2026 ([changelog](https://developers.facebook.com/docs/graph-api/changelog/)).

Chaque point est marqué **Documenté** (la source le dit), **Déduit** (conclusion tirée des sources) ou **À vérifier** (seul un essai avec la vraie page, ou une réponse de Meta, peut trancher).

## Réponse

**Non, pas avec une app ordinaire.** L'accès aux événements d'une page est réservé à des partenaires de Meta, et aucune documentation publique ne décrit plus leur création sur une page.

Le meilleur repli dans les conditions de Meta tient en deux temps :

1. Dans le back office, un bouton « Préparer pour Facebook » : texte prêt à copier et lien vers Facebook. L'équipe crée l'événement à la main.
2. Plus tard, si le café le souhaite, une case « Publier aussi sur la page Facebook », qui crée un **post** (pas un événement) avec un lien vers la page de l'événement sur le site.

## Créer un événement par l'API

### Graph API

- **Documenté** : « Access to Events on Users and Pages is only available to Facebook Marketing Partners. » La même page indique pour la création, la mise à jour et la suppression : « You can't perform this operation on this endpoint. » ([Event, v27.0](https://developers.facebook.com/docs/graph-api/reference/event?locale=en_US))
- **Constaté** : l'ancienne page de référence de l'edge `/{page-id}/events` renvoie une erreur 404, avec ou sans `v27.0` dans l'URL ([URL testée](https://developers.facebook.com/docs/graph-api/reference/page/events/)). La [référence Page](https://developers.facebook.com/docs/graph-api/reference/page/) ne liste pas d'edge `events`.
- **Documenté** : la permission `pages_events` n'aide pas. Elle sert à envoyer des événements d'activité commerciale (achat, ajout au panier, lead) pour la publicité ([Permissions](https://developers.facebook.com/docs/permissions/)).
- **Documenté** : `pages_read_engagement` permet de lire le contenu publié par la page, événements compris selon sa description ([Permissions](https://developers.facebook.com/docs/permissions/)). C'est de la lecture, et la restriction aux Marketing Partners ci-dessus la contredit en apparence. **À vérifier** si l'on voulait un jour importer les événements depuis Facebook.
- **Déduit** : l'app review et la business verification ne débloquent pas la création, puisqu'aucune permission ou [feature](https://developers.facebook.com/docs/features-reference/) publique ne la couvre.

### Official Events API

- **Documenté** : elle vise les plateformes dont les créateurs d'événements publient en nombre, sur plusieurs pages. L'accès passe par une demande de partenariat ([page produit](https://developers.facebook.com/products/official-events-api/)).
- **Documenté** : la page annonce toujours que l'accueil de nouveaux partenaires est suspendu temporairement, à cause du COVID-19 ([page produit](https://developers.facebook.com/products/official-events-api/)). Le message paraît ancien ; rien trouvé qui annonce une reprise.
- **Constaté** : sans session Facebook, le [formulaire de demande](https://www.facebook.com/help/contact/FacebookEventsPartnerInquiryForm) lié depuis cette page renvoie une 404, tout comme [l'ancienne documentation](https://developers.facebook.com/docs/events-api/).
- **Déduit** : un site pour un seul café ne correspond pas au public visé. Piste à écarter.

## Publier un post sur la page

### Ce que l'API permet

- **Documenté** : `POST /{page-id}/feed` publie un post, `POST /{page-id}/photos` une photo ([Pages API, Posts](https://developers.facebook.com/docs/pages-api/posts/)). `message` ou `link` est obligatoire, et la publication échoue si Facebook ne peut pas voir l'URL de `link` ([Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/)).
- **Documenté** : il faut un Page access token, demandé par une personne qui a la tâche `CREATE_CONTENT` sur la page, et la permission `pages_manage_posts` ([Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/)), qui dépend de `pages_read_engagement` et de `pages_show_list` ([Permissions](https://developers.facebook.com/docs/permissions/)). Le guide Posts cite aussi `pages_manage_engagement` et `pages_read_user_engagement` ; **déduit** : inutiles pour seulement publier.
- **Documenté** : un Page access token long-lived n'a pas de date d'expiration, mais peut être invalidé dans certains cas ([Long-lived tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived/)). Il faut donc prévoir une reconnexion.

### App review et business verification

- **Documenté** : le Standard Access est accordé d'office pour toutes les permissions, et limité aux personnes qui ont un rôle sur l'app. L'Advanced Access demande l'app review et la business verification ([Access Levels](https://developers.facebook.com/docs/graph-api/overview/access-levels/)).
- **Documenté** : l'app review n'est pas requise si seules des personnes ayant un rôle sur l'app l'utilisent ([App Review](https://developers.facebook.com/docs/resp-plat-initiatives/individual-processes/app-review), [Release](https://developers.facebook.com/docs/development/release/)).
- **Déduit** : si le développeur a un rôle sur l'app et la tâche `CREATE_CONTENT` sur la page, lui seul connecte la page, et le serveur publie avec ce token. L'équipe du café n'a pas besoin de compte sur l'app.

### Le piège du mode Development

- **Documenté** : les données créées par une app en mode Development, comme des posts de test, ne sont visibles que des personnes ayant un rôle sur l'app ([App Modes](https://developers.facebook.com/docs/development/build-and-test/app-modes/)). **Déduit** : il faut passer l'app en mode Live pour que les clients voient les posts.
- **Documenté** : le mode Live demande des champs comme l'icône, la catégorie, l'email de contact et l'URL des conditions d'utilisation, mais pas la business verification ([Basic Settings](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/basic-settings/)).
- **Les sources se contredisent** : l'[aperçu de la Pages API](https://developers.facebook.com/docs/pages-api/overview/) dit que toutes les permissions liées aux pages exigent l'app review une fois l'app en Live, et [App Modes](https://developers.facebook.com/docs/development/build-and-test/app-modes/) qu'une app Live ne peut demander que des permissions approuvées. Les pages Access Levels et App Review citées plus haut exemptent les apps réservées aux personnes ayant un rôle. **À vérifier** : publier avec une app Live en Standard Access, puis regarder le post sans être connecté.

## Replis sans API

### Texte prêt à copier et lien vers Facebook

- **Constaté** : `https://www.facebook.com/events/create/` existe, mais redirige vers le login sans session.
- **Constaté** : aucune documentation officielle trouvée sur un préremplissage par l'URL (nom, date, lieu). **Déduit** : ne pas compter dessus. **À vérifier** : l'écran exact qui s'ouvre quand on agit au nom de la page.
- **Documenté** : pour créer l'événement d'une page, on part de la page ([aide Facebook](https://www.facebook.com/help/116346471784004), lue par un extrait de recherche : le corps de la page ne se charge pas sans navigateur).
- **Déduit** : aucune donnée n'est envoyée à Meta, donc ni app, ni token, ni permission. L'équipe copie le titre, la date, le lieu et la description, et télécharge l'image.

### Lien de partage

- **Documenté** : le Share dialog (`https://www.facebook.com/dialog/share`) prend un `app_id`, un `href` et un `hashtag` facultatif. Aucun paramètre ne préremplit le message, et la documentation parle d'un partage sur le journal de la personne, pas sur une page ([Share Dialog](https://developers.facebook.com/docs/sharing/reference/share-dialog/)).
- **Documenté** : l'aide Facebook décrit le partage d'un lien au nom de la page en passant sur le profil de la page, puis en collant le lien ([aide Facebook](https://www.facebook.com/help/668969529866328), lue par un extrait de recherche).
- **Déduit** : il produit un post, pas un événement. Moins utile que les deux options retenues.

## Automatisation du navigateur et outils tiers

### Automatisation du navigateur : à exclure

- **Documenté** : les conditions de Facebook interdisent d'accéder à des données de ses produits ou d'en collecter par des moyens automatisés sans autorisation préalable, même en étant connecté. Elles interdisent aussi de demander ou collecter des mots de passe, et de contourner les mesures qui limitent l'accès ([Terms of Service, 3.2, points 3, 4 et 7](https://www.facebook.com/legal/terms?locale=en_US)).
- **Déduit** : le texte vise l'accès et la collecte, sans nommer la création d'un événement. Mais un script qui pilote le compte du café doit lire les écrans de Facebook, et contourne une limite d'accès voulue par Meta. Le café y risque sa page.

### Outils tiers : seulement s'ils sont partenaires

- **Documenté** : une plateforme partenaire peut publier des événements par l'Official Events API ; Meta cite Humanitix ([page produit](https://developers.facebook.com/products/official-events-api/)).
- **Indice, non confirmé** : Eventbrite propose « Add to Facebook » aux admins d'une page. Son [article d'aide](https://support.eventbrite.com/hc/en-us/articles/34863250528402-Add-your-event-to-Facebook) renvoie une 403 à nos outils ; seuls des extraits de recherche l'ont montré. **Déduit** : même disponible, l'événement serait à saisir dans un deuxième outil, avec une billetterie que le café n'utilise pas forcément.
- **Documenté** : Unipile vend la création d'événements à travers le compte Facebook connecté d'un utilisateur, et précise ne pas être partenaire de Meta ([Unipile](https://www.unipile.com/facebook-events-api/)). **Déduit** : à écarter, le risque au regard des conditions est le même que pour l'automatisation.

## Classement

L'effort et la valeur sont des estimations.

| Rang | Option | Effort | Valeur | Avis |
| --- | --- | --- | --- | --- |
| 1 | Texte prêt à copier et lien vers Facebook | Faible | Moyenne : un vrai événement, avec une saisie manuelle | À retenir, possible dès la v1 |
| 2 | Post automatique sur la page | Moyen : app Meta, connexion, token, erreurs | Moyenne : automatique, mais sans « Intéressé » ni rappels | Après la v1, si le café le veut |
| 3 | Lien de partage | Très faible | Faible | Inutile si l'option 1 existe |
| 4 | Plateforme partenaire (type Eventbrite) | Moyen, et double saisie | Faible pour ce besoin | À écarter, sauf si le café vend des billets |
| 5 | Official Events API | Fort, accès improbable | Forte | À écarter |
| Exclu | Automatisation du navigateur, outils non partenaires | Fort et fragile | Forte sur le papier | Risque pour la page |

## À vérifier avec la vraie page

1. L'écran ouvert par le lien de création quand on agit au nom de la page, sur ordinateur et sur mobile.
2. La visibilité publique d'un post publié par une app Live en Standard Access, sans app review.
3. Le rôle que le café peut donner au développeur : il doit inclure `CREATE_CONTENT`.
4. L'accueil de nouveaux partenaires par l'Official Events API, en ouvrant le formulaire avec un compte connecté. Peu utile, vu le public visé.
