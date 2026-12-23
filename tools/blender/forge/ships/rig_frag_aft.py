"""A Rig sheared between its winch drum and its cab: the stern."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402
from rig_frag_bow import CUT  # noqa: E402

if __name__ == '__main__':
    halves.main('rig_frag_aft', 'ashline_rig', **CUT)
