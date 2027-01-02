#!/usr/bin/env python3
"""Regenerate Sniper and both LODs with the shared weapon tower build."""

import runpy
from pathlib import Path

if __name__ == "__main__":
    build = runpy.run_path(str(Path(__file__).with_name("bake-weapon-towers.py")))
    build["build"]("tower_sniper", build["MODELS"])
