# Compta

Petite application de suivi de finances personnelles : comptes, opérations, abonnements, graphiques de gains et pertes.

- 100 % statique (HTML/CSS/JS), hébergée gratuitement par **GitHub Pages**.
- Connexion par email + mot de passe (Supabase Auth).
- Données synchronisées entre appareils via **Supabase** (table `vaults`, Row Level Security : chacun ne voit que sa ligne).
- **Chiffrement de bout en bout** : les données sont chiffrées dans le navigateur (AES-256-GCM, clé dérivée du mot de passe par PBKDF2) avant l'envoi ; le serveur ne stocke que du texte illisible.
- Export / import d'un fichier chiffré en guise de sauvegarde.

## Placements, prévisions et alertes (décembre 2026)

- **Placements** : suivi du Bitcoin (cours CoinGecko en direct, prix moyen d'achat, gain ou perte si tu vendais, simulateur). Un achat lié à un compte en retire le montant.
- **Prévu** : rentrées et dépenses attendues (montant minimum / maximum), utilisées par la **trésorerie prévue** sur 6 mois et l'**autonomie**.
- **Alertes** dans le tableau de bord (découvert, prélèvements, prévisions, doublons, dépenses inhabituelles, budgets, Bitcoin…), calculées par `alerts.js`, le même module que le robot Telegram.

### Alertes Telegram (GitHub Actions)

1. Exécuter `supabase-alertes.sql` une fois dans Supabase › SQL Editor.
2. Dans l'appli : Réglages › Alertes Telegram › Activer, puis copier la clé.
3. Créer les secrets GitHub (Settings › Secrets and variables › Actions) : `ALERT_KEY`, `TELEGRAM_BOT_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` (et `TELEGRAM_CHAT_ID` pour un autre groupe).
4. Actions › Alertes Telegram › Run workflow › mode `test`.

L'appli envoie un résumé **chiffré** (AES-256-GCM, clé `ALERT_KEY`) dans la table `alert_digests` ; le robot (`scripts/alertes.mjs`) le déchiffre, calcule les alertes et les envoie chaque matin (8 h 39 l'hiver, 9 h 39 l'été) ; la variation du Bitcoin est vérifiée 3 fois par jour. Une même alerte n'est pas renvoyée en boucle (table `alert_state`).
⚠ Les messages sont lisibles par tous les membres du groupe Telegram. GitHub suspend les tâches planifiées d'un dépôt sans activité pendant 60 jours : relancer le workflow à la main si besoin.

### Bot qui répond dans le groupe Telegram

`supabase/functions/telegram-bot` (Supabase Edge Function, webhook Telegram) répond aux commandes `/treso`, `/bitcoin`, `/prevu`, `/abos`, `/alertes`, `/commandes` et aux mentions du bot (« @AlertesComptaTresorerie_bot recap »), uniquement dans le groupe Alertes Compta. `index.ts` = `alerts.js` + `bot.ts` (régénérer après une modification d'`alerts.js`). Secrets Supabase : `TELEGRAM_BOT_TOKEN`, `ALERT_KEY`. Vérification JWT désactivée (Telegram s'authentifie par un en-tête secret dérivé du jeton). Installation : ouvrir une fois `https://tzubjxfswhqnlswvxwke.supabase.co/functions/v1/telegram-bot?setup=1`.
