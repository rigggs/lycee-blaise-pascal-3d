# Carte 3D du Lycée Blaise Pascal (Colmar)

Carte 3D jouable du lycée (74 rue du Logelbach, Colmar), en style cartoon façon **Blastouf** (Three.js r128).
Elle est pensée pour être **reprise dans un autre jeu**. La carte est un module indépendant, et le jeu de démo (`index.html`) n'est qu'un exemple d'utilisation.

![Aperçu : halls à casiers, salle d'examens, couloir jaune, bâtiment informatique](apercu.png)

## Fichiers

| Fichier | Rôle |
|---|---|
| `lycee-map.js` | **Le module carte** : construit toute la scène 3D à partir de `lycee.json`, plus les collisions, la mini-carte et les zones. |
| `lycee.json` | Les données du plan, en mètres (bâtiments, rues, Muhlbach, parkings, pelouses, arbres…). |
| `index.html` | Jeu de démo : personnage, caméra 3e personne, clavier, souris et tactile, mini-carte. |
| `three.min.js` | Three.js r128, utilisé en secours si le CDN ne répond pas (même version que Blastouf). |
| `lycee-blaise-pascal.glb` | La carte exportée en **GLB** (~22 Mo, optimisé), pour Blender, Unity, Godot… (sans contours encre). |
| `tools/` | Scripts pour régénérer les données et le GLB. |

Pour tester en local, servez le dossier en HTTP (le `fetch` de `lycee.json` ne marche pas en `file://`) :

```bash
python3 -m http.server 8765
```

Ouvrez ensuite http://localhost:8765/

## Utiliser la carte dans un autre jeu

```html
<script src="three.min.js"></script>
<script src="lycee-map.js"></script>
<script>
fetch('lycee.json').then(r => r.json()).then(data => {
  const map = LyceeMap.build(THREE, scene, data, { outlines: true, shadows: true });
  // map.spawn = { x, y, face }  point de départ conseillé (milieu de la cour)
  // à chaque frame :
  //   map.update(dt, t, camera, player)        anime l'eau, les drapeaux, cache les arbres trop près de la caméra
  //   P.z = Math.max(P.z, map.floorAt(P.x, P.y, P.z))   hauteur du sol : 0 dehors, dalles et marches dans la barre
  //   LyceeMap.collide(map.colliders, P, 0.4, P.z)      repousse P = {x, y} hors des murs (ceux de l'étage où est P.z)
  //   map.zoneAt(x, y, z)                      "Cour du lycée", "Salle 206 · 2e étage", "Route d'Ingersheim"…
  //   map.drawMinimap(ctx, size, x, y, heading, radius)
});
</script>
```

Ce que renvoie `build` :
- `group` : un `THREE.Group` qui contient toute la carte.
- `colliders` : `{ polys, circles, segs }`, des collisions 2D. Un `seg` peut avoir 6 valeurs `[x1, y1, x2, y2, z0, z1]` : il ne bloque alors que si la hauteur du joueur est dans `[z0, z1]` (murs d'un seul étage). Les `polys` et `circles` (bâtiments pleins, arbres, poteaux) ne comptent qu'au niveau du sol.
- `floorAt(x, y, z)` : la hauteur du sol sous le joueur. Elle renvoie la plus haute surface sous `z + 0,55 m` (dalles des étages, marches, paliers), ce qui permet de monter les marches en marchant.
- `levels` : la hauteur de chaque niveau de la barre principale, `[0, 3.6, 6.85, 10.1, 13.35]`. `bars` : la même chose pour chaque bâtiment à étages (`band`, `ouest`). `stairs` : toutes les cages d'escalier (repère local `P(a, t)`, longueur `len`, bâtiment `bar`).
- `camBlockers` : les meshes à utiliser pour le raycast de la caméra, pour qu'elle ne traverse pas les murs.
- `navGrid(cell, bounds, margin)` : une grille de navigation (`Uint8Array`, 1 = bloqué) pour des bots ou un pathfinding A*. Une grille de 1 m couvre 364 × 219 cases et se calcule en ~0,5 s. Les fonctions `toCell(x, y)` et `toWorld(i, j)` convertissent entre mètres et cases.
- `isWater(x, y)`, `trees`, `data`, `materials` (`toon(couleur)`, `INK`, `GRAD`), pour ajouter des objets dans le même style.

Options :
- `outlines` : contours encre `#2b1d4f`. Vaut `true` par défaut.
- `shadows` : ombres portées. Vaut `true` par défaut.
- `maxAniso` : filtrage anisotrope des textures.
- `interiorRange` : distance (m) entre la caméra et un bâtiment au-delà de laquelle son intérieur n'est plus dessiné. Vaut `32` par défaut ; le jeu de démo met `28` sur ordinateur et `18` sur téléphone.
- `merge` : fusion des objets fixes de l'extérieur en gros maillages (moins d'appels de dessin). Vaut `true` par défaut. Mettre `false` pour garder chaque objet séparé, par exemple pour les éditer ou les cliquer un par un.

**Appeler `map.update(dt, camera, joueur)` à chaque image** : c'est lui qui affiche ou cache les intérieurs, les étages et les arbres trop proches de la caméra.

### Repère et unités
- 1 unité = **1 mètre**.
- Tout est à l'échelle réelle (tables à 74 cm, étages de 3,25 m, portes de 1,2 m). Un personnage doit donc mesurer ~1,7 m : dans le jeu de démo, le modèle est réduit avec `CHAR_SCALE = 0.75` et la caméra vise les yeux à `EYE = 1.35 m`.
- Origine : le centre du lycée (lat 48.083691, lon 7.343452).
- Dans les données, **x = est** et **y = nord**. Dans Three.js, `X = x`, `Z = -y` et `Y` est la hauteur.
- La cour est vers (−14, 12). La route d'Ingersheim est au nord, la rue du Logelbach au sud, la rue du Pont Rouge à l'ouest.

### Format de `lycee.json`
- `buildings[]` : bâtiments du lycée, avec :
  - `p` : le contour, polygone anti-horaire en mètres ;
  - `h` : la hauteur ;
  - `kind` : le type parmi `band` (bâtiment A), `ouest` (bâtiment ouest, internat au 3e), `socle`, `informatique`, `gymvoute`, `ateliers`, `pavillon` (réfectoire), `blanc` (tour blanche), `preau` (auvent ou passage couvert, on passe dessous), `petit`, `logement` ;
  - `in` (facultatif) : le contour du rez-de-chaussée en retrait.
- `neighbors[]` : maisons et immeubles du quartier (`p`, `h`).
- `roads[]` (`p`, `class`, `name`), `rails[]`, `water[]` (le Muhlbach), `bridges[]`, `crossings[]`, `parkings[]`, `busStops[]`.
- `towers[]` (`x`, `y`, `r`) : les tours d'escalier en béton.
- `canopy` : l'auvent courbe (`a`, `b`, `sag`, `h`).
- `lawns[]`, `trees[]` (`x`, `y`, `r`, `t` = `feuillu` ou `sapin`), `paths[]`.
- `gates` (facultatif) : `[x, y, largeur]`.
- `entrance` : l'entrée principale (`x`, `y`, `w`), avec la loge, le totem « LYCÉE » et le portail coulissant.
- `sculptures[]` (`x`, `y`) : la sculpture en pierre de l'espace vert.

Pour modifier la carte, le plus simple est d'éditer `lycee.json` : déplacer un arbre, changer une hauteur ou ajouter un bâtiment. Il suffit ensuite de recharger la page.

### Abords
- **Parkings** : le parking du lycée, le parking Saint-Joseph et le **parking du personnel** entre le bâtiment ouest et la rue du Pont-Rouge (voitures visibles sur la vue aérienne). Places marquées et voitures garées.
- **Vélos et deux-roues** : vélos dans l'abri près du portail nord, second abri à vélos et parc à scooters près de l'entrée principale.
- **Mobilier de cour**, placé automatiquement dans les espaces libres (hors pelouses, arbres, parkings, portails) : bancs, poubelles, tables de pique-nique, tables de ping-pong en béton, jardinières fleuries, fontaine à eau, panneaux « point de rassemblement », panneaux d'affichage, lampadaires.
- **Détails de la cour** : bordures de pelouse en béton en relief, massifs d'arbustes et de fleurs le long des bords des pelouses, grilles au pied des arbres plantés dans l'enrobé, regards ronds et grilles d'évacuation le long des façades.
- **Enseignes au-dessus des entrées** (« BÂTIMENT A », « BÂTIMENT OUEST », « BÂTIMENT INFORMATIQUE », « ATELIERS », « RÉFECTOIRE »), placées automatiquement sur les portes extérieures de chaque bâtiment.
- **Haies basses** le long de la grille, côté intérieur (pas devant les portails ni contre les bâtiments).
- **Côté rue** : potelets devant l'entrée principale, panneaux « attention école », conteneurs de tri au parking.
Ces objets sont instanciés (quelques appels de dessin pour des centaines d'objets) et ont des collisions simples. Leur position est tirée au hasard avec une graine fixe : elle est la même à chaque chargement.

### Intérieurs
**La répartition des bâtiments vient d'un élève du lycée** (décembre 2026). Le détail des salles (numéros, mobilier, position exacte des petites pièces) reste imaginé.

On peut entrer dans cinq bâtiments :
- **Le bâtiment A (barre principale) : rez-de-chaussée + 3 étages.**
  - Le rez-de-chaussée, c'est surtout des casiers et la vie scolaire. **Deux grands halls** sans couloir : le hall ouest a **5 îlots de casiers en demi-cercle** autour d'une table ronde avec des tabourets, le hall est en a **4**. Les deux halls communiquent par une ouverture. Le hall ouest a deux portes côté cour (dont une sous l'auvent courbe) et une sortie côté route d'Ingersheim ; le hall est a deux portes côté cour.
  - **La vie scolaire est un bureau ouvert sur le grand hall ouest.** Le reste du rez-de-chaussée : bureau des CPE, infirmerie, salle de permanence, secrétariat, bureau du proviseur, toilettes et salles de casiers.
  - **Un escalier dans chaque grand hall** (travées 6 et 15, côté route), du rez-de-chaussée au 3e étage, avec deux volées par étage, un palier et une main courante jaune.
  - Aux étages : un couloir et des salles de classe (« Salle 2xx » au 2e, etc.) et des toilettes. **Le CDI occupe tout le bout ouest du 1er étage** : une grande salle ouverte avec banque d'accueil, rayonnages de livres, tables de travail, postes informatiques et coin lecture.
  - **Les façades ont de vraies fenêtres** : vitre transparente, montants tous les 1,13 m, stores à moitié baissés, appuis et murs intérieurs.
- **Le bâtiment ouest : rez-de-chaussée + 3 étages.**
  - Au rez-de-chaussée : au bout nord (le plus proche du bâtiment A), **une grande salle d'examens** avec des tables individuelles alignées, le bureau des surveillants et une horloge. Au milieu, le hall du bâtiment (portes côté cour et côté rue du Pont-Rouge), puis une salle d'étude, le foyer des internes, une salle de permanence, la laverie, les bureaux des surveillants et du CPE, des sanitaires.
  - Aux 1er et 2e étages : des salles de cours le long d'un **couloir jaune**.
  - **L'internat est seulement au 3e étage** : une travée de 3,4 m = une chambre double (deux lits, deux armoires, deux bureaux, un tapis, parfois des posters), plus des douches, des sanitaires, une chambre de surveillant et une salle d'étude.
  - Trois cages d'escalier (sud, milieu, nord) et une porte au bout nord.
- **Le bâtiment informatique** (là où il y avait un gymnase dans les versions précédentes) : rez-de-chaussée + 1 étage.
  - Au rez-de-chaussée, **un grand hall presque vide** : quelques bancs, un écran d'infos, un distributeur, des plantes, un panneau d'affichage, et un local technique.
  - **L'escalier est à droite de l'entrée** (en entrant par la porte côté cour) : un escalier droit le long du mur nord, avec un garde-corps à l'étage.
  - À l'étage : **un couloir et 4 salles informatiques** (rangées de postes, tableau, bureau du prof, baie réseau), plus des toilettes.
- **Les ateliers** (salles techno avec des machines ; portes côté cour, côté rue du Logelbach, côté est, et vers le bout du bâtiment A). Un grand hall de 6,5 m de haut avec des zones marquées en jaune au sol : usinage, électrotechnique, robotique, maintenance, salle de projet STI2D, fablab, magasin et réserve.
- **Le réfectoire (self)**, le bâtiment au toit végétalisé, organisé comme un vrai self :
  - l'**entrée** côté nord, avec la file d'attente entre des barrières, une fontaine à eau et un îlot à salades ;
  - la **ligne de self** le long de la cuisine : pile de plateaux, vitrines (entrées, plats chauds, desserts), rail à plateaux, borne de badge ;
  - la **cuisine** derrière le comptoir, visible à travers les vitres mais fermée : fourneaux et hottes, plans de travail, marmites, lave-vaisselle à tunnel, chambre froide ;
  - le **retour plateaux** (tapis roulant vers la plonge) et des poubelles de tri ;
  - la salle et ses tables de 6. Sorties côté nord et côté est.
  Le plan du self se règle dans `interiors.pavillon.self` (positions dans le repère du bâtiment ; voir le début du bloc « self » dans `lycee-map.js`).
- **Détails communs** : radiateur sous chaque fenêtre ; dans les salles de cours, vidéoprojecteur au plafond, écran déroulé au-dessus du tableau, horloge, poubelle et patères ; dans les couloirs des barres, extincteurs tous les ~22 m avec leur pictogramme, panneaux d'affichage et panneaux verts « SORTIE » lumineux devant chaque cage d'escalier.

Le plan est décrit dans `lycee.json`, clé `interiors`.

**Barres à étages (`band` = bâtiment A, `ouest`)** :
- `axis` : la façade côté cour du rez-de-chaussée. Les salles sont repérées par leur distance `t` à cette ligne, et les positions le long du bâtiment par la distance `s` depuis le début de l'axe.
- `corridor` : le couloir, entre deux valeurs de `t` (5,4 et 8 m pour le bâtiment A).
- `room` : la largeur d'une travée (environ 8 m pour le bâtiment A, 3,4 m pour le bâtiment ouest).
- `halls[]` : les grands volumes sans couloir ni cloisons : `{ i: [première, dernière travée], k: niveau (0 = rez-de-chaussée, par défaut), n: nom, sign: enseigne, t: type, doors: [s, ...], north: s ou true, lockers: nombre d'îlots, T: décalage de la façade }`. Types : `accueil` (comptoir, bancs), `casiers` (îlots de casiers en demi-cercle autour d'une table), `examen` (tables d'examen alignées), `cdi` (rayonnages, tables, postes, coin lecture). Les portes extérieures ne sont ajoutées qu'au rez-de-chaussée. `doors` = portes côté cour, `north` = sortie côté rue.
- `doors` : les portes en plus, au format `[x, y, largeur]`.
- `stairs[]` : les cages d'escalier, `{ i: travée, n: nombre de travées }`, côté rue. Choisir une partie droite du bâtiment (pas un coude), assez profonde (environ 13,5 m depuis la façade côté cour). Une cage d'escalier ou une salle listée (`rooms`, côté `N`) peut être au milieu d'un hall : elle garde ses murs et sa porte sur le hall.
- `rooms[]` : les salles du rez-de-chaussée. `i` donne les travées, `side` le côté (`S` côté cour, `N` côté rue), `n` le nom affiché et `t` le type de mobilier (`classe`, `cdi`, `foyer`, `vie`, `admin`, `infirmerie`, `info`, `labo`, `techno`, `wc`, `casiers`, `chambre`, `douches`, `laverie`).
- `floors[]` : une liste de salles par étage (1er, 2e…), au même format.
- `defs[]` : par niveau, le nom et le type des travées non listées. Par exemple `{ n: 'Chambre', t: 'chambre' }` au 3e étage du bâtiment ouest, `{ n: 'Casiers', t: 'casiers' }` au rez-de-chaussée du bâtiment A. Sans `defs`, ce sont des salles de classe (« Salle 2xx » au 2e étage, xx = 01 à 26 côté cour, 51 à 76 côté rue).
- `corrCol[]` : la couleur du couloir par niveau (jaune aux 1er et 2e étages du bâtiment ouest) ; `corridorNames[]` : son nom affiché par niveau.

**Bâtiments sans couloir (`informatique`, `ateliers`)** :
- `frame` : un repère `{ o: [x, y], ang: degrés }`, tourné comme les bâtiments (−10,2°). Les coordonnées suivantes sont en mètres dans ce repère (`X`, `Y`).
- `rooms[]` : `{ n, t, r: [X0, Y0, X1, Y1] }`. Types : `hallinfo`, `info`, `wc`, `usinage`, `elec`, `robot`, `maintenance`, `projet`, `fablab`, `magasin` (et `gymnase`, `dojo`, `vestiaire`, `bureau`, toujours disponibles).
- `walls[]` : `[X0, Y0, X1, Y1, [distance, largeur], ...]`, une cloison avec ses portes.
- `doors[]` : les portes dans les murs extérieurs, `[x, y, largeur]` en coordonnées de la carte.
- `floor` (`carrelage`, `parquet` ou `beton`), `columns`, `beams`, `zoneLines`.
- `upper` (bâtiment informatique) : un étage, `{ L: hauteur du plancher, stair: { x0, x1, y0, y1 }, walls, rooms, corridor, corridorName }`. L'escalier monte de `x0` (bas) à `x1` (haut) entre `y0` et `y1`. Une salle peut avoir `sign: [X, Y, 1]` pour une plaque à côté de sa porte. `map.floorAt` gère la dalle et l'escalier.

Pour rendre une autre barre visitable, il suffit d'ajouter son `kind` à la liste dans `buildBar` (`lycee-map.js`) et de décrire son plan dans `interiors`.

Le nombre d'étages vient de la hauteur du bâtiment (`h` = 13,35 m → rez-de-chaussée de 3,6 m + 3 étages de 3,25 m).

`map.isIndoor(x, y, z)` dit si un point est à l'intérieur. Le jeu de démo s'en sert pour baisser et rapprocher la caméra sous le plafond. `map.zoneAt` donne le nom de la salle. Le plan intérieur est **imaginé** : aucun plan public du lycée n'existe. Il suffit de modifier `interiors` pour le rapprocher de la réalité.

### Performances
La carte est optimisée pour tourner sur téléphone :
- **Objets répétés en instances** : mobilier, arbres, vélos, fenêtres, etc. Une couleur par instance, donc un seul matériau par forme.
- **Fusion des objets fixes** de l'extérieur, par matériau et par carré de 50 m (option `merge`).
- **Intérieurs regroupés par bâtiment et par étage**, dessinés seulement à moins de `interiorRange` mètres de la caméra. Dans une barre, seuls l'étage du joueur et ceux juste au-dessus et en dessous sont affichés. Les contours intérieurs ne sont dessinés que quand on est dedans.
- **Plaques de porte regroupées dans des atlas** de 2048 × 2048 au lieu d'une texture par plaque.

Mesuré dans Chromium sur 4 vues types (cour, vue haute, couloir, ateliers) :

| | Avant | Après |
|---|---|---|
| Appels de dessin | 1 785 – 3 088 | 283 – 490 |
| Triangles | ~1,2 million | 290 000 – 570 000 |
| Textures | 385 – 588 | 69 – 97 |
| Maillages | 6 297 | 1 096 |
| Matériaux | 745 | 167 |

Le jeu de démo a aussi un **mode « téléphone »**, choisi automatiquement sur écran tactile : pas d'ombres portées, pas d'anticrénelage, résolution plafonnée à 1,5×, brouillard plus proche et intérieurs affichés à 18 m. On peut le forcer avec `index.html?q=low` ou l'éviter avec `?q=high`.

### Intégration dans Blastouf
Blastouf utilise la même version de Three.js (r128) et le même style (toon 3 niveaux, encre `#2b1d4f`), donc les matériaux s'accordent. En revanche, ses collisions se font sur une **grille de cases**. Pour cette carte, il faut soit utiliser `LyceeMap.collide`, qui travaille sur des polygones, soit convertir avec `map.navGrid(1)`. Les règles du dépôt `biliba-game` s'appliquent : le jeu va dans `games/<id>/`, et `node tools/biliba-check.js --base origin/main` doit passer avant toute PR.

## Tester après une modification
`tools/test_map.js` charge la carte dans Chromium et vérifie qu'il n'y a pas d'erreur, que les trajets à pied passent (portes des halls, salles, escaliers du bâtiment informatique, self, ateliers…), que les murs qui doivent bloquer bloquent, et que chaque escalier se monte et se descend jusqu'au dernier étage.

```
python3 -m http.server 8765
node tools/test_map.js
```

Il faut Playwright et Chromium. Le script affiche `ok` ou `ÉCHEC` par trajet et se termine par « tout est OK ». Après un changement de plan dans `lycee.json`, mettre à jour les points des trajets en haut du script.

## Régénérer les données

1. Télécharger les données Overture Maps autour du lycée (il faut `pyarrow`). Le script écrit un `.parquet` par thème dans le dossier courant. Il faut aussi `school_poly.json`, l'enceinte du lycée (way OSM 47976296, obtenue via Nominatim `lookup?osm_ids=W47976296&polygon_geojson=1&format=json`) :

   ```bash
   mkdir osm && cd osm
   ```

   ```bash
   for t in theme=buildings/type=building theme=transportation/type=segment theme=base/type=water theme=base/type=land_use theme=base/type=land theme=base/type=infrastructure; do python3 ../tools/fetch_overture.py $t; done
   ```

2. Détecter arbres et pelouses sur une vue aérienne (facultatif) :

   ```bash
   python3 tools/detect_vegetation.py <image> veg.json
   ```

3. Construire `lycee.json` :

   ```bash
   python3 -I tools/export_map.py <dossier_osm> lycee.json veg.json
   ```

   Le script découpe le grand bâtiment OSM en quatre parties (bâtiment A, annexe, bâtiment informatique, ateliers), en suivant des lignes relevées sur la vue aérienne (`BAND_S` et `BAND_N`). Il place aussi à la main les tours, l'auvent et les pelouses (`LAWNS_PX`).

4. Exporter le GLB :

   ```bash
   python3 -m http.server 8765 &
   ```

   ```bash
   node tools/export_glb.js http://localhost:8765/tools/export-glb.html lycee-blaise-pascal.glb
   ```

   Puis allège-le (même aspect, ~77 Mo → ~22 Mo, il faut Node et un accès à npm) :

   ```bash
   bash tools/optimize_glb.sh
   ```

   Le GLB livré est déjà optimisé. Il utilise l'extension **KHR_mesh_quantization**, lue par three.js, Blender, Godot et Unity (glTFast).

   `tools/view-glb.html` recharge le GLB pour vérifier le résultat (`?f=autre.glb` pour un autre fichier).

## Ce qui est vrai, ce qui est estimé

**Vient de vraies données :**
- l'enceinte et l'emprise des bâtiments (OpenStreetMap via Overture Maps) ;
- les façades et volumes, d'après les photos d'Archi-Wiki (2025), du livret 2026 du lycée et des architectes du gymnase :
  - bâtiment A : bardage rouge nervuré, bandeaux de fenêtres à stores, couvertine et garde-corps, panneaux solaires, pignon ouest plein à hublots avec édicule vitré sur le toit, socle beige gravillonné à bandeau orange côté route d'Ingersheim ;
  - bâtiment ouest : rez-de-chaussée sur piliers trapézoïdaux, un niveau bleu ardoise, niveaux rouges, pignons à hublots, tour blanche arrondie accolée ;
  - réfectoire : pavillon vitré à cadres blancs, toit végétalisé ;
  - passage couvert à rive rouge sur poteaux blancs depuis la rue du Pont-Rouge (ancienne entrée) ;
  - bâtiment informatique habillé de lames de bois, gymnase à voûte métallique rue du Pont-Rouge ;
  - entrée principale rue du Logelbach : loge, totem rouge « LYCÉE », portail gris, drapeaux ;
  - clôture en panneaux verts, logo du lycée sur les tours, sculpture en pierre ;
- les rues et leurs noms, la voie ferrée Colmar–Metzeral, le Muhlbach, les parkings ;
- les maisons voisines ;
- la hauteur du bâtiment ouest (14,8 m), qui correspond bien à un rez-de-chaussée + 3 étages ;
- **l'usage des bâtiments et leur nombre d'étages, donnés par un élève du lycée** : bâtiment A (rez-de-chaussée de casiers, deux grands halls à îlots de casiers, vie scolaire dans le hall ouest, un escalier par hall, 3 étages de salles de classe, CDI tout au bout ouest), bâtiment ouest (salle d'examens au rez-de-chaussée, cours avec couloir jaune, internat au 3e), réfectoire, ateliers techno, bâtiment informatique (hall au rez-de-chaussée, escalier à droite de l'entrée, 4 salles informatiques à l'étage) ;
- le découpage des bâtiments, les pelouses et les arbres, relevés sur la vue aérienne ;
- les façades (bardage rouge, bandeaux de fenêtres, rez-de-chaussée vitré sur poteaux, tours d'escalier, auvent courbe), d'après deux photos de la cour.

**Estimé, à corriger avec des photos :**
- les hauteurs exactes (bâtiments A et ouest 13,35 m, bâtiment informatique 7,6 m, ateliers 6,5 m) ;
- l'aspect extérieur du bâtiment informatique (gardé de l'ancien « gymnase ») ;
- le tracé exact du passage couvert et la position de la loge ;
- l'aspect des ateliers à l'est (aucune photo) ;
- le détail des intérieurs : position des petites pièces, numéros de salles, mobilier, nombre et position exacts des escaliers ;
- les positions exactes des arbres, des bancs, des lampadaires et des voitures ;
- les couleurs des bâtiments hors de la cour.

## Licence des données

Données cartographiques © les contributeurs **OpenStreetMap**, sous licence ODbL, via Overture Maps Foundation. Il faut garder cette mention dans le jeu.
Three.js est sous licence MIT (`tools/vendor/THREE-LICENSE`).
