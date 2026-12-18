# Construit lycee.json : la carte du lycée Blaise Pascal (Colmar) en mètres.
# Repère : x = est, y = nord, origine = centre de l'enceinte du lycée.
# Sources : OpenStreetMap via Overture Maps (bâtiments, rues, eau, parkings, arrêts),
#           une vue aérienne calée à la main (découpage des bâtiments, auvent, tours, pelouses, arbres).
import json, math, sys, os
import pyarrow.parquet as pq
import shapely, shapely.wkb as wkb
from shapely.geometry import shape, Polygon, LineString, Point, box
from shapely.geometry.polygon import orient

SRC = sys.argv[1]        # dossier des fichiers Overture (.parquet) et school_poly.json
OUT = sys.argv[2]        # lycee.json
VEG = sys.argv[3] if len(sys.argv) > 3 else None   # arbres détectés sur la vue aérienne

school = shape(json.load(open(os.path.join(SRC, 'school_poly.json')))[0]['geojson'])
c = school.centroid; LAT0, LON0 = c.y, c.x
kx = 111320 * math.cos(math.radians(LAT0)); ky = 110540
def P(g): return shapely.transform(g, lambda a: (a - [LON0, LAT0]) * [kx, ky])
def T(name): return pq.read_table(os.path.join(SRC, name + '.parquet')).to_pylist()
def R(p): return [[round(x, 2), round(y, 2)] for x, y in list(p.exterior.coords)[:-1]]
def polys(g, min_area=40):
    out = []
    for q in getattr(g, 'geoms', [g]):
        if q.geom_type == 'Polygon':
            q = q.buffer(-0.8, join_style=2).buffer(0.8, join_style=2)  # enlève les lanières
            for z in getattr(q, 'geoms', [q]):
                if z.geom_type == 'Polygon' and z.area > min_area: out.append(orient(z.simplify(0.3), 1.0))
    return out

S = P(school)
AREA = S.buffer(90)
out = {'origin': {'lat': LAT0, 'lon': LON0}, 'school': R(orient(S.simplify(.5), 1.0)),
       'buildings': [], 'neighbors': [], 'roads': [], 'rails': [], 'water': [], 'parkings': [],
       'busStops': [], 'crossings': [], 'bridges': [], 'towers': [], 'canopy': None,
       'lawns': [], 'trees': [], 'paths': []}

def add_building(q, h, kind, name=None, arcade=False, near=None):
    b = {'p': R(q), 'o': R(orient(q.buffer(.18, join_style=2), 1.0)), 'h': h, 'area': round(q.area), 'kind': kind}
    if name: b['name'] = name
    if arcade:   # rez-de-chaussée vitré en retrait, sauf contre les bâtiments voisins
        ins = q.buffer(-1.6, join_style=2)
        if near is not None: ins = ins.union(q.intersection(near.buffer(2.0, join_style=2)))
        ins = ins.buffer(0)
        if ins.geom_type == 'MultiPolygon': ins = max(ins.geoms, key=lambda z: z.area)
        ins = orient(ins.simplify(.3), 1.0)
        b['in'] = R(ins); b['io'] = R(orient(ins.buffer(.15, join_style=2), 1.0))
    out['buildings'].append(b)

# ---------------- bâtiments du lycée ----------------
inside_raw = []
gym_pont_rouge = None
for r in T('theme-buildings_type-building'):
    g = P(wkb.loads(r['geometry']))
    if not g.intersects(AREA) or g.geom_type != 'Polygon': continue
    g = orient(g.simplify(.4), 1.0)
    if g.intersection(S).area / g.area > .5:
        if g.area >= 20: inside_raw.append((g, r.get('height')))
    elif g.area > 800 and box(-225, -5, -165, 50).contains(g.centroid):
        gym_pont_rouge = g   # gymnase à voûte de la rue du Pont-Rouge (photo Archi-Wiki), de l'autre côté de la rue
    else:
        out['neighbors'].append({'p': R(g), 'o': R(orient(g.buffer(.15, join_style=2), 1.0)), 'h': round(r.get('height') or 0, 1), 'area': round(g.area)})

