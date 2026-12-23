#!/usr/bin/env bash
# Allège lycee-blaise-pascal.glb sans changer son aspect (glTF Transform) :
#   dedup (matériaux/maillages en double), prune (attributs inutilisés),
#   weld (sommets identiques), quantize (KHR_mesh_quantization, lu par three.js,
#   Blender, Godot et Unity/glTFast).  ~77 Mo -> ~22 Mo.
# Usage : bash tools/optimize_glb.sh [fichier.glb]
set -euo pipefail
F="${1:-lycee-blaise-pascal.glb}"
T="$(mktemp -d)"
G="npx --yes @gltf-transform/cli@4"
$G dedup "$F" "$T/a.glb"
$G prune "$T/a.glb" "$T/b.glb"
$G weld "$T/b.glb" "$T/c.glb"
$G quantize "$T/c.glb" "$F"
rm -rf "$T"
ls -la "$F"
