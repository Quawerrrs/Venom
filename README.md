# Venom

## Travail restant

### Priorités de reprise

À reprendre tout à l’heure. Les corrections du briefing et du récap court sont prêtes à tester dans Venom.

- **Régler le micro** pour améliorer la dictée et éviter de couper le début des phrases.
- **Mettre en place les commandes personnelles** pour les actions et les applis du quotidien.
- **Créer un installateur Windows** avec un raccourci sur le Bureau et le lancement automatique de Venom à l’ouverture de la session Windows.

### Autres tâches à reprendre

1. **Fiabiliser la dictée sur le vrai micro.** Rejouer « Faisons le point », « Venom, debout » et « Ouvre la mission ». Vérifier le texte transcrit, puis l’action déclenchée. Tester aussi avec une courte pause et un bruit de fond.
2. **Tester la bascule Bureau → Travail de bout en bout.** Vérifier l’activation du micro, la transition de l’orb, l’ouverture du morceau Spotify et le briefing Majordome. Contrôler que le nombre de nouveaux mails sur sept heures est annoncé correctement avec Gmail connecté.
3. **Vérifier les actions Windows en situation réelle.** Tester le morceau suivant et la pause avec Spotify en cours de lecture, l’ouverture d’une appli récente et le lancement d’une mission liée au planning du jour.
4. **Rendre les demandes vocales plus souples.** Couvrir davantage de formulations de recherche, d’ajout et de déplacement de créneau. Si plusieurs entrées correspondent, demander laquelle.
5. **Ajouter une confirmation avant les actions sensibles si elles sont intégrées au chat.** Présenter l’entrée à supprimer ou le brouillon et son destinataire, puis attendre un accord explicite. Gmail fonctionne actuellement en lecture seule.
6. **Documenter l’installation sur un autre PC.** Préciser comment installer Whisper, Piper et Supertonic. Le dossier local `.voice` est exclu du dépôt.

Application Electron locale pour :

- discuter avec une API compatible OpenAI ou Ollama ;
- ouvrir des adresses web, fichiers et dossiers ;
- lancer des commandes Windows ;
- enregistrer des profils d'automatisation ;
- créer des commandes qui ouvrent plusieurs applications et les placent selon l'orientation de l'écran choisi.

## Demarrage

```powershell
npm install
npm start
```

## Configuration IA

Ouvre l'onglet **Réglages** pour renseigner :

- une URL compatible OpenAI, par exemple `http://localhost:11434/v1/chat/completions` pour Ollama ;
- le nom du modèle ;
- une clé API si le fournisseur en demande une ;
- les instructions système.

Avec Ollama, le modèle local recommandé par défaut est `qwen3:8b`. Installe-le avant de démarrer l'application avec :

```powershell
ollama pull qwen3:8b
```

Il demande davantage de mémoire que `llama3.2`; sur une carte graphique avec 8 Go de VRAM, les performances dépendent du contexte et des autres applications ouvertes.
Avec Qwen3 8B dans Ollama local, l'application privilégie des réponses rapides pour les questions simples et active la réflexion avancée pour les demandes comme « analyse en détail » ou « étape par étape ».

Les réglages, profils et commandes sont enregistrés dans le dossier de données utilisateur Electron.

Dans **Commandes**, filtre la liste des applications détectées (y compris les applications Microsoft Store), sélectionne-en une pour chaque fenêtre, choisis l'écran et le placement, puis enregistre la commande. Les écrans paysage proposent gauche/droite; les écrans portrait proposent haut/bas. Le placement aligne les bords visibles des fenêtres selon DWM; le plein écran utilise la maximisation native de Windows. Le bouton **Lancer** ouvre les applications et positionne leurs fenêtres sur l'écran choisi.

Dans le chat, demande à Venom « Quelles commandes ai-je enregistrées ? » pour voir chaque nom et les applications ouvertes. Pour lancer une commande, demande explicitement, par exemple « Lance ma commande Travail ». Venom ne peut choisir que parmi les commandes sauvegardées; il ne peut pas exécuter de commande système libre. Le lancement est activé uniquement avec un fournisseur local (localhost) et un modèle qui prend en charge les appels d'outils, comme Qwen3 avec Ollama.

Avec un fournisseur local, le chat peut aussi chercher sur Internet avec DuckDuckGo pour répondre aux questions d'actualité ou aux demandes explicites de recherche. Seuls les mots-clés nécessaires à la question en cours sont envoyés au moteur de recherche; l'historique du chat n'est pas transmis. Les recherches sont limitées à deux par message, et les URL citées par l'IA peuvent être ouvertes en cliquant dessus. Les résultats externes peuvent être incomplets ou incorrects; vérifie les sources importantes.

### Accès Gmail en lecture seule

Pour autoriser le chat à chercher dans Gmail :

1. Dans la [Google Cloud Console](https://console.cloud.google.com/), crée un projet et active **Gmail API**.
2. Configure l'écran de consentement OAuth. Pour un usage personnel en mode test, ajoute ton adresse Google comme utilisateur test.
3. Crée un identifiant OAuth de type **Application de bureau**. Copie le **client ID** et le **client secret** affichés par Google.
4. Dans **Réglages**, colle le client ID dans **Identifiant client OAuth Gmail**, puis saisis le client secret dans **Secret client OAuth Gmail** et clique **Connecter Gmail**. Le secret est chiffré localement et le champ est vidé après la tentative de connexion.
5. Accepte la permission de lecture seule dans la fenêtre Google.
6. Dans le chat, demande par exemple « Résume mes cinq derniers mails » ou « Cherche les mails de [expéditeur] sur [sujet] ».

L'application demande uniquement la portée `gmail.readonly`, utilise OAuth avec PKCE et chiffre le jeton localement avec le stockage sécurisé d'Electron. Le chat ne reçoit que cinq messages au maximum par recherche, avec leurs en-têtes et un court extrait; les pièces jointes ne sont pas lues. L'outil Gmail est désactivé si le fournisseur IA n'est pas local (Ollama), afin que le contenu des mails ne soit pas envoyé à un service IA distant. L'application ne peut ni envoyer ni supprimer des messages.

En mode test OAuth, seuls les utilisateurs ajoutés comme testeurs peuvent autoriser l'application. Google peut afficher un avertissement si l'application n'est pas vérifiée; vérifie que le nom de l'application affiché est bien le tien avant d'accepter. Les jetons de test peuvent expirer, auquel cas il suffit de reconnecter Gmail dans les réglages.

## Architecture

- `src/main.js` initialise Electron, gère les fichiers locaux et les intégrations du bureau.
- `src/main/chat-service.js` orchestre les échanges IA et les outils autorisés. Ses dépendances sont injectées depuis le processus principal, ce qui permet de le tester sans démarrer Electron.
- `src/preload.js` expose au renderer une API IPC limitée; l'interface et ses styles résident dans `src/renderer/`. `src/renderer/orb.js` dessine la sphère animée en WebGL et conserve un rendu CSS de secours.

Lance les tests automatisés avec `npm test`.