# barre haute (5 niveaux) : entre le bord rouge (sud) et la rangée de panneaux solaires (nord), relevés sur la vue aérienne
BAND_S = [(-82, 69.2), (-74, 66), (11.2, 33), (55.6, 19), (122.4, 7.5)]
BAND_N = [(122.4, 27.7), (50.7, 39.4), (10, 55.4), (-25, 69.5), (-82, 85)]
band_shape = Polygon(BAND_S + BAND_N)
north_region = Polygon(BAND_N + [(-82, 200), (122.4, 200)])
GYM_BOX = box(-50, -80, 44.5, -2)

for g, h in inside_raw:
    if g.area > 5000:   # l'ensemble nord/est : on le découpe d'après la vue aérienne
        band = g.intersection(band_shape)
        rest = g.difference(band_shape)
        for q in polys(band): add_building(q, 13.35, 'band', 'Bâtiment A (principal)', arcade=True, near=rest)   # rez-de-chaussée + 3 étages
        north = rest.intersection(north_region); south = rest.difference(north_region)
        # photos Archi-Wiki 2025 : socle d'un niveau en béton gravillonné beige, bandeau orange
        for q in polys(north): add_building(q, 4.2, 'socle', "Socle côté route d'Ingersheim")
        # bâtiment informatique : grand hall au rez-de-chaussée, 4 salles informatiques à l'étage (d'après un élève)
        for q in polys(south.intersection(GYM_BOX)): add_building(q, 7.6, 'informatique', 'Bâtiment informatique')
        for q in polys(south.difference(GYM_BOX)):
            if q.area < 400: add_building(q, 3.8, 'preau', 'Galerie couverte')   # bande basse le long de la barre : auvent sur poteaux
            else: add_building(q, 6.5, 'ateliers', 'Ateliers (salles techno, machines)')
    elif h and h > 12:  # bâtiment ouest : barre haute + aile basse au toit végétalisé
        # façade est de la barre (bord rouge relevé sur la vue aérienne), prolongée vers le sud
        a, b2 = (-58.8, 47.4), (-69.4, 20.5)
        dx, dy = b2[0] - a[0], b2[1] - a[1]
        far = [(a[0] - dx * 4, a[1] - dy * 4), (a[0] + dx * 4, a[1] + dy * 4)]
        east = Polygon([far[0], far[1], (far[1][0] + 200, far[1][1]), (far[0][0] + 200, far[0][1])])
        wing = g.intersection(east).intersection(box(-200, -200, 200, -6))
        bar = g.difference(wing)
        # photos : rdc sur piliers trapézoïdaux, 1 niveau bleu ardoise, niveaux rouges, hublots sur les pignons
        # rez-de-chaussée + 3 étages (hauteur OSM 14,8 m) : salle d'examens au rdc, cours aux 1er et 2e, internat au 3e
        ouest_bar = bar
        for q in polys(bar): add_building(q, 13.35, 'ouest', 'Bâtiment ouest (internat au 3e étage)', arcade=True, near=wing)
        for q in polys(wing): add_building(q, 4.5, 'pavillon', 'Réfectoire')   # pavillon vitré blanc, toit végétalisé
    else:
        kind = 'petit' if (h or 0) < 6 else 'logement'
        add_building(g, round(h or 7, 1), kind)

