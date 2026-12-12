# Compta

Petite application de suivi de finances personnelles : comptes, opérations, abonnements, graphiques de gains et pertes.

- 100 % statique (HTML/CSS/JS), hébergée gratuitement par **GitHub Pages**.
- Connexion par identifiant + mot de passe ; les données sont **chiffrées (AES-256-GCM, clé dérivée PBKDF2)** et stockées uniquement dans le navigateur (`localStorage`). Aucune donnée n'est envoyée sur GitHub.
- Export / import d'un fichier chiffré pour sauvegarder ou changer d'appareil.
