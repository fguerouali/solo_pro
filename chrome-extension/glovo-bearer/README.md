# Extension Chrome — jeton Glovo

Cette extension lit le jeton Bearer de **ta** session Glovo Partner, uniquement quand `https://portal.glovoapp.com` appelle l’API restaurant. Le jeton reste dans Chrome. Il est recopié dans l’onglet Solo Pro ouvert sur ce même navigateur.

## Installation

1. Ouvre `chrome://extensions`.
2. Active le mode développeur.
3. Clique sur **Charger l’extension non empaquetée**.
4. Choisis le dossier `chrome-extension/glovo-bearer`.
5. Ouvre `https://portal.glovoapp.com` et connecte-toi.
6. Ouvre Solo Pro dans le même Chrome. L’extension colle le jeton dans le champ Bearer et l’enregistre dans ce navigateur, comme le bouton « Enregistrer localement ».

Le jeton expire après quelques heures. Tant que le portail reste ouvert et renouvelle sa session, l’extension remplace le jeton automatiquement.

L’icône de l’extension affiche si un jeton a été récupéré. Le jeton complet n’est pas affiché : le bouton **Copier le jeton** le place dans le presse-papiers.
