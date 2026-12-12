# Compta

Petite application de suivi de finances personnelles : comptes, opérations, abonnements, graphiques de gains et pertes.

- 100 % statique (HTML/CSS/JS), hébergée gratuitement par **GitHub Pages**.
- Connexion par email + mot de passe (Supabase Auth).
- Données synchronisées entre appareils via **Supabase** (table `vaults`, Row Level Security : chacun ne voit que sa ligne).
- **Chiffrement de bout en bout** : les données sont chiffrées dans le navigateur (AES-256-GCM, clé dérivée du mot de passe par PBKDF2) avant l'envoi ; le serveur ne stocke que du texte illisible.
- Export / import d'un fichier chiffré en guise de sauvegarde.