# ---------------- éléments relevés sur la vue aérienne ----------------
out['towers'] = [{'x': 15.6, 'y': 29.7, 'r': 2.3}, {'x': 48.2, 'y': -2.9, 'r': 2.2}]
out['canopy'] = {'a': [-29, 49.6], 'b': [20, 32.2], 'sag': 12, 'h': 4.2}
# pelouses de la cour (pixels de la vue aérienne -> mètres)
CX, CY, M = 949, 622, 0.163
def px(pts): return [[round((x - CX) * M, 1), round((CY - y) * M, 1)] for x, y in pts]
LAWNS_PX = [
    [(715, 445), (790, 428), (858, 432), (848, 472), (830, 508), (795, 520), (732, 488)],
    [(915, 508), (950, 478), (1000, 482), (1042, 500), (1040, 545), (968, 552), (918, 545)],
    [(640, 562), (700, 548), (742, 590), (762, 632), (742, 668), (684, 672), (650, 640)],
    [(878, 582), (962, 575), (982, 600), (948, 652), (896, 655), (874, 622)],
    [(902, 716), (976, 680), (992, 698), (930, 738)],
    [(1203, 722), (1232, 722), (1222, 832), (1196, 832)],
    [(655, 805), (720, 795), (718, 860), (668, 862)],
    [(465, 830), (520, 822), (525, 858), (470, 862)],
    [(1495, 352), (1600, 380), (1700, 400), (1830, 425), (1830, 455), (1690, 435), (1560, 410), (1500, 388)],
    [(190, 372), (300, 380), (312, 440), (262, 452), (200, 425)],
]
out['lawns'] = [px(l) for l in LAWNS_PX]
# arbres de la cour (gros houppiers sombres, mal vus par la détection automatique)
COURT_TREES = [(780, 410, 7.0, 'feuillu'), (965, 487, 4.2, 'feuillu'), (668, 588, 4.6, 'feuillu'), (915, 600, 4.4, 'feuillu'),
               (885, 663, 3.6, 'sapin'), (700, 640, 3.2, 'feuillu'), (958, 700, 3.0, 'sapin'), (543, 332, 3.0, 'feuillu')]
out['trees'] = [{'x': round((x - CX) * M, 1), 'y': round((CY - y) * M, 1), 'r': r, 't': t} for x, y, r, t in COURT_TREES]
if VEG:
    for x, y, r in json.load(open(VEG))['trees']:
        p = Point(x, y)
        if any(Point(t['x'], t['y']).distance(p) < 5 for t in out['trees']): continue
        if any(Polygon(b['p']).buffer(1).contains(p) for b in out['buildings']): continue
        out['trees'].append({'x': x, 'y': y, 'r': min(r, 4.5), 't': 'feuillu'})
# allée courbe de la cour
out['paths'] = [px([(560, 702), (700, 702), (830, 692), (930, 642), (1010, 592), (1048, 528), (1060, 480)])]

# ---------------- rues, eau, parkings, arrêts ----------------
for r in T('theme-transportation_type-segment'):
    g = P(wkb.loads(r['geometry'])).intersection(AREA.buffer(40))
    for l in getattr(g, 'geoms', [g]):
        if l.geom_type != 'LineString' or l.is_empty: continue
        pts = [[round(x, 1), round(y, 1)] for x, y in l.coords]
        if r.get('subtype') == 'rail':
            if r.get('class') == 'standard_gauge': out['rails'].append(pts)   # ligne Colmar–Metzeral ; l'ancienne voie de Kaysersberg est fermée
        else:
            nm = (r.get('names') or {}).get('primary')
            out['roads'].append({'c': r.get('class'), 'p': pts, 'n': nm})
from shapely.ops import unary_union
covered = unary_union([Polygon(b['p']).buffer(1.5) for b in out['buildings']])
for r in T('theme-base_type-water'):
    g = P(wkb.loads(r['geometry'])).intersection(AREA.buffer(60)).difference(covered)  # le Muhlbach passe sous le bâtiment ouest
    for l in getattr(g, 'geoms', [g]):
        if l.geom_type == 'LineString' and l.length > 5:
            out['water'].append({'n': (r.get('names') or {}).get('primary'), 'p': [[round(x, 1), round(y, 1)] for x, y in l.simplify(.5).coords]})
