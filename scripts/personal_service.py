"""Standalone desktop preview. Create a local working copy before any app state loads."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))

if __name__ == '__main__':
    from skilldesk.personal_library import configure
    configure()
    from skilldesk.skill_desk import main
    main()
