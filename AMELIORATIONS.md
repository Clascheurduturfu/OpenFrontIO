# Améliorations — OpenFrontIO Private Ops (`v0.1.2-ops`)

Liste complète des ajouts et modifications apportés sur ce fork pour jouer en **Private Room** entre potes sur **`https://openfront.xinolab.fr`**.

---

## 1. Nouveaux missiles & lanceur tactique

| Élément | Coût | Vitesse / Rayon | Détails & mécanique |
| --- | --- | --- | --- |
| **Tactical Launcher** *(bâtiment)* | `350 000` or | Portée de vision : `25` | Nouveau lance-missiles dédié aux frappes tactiques (séparé du Missile Silo nucléaire classique). Rechargement court. |
| **Cruise Missile** | `150 000` or | Vitesse `18` · Rayon `6–12` | Frappe chirurgicale rapide, **sans retombées radioactives** (pas de fallout), idéal pour détruire des bâtiments précis. |
| **EMP Missile** | `300 000` or | Vitesse `14` · Rayon `45` | Impulsion électromagnétique : **désactive tous les bâtiments ennemis** (SAM, silos, radars EW, aéroports…) pendant **25 s** et **fait crasher instantanément les drones de reco** dans la zone. |
| **Bunker Buster** | `250 000` or | Vitesse `13` · Frappe ciblée | Missile perce-bunker conçu pour **pulvériser les Tranchées et Defense Posts** ennemis et ouvrir des brèches dans un front fortifié. |

---

## 2. Aviation : commerce aérien & supériorité aérienne

| Élément | Coût | Stats clés | Détails & mécanique |
| --- | --- | --- | --- |
| **Airport** *(bâtiment)* | `150 000` or *(évolutif, max `1 200 000`)* | Vision `42` | Génère automatiquement des **Cargo Planes** vers les aéroports amis/alliés et permet de déployer des **Fighter Jets**. |
| **Cargo Plane** *(auto)* | Gratuit *(spawn auto)* | Vitesse `2` · Vision `20` | Échange commercial **aérien** (survole la terre comme la mer, contrairement aux Trade Ships). Rapporte `45 000 + 85 × distance` or à l'arrivée (multiplié par le bonus d'or). Peut être intercepté par les chasseurs ennemis. |
| **Fighter Jet** | `200 000` or *(évolutif, max `800 000`)* | Vitesse `3` · Patrouille `85` · Tir `95` · Dégâts `180` · Vision `38` | Avion de combat patrouillant autour de sa zone (repositionnable comme un Warship). **Intercepte et abat** les **Cargo Planes**, **Recon Drones**, **Spy Balloons** et **Fighter Jets** ennemis. |

---

## 3. Guerre de tranchées

| Élément | Coût | Stats clés | Détails & mécanique |
| --- | --- | --- | --- |
| **Trench** *(bâtiment)* | `20 000` or *(`+15 000` par tranchée, max `100 000`)* | Rayon défensif `14` · Vision `20` | Ligne de front serrée (espacement plus court que les Defense Posts). Donne un **bonus défensif ×7** et **ralentit l'avancée ennemie ×4,5** dans sa zone. Contre direct : **Bunker Buster**. |

---

## 4. Brouillard de guerre (Fog of War), Renseignement & Contre-espionnage

### Mode **Fog of War** (option Private Room & Solo)
- Activable dans les réglages du lobby (**Fog of War** toggle, supporté dans les presets de lobby).
- En jeu (après la phase de spawn), le territoire et les unités ennemies hors de portée de vision sont masqués par un **shader WebGL2 de brouillard de guerre**.
- Tes territoires, alliés, bâtiments et unités de reco révèlent la carte selon leur **rayon de vision** :
  - **Satellite** : `135` · **Spy Balloon** : `68` · **EW Station** : `55` · **Recon Drone** : `48` · **SAM** : `45` · **Airport / Spy** : `42` · **Fighter Jet** : `38` · **Warship** : `32` · **Autres bâtiments** : `25` · **Trench / Cargo Plane** : `20`.

### Unités de reco & espionnage