for r in T('theme-base_type-infrastructure'):
    g = P(wkb.loads(r['geometry']))
    if not g.intersects(AREA.buffer(30)): continue
    cls, nm = r.get('class'), (r.get('names') or {}).get('primary')
    if cls == 'parking' and g.geom_type == 'Polygon': out['parkings'].append({'n': nm, 'p': R(orient(g.simplify(.5), 1.0))})
    elif cls == 'bus_stop': out['busStops'].append({'n': nm, 'x': round(g.x, 1), 'y': round(g.y, 1)})
    elif cls == 'crossing': out['crossings'].append([round(g.x, 1), round(g.y, 1)])
    elif cls == 'bridge' and g.geom_type == 'LineString': out['bridges'].append([[round(x, 1), round(y, 1)] for x, y in g.coords])

# ---------------- ajouts d'après les photos (Archi-Wiki 2025, livret du lycée) ----------------
# tour blanche arrondie accolée à l'internat (photo « Bâtiment rue du Logelbach » + tache blanche sur la vue aérienne)
rot = box(-76, -2.0, -70.8, 5.4).union(Point(-70.8, 1.7).buffer(3.7, 24)).difference(ouest_bar)
for q in polys(rot): add_building(orient(q.simplify(.05), 1.0), 14.0, 'blanc', 'Tour blanche')
# grand passage couvert depuis la rue du Pont-Rouge (ancienne entrée), entre la barre et l'internat
passage = Polygon([(-104, 73.9), (-62, 57.5), (-62, 45.6), (-104, 62.0)]).difference(ouest_bar).intersection(S)
add_building(orient(max(polys(passage), key=lambda z: z.area), 1.0), 4.6, 'preau', 'Passage couvert (ancienne entrée)')
out['trees'] = [t for t in out['trees'] if not passage.buffer(2).contains(Point(t['x'], t['y']))]
# parking du personnel entre l'internat et la rue du Pont-Rouge (voitures visibles sur la vue aérienne) :
# bande de 15 m parallèle à la façade ouest de l'internat, à 3,5 m de celle-ci
staff = Polygon([(-110.3, -34.1), (-97.4, -1.5), (-111.4, 3.9), (-124.3, -28.7)])
out['parkings'].append({'n': 'Parking du personnel', 'p': R(orient(staff, 1.0))})
out['trees'] = [t for t in out['trees'] if not staff.buffer(1.5).contains(Point(t['x'], t['y']))]
if gym_pont_rouge is not None: add_building(gym_pont_rouge, 4.6, 'gymvoute', 'Gymnase rue du Pont-Rouge (2018)')
# portails : route d'Ingersheim, entrée principale rue du Logelbach (depuis 1991), ancienne entrée rue du Pont-Rouge
pr = S.exterior.interpolate(S.exterior.project(Point(-104, 68)))
out['gates'] = [[-21, 84, 9], [-38, -62, 8], [round(pr.x, 1), round(pr.y, 1), 9], [-166, -16, 6]]
out['entrance'] = {'x': -38, 'y': -62, 'w': 8}
out['sculptures'] = [{'x': -114, 'y': 34}]
# intérieurs (imaginés : aucun plan intérieur public). Salles numérotées d'ouest en est ;
# 'i' = indices des travées (une travée ~ 8 m le long de la façade sud), 'side' = S (côté cour) ou N (côté route).
# Types : classe, cdi, foyer, vie, admin, infirmerie, info, labo, techno, wc. Les autres travées sont des salles de classe.
# bâtiment du GRETA (repère Google Maps « Greta Alsace Sud, service langues »)
for b in out['buildings']:
    if b['kind'] == 'petit' and Polygon(b['p']).contains(Point(-8, -28)): b['name'] = 'GRETA Alsace Sud (service langues)'

