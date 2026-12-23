"""A Dart sheared just behind the canopy: the stern."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import halves  # noqa: E402
from dart_frag_bow import CUT  # noqa: E402

if __name__ == '__main__':
    halves.main('dart_frag_aft', 'ashline_dart', **CUT)
