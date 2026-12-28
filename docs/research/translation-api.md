# API de traduction pour préremplir l'anglais

Recherche du 2026-12-28 pour le ticket [#9](https://github.com/Arcades2/cafe-de-toulouse/issues/9). Rien n'a été testé : aucun compte n'a été créé, aucun texte n'a été traduit. Chaque fait porte sa source ; ce qui est déduit est marqué **Inférence**.

## Réponse

**Recommandation : Azure Translator, tier gratuit F0, avec le modèle NMT par défaut.** Le quota est de 2 millions de caractères par mois, il n'expire pas, il se bloque au lieu de facturer, et le texte n'est pas conservé. Un simple `fetch` depuis une server function suffit.

**Fallback : un petit appel LLM, Claude Haiku 5.5**, si un essai sur de vrais textes montre que la NMT traduit mal les plats ou les noms d'événements. Coût estimé : moins de 0,10 $ par mois, mais il faut acheter au moins 5 $ de crédits, qui expirent au bout d'un an.

**Quand l'API échoue**, le back office laisse le champ anglais tel quel, affiche un toast et permet d'enregistrer. Pas de bascule automatique vers un second fournisseur : la saisie manuelle est déjà un fallback.

## Volume estimé

**Inférence**, à partir d'hypothèses à confirmer avec le café :

| Texte | Hypothèse | Caractères par mois |
| --- | --- | --- |
| Événements | 15 par mois, titre et description de 550 caractères | 8 000 |
| Textes des pages | quelques retouches | 3 000 |
| Plats (option) | 4 par jour, 26 jours, 60 caractères | 6 000 |
| Marge | chaque texte traduit deux fois | × 2 |
| **Total** | | **environ 35 000** |

S'ajoute la saisie initiale des pages, environ 20 000 caractères, une seule fois. Même à 100 000 caractères par mois, on utilise 5 % du quota d'Azure et 20 % de celui de Google.

## Comparaison

| | Gratuit | Permanent ? | Carte bancaire | Au-delà du quota |
| --- | --- | --- | --- | --- |
| **Azure Translator F0** | 2 M caractères/mois | oui | oui | erreur 403, pas de facturation |
| **Google Cloud Translation** | 500 000 caractères/mois | oui, crédit mensuel | compte de facturation obligatoire | facturé 20 $/M, sauf quota abaissé |
| **DeepL API Developer** | 1 M caractères **au total** | non, ne se recharge pas | non, selon DeepL | bloqué, passage au plan Growth |
| **Amazon Translate** | 2 M caractères/mois | non, 12 mois | pas toujours | 15 $/M |
| **LibreTranslate self-hosted** | illimité | oui | non | sans objet, mais un service à héberger |
| **Claude Haiku 5.5** | aucun | sans objet | oui | crédits épuisés : l'API refuse |
| **Gemini Flash-Lite** | oui, mais inutilisable ici (EEE) | sans objet | paid tier nécessaire | clés bloquées à 0 $ en Prepay |
| **Mistral** | pas d'usage API en Free mode | sans objet | crédits prépayés | erreur 402 |

### Azure Translator

- F0 : « 2 million characters of any combination of standard translation and custom translation training free per month » ([pricing](https://azure.microsoft.com/en-us/pricing/details/translator/)).
- Le tier gratuit a les mêmes fonctions que les tiers payants et « doesn't expire » ; une seule ressource gratuite par subscription ([création de la ressource](https://learn.microsoft.com/en-us/azure/ai-services/translator/how-to/create-translator-resource)).
- Quota épuisé : erreur `403001`, « the subscription has exceeded its free quota » ([codes d'erreur](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/status-response-codes)). Le tier payant S1 coûte 10 $/M en France Central ([Azure Retail Prices API](https://prices.azure.com/api/retail/prices?$filter=productName%20eq%20%27Translator%20Text%27%20and%20armRegionName%20eq%20%27francecentral%27)).
- L'inscription demande une carte non prépayée et un téléphone. Après 30 jours, il faut passer en pay-as-you-go, sinon le compte est désactivé ; Translator reste dans les services toujours gratuits ([compte Azure](https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account)). **C'est le piège à ne pas oublier.**
- Données : la traduction de texte « doesn't store customer data » ([data, privacy and security](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/translator/data-privacy-security)).
- Usage commercial : aucune restriction propre à F0 trouvée dans les pages citées. **Inférence** : il est permis ; les conditions générales d'Azure n'ont pas été relues.
- Noms à garder en français : `<span translate="no">` ou `class="notranslate"`, avec `textType: "html"` ([prevent translation](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/how-to/prevent-translation)). Une traduction imposée passe par le dynamic dictionary, sûr seulement pour les noms propres et les noms de produits ([dynamic dictionary](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/how-to/use-dynamic-dictionary)). Aucun paramètre de contexte libre dans la référence de l'API.
- L'API propose aussi des LLM avec ton et exemples de référence, mais ils demandent une ressource Foundry ([API 2026-06-06](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/2026-06-06/translate-api)). Inutile ici.
- Anglais : un seul code cible, `en`, sans variante britannique ([langues](https://learn.microsoft.com/en-us/azure/ai-services/translator/language-support)).

### Google Cloud Translation

- Les 500 000 premiers caractères NMT de chaque mois sont gratuits, sous forme d'un crédit de 10 $ ; ensuite 20 $/M ([pricing](https://cloud.google.com/translate/pricing)).
- « You must enable billing to use Cloud Translation » ([setup](https://docs.cloud.google.com/translate/docs/setup)).
- On peut abaisser le quota quotidien pour maîtriser le coût ; au-delà, l'API renvoie une erreur `403` ([quotas](https://docs.cloud.google.com/translate/quotas)). **Inférence** : un plafond de 16 000 caractères par jour garantit de rester gratuit.
- Google n'utilise pas le contenu envoyé pour entraîner ses modèles ([data usage](https://docs.cloud.google.com/translate/data-usage)).
- L'édition Basic accepte une API key en query parameter ([translate v2](https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate)). Les glossaries relèvent de l'édition Advanced, avec un fichier dans Cloud Storage et Application Default Credentials ([glossary](https://docs.cloud.google.com/translate/docs/advanced/glossary)).
- C'est l'équivalent le plus proche d'Azure, si l'inscription chez Azure bloque.

### DeepL

- L'ancien plan API Free (500 000 caractères par mois) ne peut plus être souscrit. Le plan Developer qui le remplace donne 1 000 000 de caractères au total, sans recharge ; ensuite il faut passer au plan Growth ([API plans](https://support.deepl.com/hc/en-us/articles/360021200939-DeepL-API-plans), page lue seulement par extraits de recherche). **Inférence** : à 35 000 caractères par mois, cela dure un peu plus de deux ans.
- Growth : 26 $ par mois en facturation annuelle, puis 27,50 $/M au-delà du volume inclus ([pricing](https://www.deepl.com/en/pro#api), par extraits de recherche également).
- « Start free, no credit card required » ([developers](https://www.deepl.com/en/developers)). Mais la privacy policy décrit encore la collecte de données de paiement pour l'ancien API Free ([privacy](https://www.deepl.com/en/privacy), section 13).
- Conditions du plan Developer ([terms](https://www.deepl.com/en/pro-license), août 2026) : DeepL peut conserver les contenus sans limite de durée (3.3.2), peut arrêter l'offre à tout moment (3.3.3), et **interdit d'y traiter des données personnelles** (8.3.11).
- **Inférence** : une description d'événement qui nomme un musicien contient une donnée personnelle. Le plan Developer ne convient donc pas aux événements.
- Point fort : le paramètre `context` influence la traduction sans être facturé, et l'API gère les glossaries ([translate](https://developers.deepl.com/api-reference/translate)).

### Amazon Translate

- 2 M de caractères par mois pendant 12 mois, puis 15 $/M ([pricing](https://aws.amazon.com/translate/pricing/)). Les nouveaux comptes ont un Free plan à crédits, limité à 6 mois, après quoi le compte est suspendu ([Free Tier FAQ](https://aws.amazon.com/free/free-tier-faqs/)). La façon dont les deux se combinent pour Translate n'est pas claire.
- Les textes peuvent servir à améliorer le service, sauf opt-out ([FAQ](https://aws.amazon.com/translate/faqs/)).
- Custom terminology disponible, sans garantie d'application ([doc](https://docs.aws.amazon.com/translate/latest/dg/how-custom-terminology.html)).
- Écarté : gratuité temporaire et réglages de données moins favorables, sans avantage en face.

### LibreTranslate self-hosted

- Licence AGPL-3.0, moteur Argos Translate ([dépôt](https://github.com/LibreTranslate/LibreTranslate)). Installation par pip ou Docker, `--load-only` limite les langues chargées ([installation](https://docs.libretranslate.com/guides/installation/)).
- Les textes ne quittent pas notre serveur. La version hébergée coûte 29 $ par mois ([portal](https://portal.libretranslate.com/)).
- Ni besoins en RAM ni mesure de qualité trouvés dans les pages lues.
- Écarté : un service de plus à héberger et à mettre à jour, contre la simplicité demandée sur la carte.

### LLM

**Claude Haiku 5.5** (ce document a été rédigé par un modèle Claude : à garder en tête pour ce choix)

- 0,10 $/M tokens en entrée et 0,50 $/M en sortie. Pas de free tier, achat minimum de 5 $ ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)).
- Les crédits expirent un an après l'achat ; sans auto-reload, l'API s'arrête quand ils sont épuisés ([paiement](https://support.claude.com/en/articles/8977456-how-do-i-pay-for-my-claude-api-usage)).
- Pas d'entraînement sur les contenus ([commercial terms](https://www.anthropic.com/legal/commercial-terms)) ; suppression sous 30 jours, sauf exceptions ([rétention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)).
- Le contexte, le vocabulaire et les noms à garder s'écrivent dans le prompt. Les structured outputs renvoient un JSON conforme à un schéma ([doc](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)).
- Le modèle ne sera pas retiré avant le 7 octobre 2027 ([Haiku 5.5](https://platform.claude.com/docs/en/models/haiku-5-5/overview)). **Inférence** : il faudra changer d'identifiant de modèle de temps en temps, ce que la NMT n'impose pas.
- **Inférence** sur le coût : 100 000 caractères par mois en 100 appels, soit environ 130 000 tokens en entrée et 100 000 en sortie, thinking compris, donnent environ 0,06 $.

**Autres fournisseurs**

- Gemini 2.5 Flash-Lite : 0,10 $ et 0,40 $/M tokens en paid tier ([pricing](https://aistudio.google.com/docs/pricing)). Le free tier utilise les contenus pour améliorer les produits, et les conditions imposent les Paid Services pour des utilisateurs dans l'Espace économique européen ([terms](https://aistudio.google.com/docs/terms)). Achat minimum habituel de 5 $ en Prepay ([billing](https://aistudio.google.com/docs/billing)).
- Mistral 5 Nano : 0,105 $ et 0,30 $/M tokens ([pricing](https://docs.mistral.ai/inference/pricing)). Le Free mode n'inclut pas l'API, erreur 402 ([tiers](https://docs.mistral.ai/admin/user-management-finops/tier)). L'entraînement sur les données de l'API se désactive dans l'Admin panel ([aide](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training)).
- **Inférence** : à ce volume, le prix ne départage pas les trois.

## Qualité du français vers l'anglais

Aucune mesure trouvée ne compare ces services sur du français vers l'anglais, encore moins sur des menus.

- WMT25 : Gemini 2.5 Pro est dans le meilleur groupe pour 14 des 16 paires évaluées par des humains ; les services de traduction en ligne y sont anonymisés ([findings 2025](https://aclanthology.org/2025.wmt-1.22.pdf)). WMT26 : les trois meilleurs systèmes sont construits sur Gemini ([findings 2026](https://aclanthology.org/2026.wmt-main.48.pdf)). Le français n'apparaît dans aucun des classements par paire de langues de ces deux articles, seulement dans une test suite annexe de WMT25. Les gros LLM testés ne sont pas les petits modèles envisagés ici.
- Claude Haiku 5.5 obtient en français 97,7 % de son score anglais sur Global-MMLU ([multilingual support](https://platform.claude.com/docs/en/build-with-claude/multilingual-support)). Ce test mesure des connaissances, pas la traduction.
- **Inférence** : pour des textes courts et courants, toutes ces options donnent un brouillon utile. Un LLM devrait mieux traiter les plats et les titres, car il reçoit du contexte. Comme une personne relit tout, l'écart ne justifie pas de commencer par l'option payante.

**Essai conseillé avant de figer le choix** : une vingtaine de vrais textes (titres, descriptions, plats), traduits par Azure puis relus. Si plus d'un quart demande une réécriture, passer au LLM. Ce seuil est une proposition.

## Dans le back office

Ce qui suit est une proposition, pas un fait documenté.

- Un bouton « Préremplir l'anglais » appelle une server function réservée aux utilisateurs connectés. Pas de traduction à chaque frappe ni à l'enregistrement.
- Une seule fonction, `translateToEnglish(texts)`, cache le fournisseur : en changer ne touche qu'un fichier. La clé reste côté serveur, lue par `env`.
- Le bouton ne remplace jamais un anglais déjà saisi sans confirmation.
- Le titre d'un événement a une case « garder le titre en français » : le titre est alors copié, sans appel à l'API. C'est plus fiable que tout glossary.
- Le texte français est échappé avant d'être envoyé avec `textType: "html"`, et décodé au retour.
- L'anglais prérempli est signalé « à relire » jusqu'à son enregistrement.

### Quand l'API échoue

| Cas | Comportement |
| --- | --- |
| Timeout (environ 5 s), réseau, `5xx`, `429` | un seul nouvel essai, puis toast « Traduction indisponible, saisissez l'anglais à la main » |
| `403001` (quota épuisé) | pas de nouvel essai, même toast |
| `401` (clé invalide, compte désactivé) | même toast, et log de niveau `error` : quelqu'un doit agir |

Dans tous les cas, les textes saisis restent dans le formulaire et l'enregistrement reste possible. Si l'anglais est vide à la publication, le site public affiche le français (à confirmer). Les logs portent le code d'erreur, jamais le texte (`docs/conventions/logging.md`). L'API est simulée dans `src/mocks/apis.ts` (`docs/conventions/mocks.md`).

## Reste à vérifier

- La qualité réelle, par l'essai ci-dessus.
- Le passage en pay-as-you-go chez Azure : le parcours exact et l'absence de frais, une fois inscrit.
- Les plans DeepL, directement sur leurs pages : l'aide de DeepL refuse la lecture automatique.
- Le volume, avec le café.