# intérieurs : répartition donnée par un élève du lycée (déc. 2026) ; détail des salles imaginé.
# Barres (bâtiment A, bâtiment ouest) : 'i' = indices des travées le long de l'axe (façade côté cour),
# 'side' = S (côté cour) ou N (côté rue). 'halls' = grands halls sans couloir ; distances 'doors'/'north' en mètres le long de l'axe.
# 'defs' = type des salles non listées, par niveau ; 'corrCol' = couleur du couloir par niveau.
CL = {'n': 'Salle', 't': 'classe'}
out['interiors'] = {
    'band': {
        'axis': [[-82, 69.2], [11.2, 33], [55.6, 19], [122.4, 7.5]],   # façade sud du rez-de-chaussée
        'corridor': [5.4, 8.0], 'room': 8,
        # deux grands halls : îlots de casiers en demi-cercle autour d'une table (5 à gauche, 4 à droite)
        'halls': [
            {'i': [5, 11], 'n': 'Grand hall ouest (casiers)', 'sign': 'BÂTIMENT A', 't': 'casiers', 'lockers': 5, 'doors': [76.7, 88.3], 'north': 88.3},
            {'i': [12, 17], 'n': 'Grand hall est (casiers)', 'sign': 'BÂTIMENT A', 't': 'casiers', 'lockers': 4, 'doors': [101.5, 111.7]},
        ],
        'doors': [[-82, 72.9, 2.4], [122.4, 16, 2.4]],                 # portes aux deux bouts (passage couvert, ateliers)
        'defs': [{'n': 'Casiers', 't': 'casiers'}, CL, CL, CL],
        'rooms': [   # rez-de-chaussée : casiers, et la vie scolaire dans le grand hall ouest
            {'i': [0, 0], 'side': 'N', 'n': 'Toilettes', 't': 'wc'},
            {'i': [0, 0], 'side': 'S', 'n': 'Toilettes', 't': 'wc'},
            {'i': [1, 1], 'side': 'S', 'n': 'Bureau des CPE', 't': 'admin'},
            {'i': [2, 2], 'side': 'S', 'n': 'Infirmerie', 't': 'infirmerie'},
            {'i': [3, 4], 'side': 'S', 'n': 'Salle de permanence', 't': 'classe'},
            {'i': [18, 19], 'side': 'N', 'n': 'Secrétariat', 't': 'admin'},
            {'i': [20, 20], 'side': 'N', 'n': 'Bureau du proviseur', 't': 'admin'},
            {'i': [21, 21], 'side': 'N', 'n': 'Toilettes', 't': 'wc'},
            {'i': [7, 8], 'side': 'N', 'n': 'Vie scolaire', 't': 'vie'},   # bureau ouvert sur le grand hall ouest
        ],
        'stairs': [{'i': 6}, {'i': 15}],                               # un escalier dans chaque grand hall (côté route)
        'floors': [
            [   # 1er étage
                {'i': [5, 7], 'side': 'N', 'n': 'CDI', 't': 'cdi'},
                {'i': [9, 10], 'side': 'N', 'n': 'Salle des professeurs', 't': 'admin'},
                {'i': [11, 11], 'side': 'S', 'n': 'Toilettes', 't': 'wc'},
                {'i': [19, 20], 'side': 'N', 'n': 'Labo de SVT', 't': 'labo'},
                {'i': [21, 22], 'side': 'N', 'n': 'Labo de chimie', 't': 'labo'},
            ],
            [   # 2e étage
                {'i': [6, 7], 'side': 'N', 'n': 'Labo de physique', 't': 'labo'},
                {'i': [11, 11], 'side': 'S', 'n': 'Toilettes', 't': 'wc'},
                {'i': [12, 13], 'side': 'N', 'n': 'Salle de technologie', 't': 'techno'},
                {'i': [19, 21], 'side': 'S', 'n': 'Atelier STI2D', 't': 'techno'},
            ],
            [   # 3e étage
                {'i': [9, 10], 'side': 'N', 'n': 'Salle de conférence', 't': 'cdi'},
                {'i': [11, 11], 'side': 'S', 'n': 'Toilettes', 't': 'wc'},
                {'i': [20, 21], 'side': 'N', 'n': 'Labo de biotechnologies', 't': 'labo'},
            ],
        ],
    },
    # bâtiment ouest : rdc = hall + grande salle d'examens (bout nord, côté bâtiment A) ; 1er et 2e = cours, couloir jaune ;
    # 3e = internat (une travée = une chambre double). Axe = façade côté cour (est), du sud au nord.
    'ouest': {
        'axis': [[-93.64, -41.0], [-60.63, 44.87]],
        'corridor': [5.0, 7.0], 'room': 3.4,
        'halls': [
            {'i': [15, 17], 'n': 'Hall du bâtiment ouest', 'sign': 'BÂTIMENT OUEST', 't': 'accueil', 'T': -1.12, 'north': True},
            {'i': [21, 26], 'n': "Salle d'examens", 'sign': "SALLE D'EXAMENS", 't': 'examen', 'T': -1.12},
        ],
        'corridorNames': ['Couloir', 'Couloir jaune', 'Couloir jaune', "Couloir de l'internat"],
        'corrCol': [None, '#f4d35e', '#f4d35e', None],
        'defs': [CL, CL, CL, {'n': 'Chambre', 't': 'chambre'}],
        'doors': [[-66.73, 45.45, 1.8]],                               # porte au bout nord
        'stairs': [{'i': 2, 'n': 2}, {'i': 11, 'n': 2}, {'i': 19, 'n': 2}],
        'rooms': [
            {'i': [4, 6], 'side': 'S', 'n': "Salle d'étude", 't': 'classe'},
            {'i': [7, 9], 'side': 'S', 'n': 'Foyer des internes', 't': 'foyer'},
            {'i': [12, 14], 'side': 'S', 'n': 'Salle de permanence', 't': 'classe'},
            {'i': [5, 6], 'side': 'N', 'n': 'Laverie', 't': 'laverie'},
            {'i': [7, 7], 'side': 'N', 'n': 'Bureau des surveillants', 't': 'admin'},
            {'i': [8, 8], 'side': 'N', 'n': 'Bureau du CPE', 't': 'admin'},
            {'i': [10, 10], 'side': 'S', 'n': 'Sanitaires', 't': 'wc'},
        ],
        'floors': [
            [{'i': [10, 10], 'side': 'S', 'n': 'Toilettes', 't': 'wc'}],
            [{'i': [10, 10], 'side': 'S', 'n': 'Toilettes', 't': 'wc'}],
            [   # 3e étage : internat
                {'i': [10, 10], 'side': 'S', 'n': 'Douches', 't': 'douches'},
                {'i': [13, 13], 'side': 'N', 'n': 'Sanitaires', 't': 'wc'},
                {'i': [20, 20], 'side': 'S', 'n': 'Douches', 't': 'douches'},
                {'i': [14, 14], 'side': 'N', 'n': 'Chambre du surveillant', 't': 'admin'},
                {'i': [0, 1], 'side': 'S', 'n': "Salle d'étude de l'internat", 't': 'classe'},
            ],
        ],
    },
    # bâtiment informatique et ateliers : repère F commun (origine au coin sud-ouest des ateliers, tourné de -10,2°) ;
    # salles en rectangles [X0, Y0, X1, Y1], cloisons [X0, Y0, X1, Y1, [distance depuis le début, largeur de porte], ...].
    'informatique': {
        'name': 'Bâtiment informatique', 'frame': {'o': [44.5, -51.61], 'ang': -10.2}, 'floor': 'carrelage',
        'doors': [[30.19, -6.91, 2.4], [11.43, -25.34, 2.0]],          # entrée côté cour (nord) et porte ouest
        'walls': [[-10.2, 34.2, -10.2, 41.6, [4.5, 1.0]]],
        'rooms': [
            {'n': 'Hall du bâtiment informatique', 't': 'hallinfo', 'r': [-37.3, 0.4, -10.4, 41.3]},
            {'n': 'Local technique', 't': 'magasin', 'r': [-10.0, 34.4, -6.5, 41.0]},
        ],
        # étage : escalier droit à droite de l'entrée (en entrant), couloir et 4 salles informatiques
        'upper': {
            'L': 3.6, 'stair': {'x0': -24.6, 'x1': -32.4, 'y0': 39.3, 'y1': 41.1},
            'corridorName': "Couloir de l'informatique",
            'corridor': [[-37.3, 36.4], [-25.5, 36.4], [-25.5, 0.4], [-22.5, 0.4], [-22.5, 36.4], [-10.2, 36.4], [-10.2, 41.3], [-37.3, 41.3]],
            'walls': [
                [-37.3, 36.4, -25.5, 36.4], [-37.3, 18.4, -25.5, 18.4],
                [-25.5, 0.4, -25.5, 36.4, [9.0, 1.2], [27.0, 1.2]],
                [-22.5, 0.4, -22.5, 36.4, [9.0, 1.2], [27.0, 1.2]],
                [-22.5, 36.4, -10.2, 36.4], [-22.5, 18.4, -10.2, 18.4],
                [-16.0, 36.4, -16.0, 41.3, [2.4, 1.2]], [-10.2, 34.2, -10.2, 41.6],
            ],
            'rooms': [
                {'n': 'Salle informatique 1', 't': 'info', 'r': [-37.1, 0.6, -25.7, 18.2], 'sign': [-25.38, 10.6, 1]},
                {'n': 'Salle informatique 2', 't': 'info', 'r': [-37.1, 18.6, -25.7, 36.2], 'sign': [-25.38, 28.6, 1]},
                {'n': 'Salle informatique 3', 't': 'info', 'r': [-22.3, 0.6, -10.4, 18.2], 'sign': [-22.62, 10.6, 1]},
                {'n': 'Salle informatique 4', 't': 'info', 'r': [-22.3, 18.6, -10.4, 36.2], 'sign': [-22.62, 28.6, 1]},
                {'n': 'Toilettes', 't': 'wc', 'r': [-15.8, 36.6, -10.4, 41.1], 'sign': [-16.12, 40.0, 1]},
            ],
        },
    },
    'ateliers': {
        'name': 'Ateliers (salles techno)', 'frame': {'o': [44.5, -51.61], 'ang': -10.2}, 'floor': 'beton', 'columns': 8, 'beams': 8, 'zoneLines': True,
        'doors': [[53.54, 6.55, 3.5], [56.1, -53.7, 4.0], [122.4, 16, 2.4], [132.9, -10.3, 4.0]],   # cour, rue, bâtiment A, est
        'rooms': [
            {'n': "Atelier d'usinage", 't': 'usinage', 'r': [2, 4, 22, 18]},
            {'n': 'Magasin', 't': 'magasin', 'r': [36, 3, 45, 17]},
            {'n': "Atelier d'électrotechnique", 't': 'elec', 'r': [3, 22, 30, 45]},
            {'n': 'Atelier de robotique', 't': 'robot', 'r': [34, 22, 58, 38]},
            {'n': 'Atelier de maintenance', 't': 'maintenance', 'r': [61, 22, 77, 45]},
            {'n': 'Salle de projet STI2D', 't': 'projet', 'r': [3, 50, 28, 68]},
            {'n': 'Fablab (impression 3D)', 't': 'fablab', 'r': [34, 44, 58, 68]},
            {'n': 'Réserve', 't': 'magasin', 'r': [67, 75, 78, 87]},
        ],
    },
    'pavillon': {'t': 'cantine', 'name': 'Réfectoire', 'doors': [[-69.9, -8.3, 3], [-51.7, -13.25, 3], [-44.75, -29.55, 2.5]]},
}

json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
for b in out['buildings']: print(b['kind'], b['h'], b['area'], 'arcade' if 'in' in b else '')
print({k: len(v) for k, v in out.items() if isinstance(v, list)})