| Élément | Coût | Durée / Vitesse / Vision | Détails & mécanique |
| --- | --- | --- | --- |
| **Recon Drone** | `60 000` or | Durée `60 s` · Vitesse `3` · Vision `48` | Drone de reconnaissance rapide qui survole une zone cible pour révéler le terrain ennemi. Vulnérable aux **SAM**, **Fighter Jets**, **EMP**, et **piratable par une EW Station**. |
| **Spy Balloon** | `40 000` or | Durée `120 s` · Vitesse `1` · Vision `68` | Ballon-espion haute altitude pas cher, lent mais à très grande vision et longue endurance. **Immunisé au piratage EW**, mais abattable par les **Fighter Jets** / **SAM**. |
| **Satellite** | `500 000` or | Durée `45 s` · Vitesse `4` · Vision `135` | Balayage orbital massif dévoilant une énorme zone de la carte. **Brouillable localement** par les **EW Stations** ennemies. |
| **Spy** | `120 000` or | Durée `45 s` · Vision `42` | Agent furtif infiltré en territoire ennemi : **invisible** sans détection, révèle la zone autour de lui et **vole `18 000` or toutes les 5 s** tant qu'il n'est pas repéré. |
| **EW Station** *(Electronic Warfare)* | `300 000` or *(évolutif, max `1 200 000`)* | Portée `55` *(+bonus par niveau)* · Vision `55` | Station de guerre électronique multi-rôles : <br>1. **Pirate les Recon Drones ennemis** après **2 s** dans son rayon (en prend le contrôle et les redirige vers l'ennemi !).<br>2. **Brouille les Satellites ennemis** dans sa zone (maintient le brouillard de guerre sous la bulle de brouillage).<br>3. **Détecte et neutralise les Spies ennemis** dans un rayon de `55`. |

---

## 5. Interface, Graphismes & Moteur

- **Menu de construction & stats** : intégration de toutes les nouvelles unités/bâtiments dans le `BuildMenu`, le `PlayerStatsTable`, les événements (`EventsDisplay`) et le `ScenarioEditor`.
- **Icônes & Atlas étendus** : 12 nouvelles icônes SVG blanches, `icon-atlas.png` étendu (10 colonnes) et `unit-atlas.png` étendu (21 colonnes).
- **Moteur déterministe & Snapshots** : les 10 nouvelles exécutions sont enregistrées dans `ExecutionRegistry` avec sérialisation/restauration complète (Zod snapshots + `PackedUnitUpdates` incluant `empDisabledUntil`).
- **Tests unitaires** : suite dédiée dans `tests/ModernWarfareOps.test.ts` (10 tests couvrant chaque mécanique + cycle snapshot/restore) et tests de reachability self-hosted dans `tests/client/ServerList.test.ts`.
- **Interface nettoyée** : suppression des bannières/widgets Steam (`PlayPage`, `Footer`, `WinModal`) et affichage clair de la version du mod (`v0.1.1-ops` sous le logo + badge `OPS v0.1.1` en partie).

---

## 6. Hébergement Self-Hosted & Auto-Deploy (`4ocpu`)

- **Serveur configurable** : ports `MASTER_PORT` et `WORKER_PORT_BASE` configurables par variables d'environnement (`Master.ts`, `ServerEnv.ts`).
- **Fix mode self-hosted ("offline")** : en environnement `dev` servi par le propre serveur de jeu, `ServerList.ts` sonde `/api/health` en même origine au lieu de `api.<domaine>/cluster.json`, débloquant la création/jonction de Private Rooms sans dépendre de l'API Cloudflare officielle.
- **Endpoint interne d'activité** : `/internal/active_clients` (strictement limité à `127.0.0.1` sur le Worker) remontant le nombre réel de joueurs connectés en lobby/partie.
- **Déploiement automatique intelligent (Option B)** : timer systemd sur `4ocpu` qui vérifie `origin/main` toutes les 30 s, attend que `activeClients == 0` pour ne **jamais couper une partie en cours**, puis pull, build (`vite build` + `buildAssetHashes`) et redémarre proprement `openfront.service`.

---

## 7. Profils partagés sans mot de passe & Custom Lobbies sur l'accueil (`v0.1.2-ops`)

- **Profils simplifiés (`SELF_HOSTED_MODE=1`)** : remplace l'ancien système de compte OAuth/mot de passe par un sélecteur de profil ultra simple directement dans la barre du haut (`NavAccountMenu`) :
  - **Création & sélection en 1 clic** sans mot de passe (`POST /api/profiles`, stockage persistant hors repo dans `~/.openfront-profiles.json`).
  - **Synchro pseudo + niveau** : ton pseudo et ton niveau suivent ton profil sur n'importe quel navigateur/appareil, avec renommage direct depuis l'input ou le menu profil.
  - **XP & badge de niveau** : chaque partie (multi sur le serveur via `GameServer.archiveGame`, ou solo) rapporte de l'XP (`40` base + bonus durée + `+100` victoire) et affiche ton `<level-badge>` dans les lobbies et en jeu.
- **Custom Lobbies directement sur l'écran principal** :
  - Chaque lobby créé via **Create Lobby** apparaît automatiquement sur les cartes de la page d'accueil (avec badge `CUSTOM` et `OPEN · HOST`, sans aucun timer d'auto-start imposé).
  - Le créateur garde le contrôle total en direct (**modifier carte, mode, bots, Fog of War, triches… même une fois listé**) et lance la partie **uniquement quand il clique sur Start**.
  - Un bouton permet toujours de repasser le lobby en **Private** (lien uniquement) si besoin, et un lobby custom abandonné par son hôte disparaît aussitôt de l'accueil.

