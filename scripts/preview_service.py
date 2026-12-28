"""Use sample data even if the user launches the bundled helper directly."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from skilldesk.sample_library import configure

if __name__ == "__main__":
    configure()
    # State paths are set as the application modules load.
    from skilldesk.skill_desk import main
    main()
