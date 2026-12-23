"""A Rig Hook sheared ahead of its spool: the bow."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402

CUT = dict(
    cut_x=2.45,
    parts={'Spool': 'aft', 'Wrap': 'aft', 'Harpoon': 'bow', 'HarpoonBarrel': 'cut', 'Hook': 'bow'},
    frame=[(1.2, 0.3), (-1.2, 0.25), (0.0, -0.3), (0.5, 0.5), (-0.5, 0.35)],
)

if __name__ == '__main__':
    halves.main('hook_frag_bow', 'ashline_rig_hook', **CUT)
