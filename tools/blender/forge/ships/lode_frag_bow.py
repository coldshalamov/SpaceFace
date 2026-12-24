"""A Lode sheared behind its bridge and ram, ahead of the shoulders: the bow."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402

CUT = dict(
    cut_x=0.9,
    parts={'Bridge': 'bow', 'Shoulder': 'aft', 'Pauldron': 'aft', 'Gun': 'aft', 'Muzzle': 'aft', 'DeckVent': 'bow'},
    frame=[(1.0, 0.8), (-0.8, 0.9), (0.2, 1.4), (-2.4, 0.0), (2.5, -0.1), (0.1, -0.2), (-1.5, 0.1), (1.7, 0.0)],
)

if __name__ == '__main__':
    halves.main('lode_frag_bow', 'ashline_lode', **CUT)
