"""A Lode sheared behind its bridge and ram, ahead of the shoulders: the stern."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402
from lode_frag_bow import CUT  # noqa: E402

if __name__ == '__main__':
    halves.main('lode_frag_aft', 'ashline_lode', **CUT)
