"""A Rig Hook sheared ahead of its spool: the stern."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402
from hook_frag_bow import CUT  # noqa: E402

if __name__ == '__main__':
    halves.main('hook_frag_aft', 'ashline_rig_hook', **CUT)
