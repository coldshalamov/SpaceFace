"""A Dart sheared just behind the canopy: the bow."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402

CUT = dict(
    cut_x=-1.4,
    parts={'Edge': 'cut', 'Canopy': 'bow', 'Eye': 'bow', 'Handle': 'aft', 'Guard': 'aft', 'GuardBar': 'cut',
           'Gun': 'aft', 'Pipe': 'aft', 'Mast': 'aft', 'Nav': 'aft'},
    frame=[(0.7, 0.1), (-0.55, 0.3), (0.15, 0.35), (-0.9, -0.05), (0.95, 0.2), (0.0, -0.15)],
)

if __name__ == '__main__':
    halves.main('dart_frag_bow', 'ashline_dart', **CUT)
