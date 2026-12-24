"""A Rig sheared between its winch drum and its cab: the bow."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402

CUT = dict(
    cut_x=1.95,
    parts={'Cab': 'bow', 'Mast': 'bow', 'NavPort': 'bow', 'Drum': 'aft', 'Wrap': 'aft', 'NavStarboard': 'aft',
           'Tie': 'cut', 'PatchD': 'bow'},
    frame=[(1.2, 0.3), (-1.2, 0.25), (0.0, -0.3), (0.6, 0.45), (-0.5, 0.5)],
)

if __name__ == '__main__':
    halves.main('rig_frag_bow', 'ashline_rig', **CUT)
