"""Set up the opt-in desktop preview before importing any application state."""
import os
from pathlib import Path

SAMPLES = {
    'accessibility-audit': ('Check keyboard access, labels and contrast.',
                            'Walk through each control with the keyboard. List missing labels, focus traps and low contrast.'),
    'api-design': ('Plan endpoints and error responses.',
                   'Describe the request, response, and validation rules. Include one example of a failed request.'),
    'code-review': ('Review a pull request for bugs, risky changes and missing tests.',
                    'Start with a brief summary. Explain the evidence for each finding. Include a small regression test.'),
    'database-migrations': ('Plan a reversible database migration.',
                            'List affected tables, backfill steps, rollback steps and checks for lost rows.'),
    'debugging': ('Reproduce a bug and verify the fix.',
                  'Reproduce each failure with the smallest input. Check the expected output before making changes.'),
    'design-system': ('Check colors, type and spacing.',
                      'Compare the screen with the design tokens. Flag spacing and text styles that differ.'),
    'frontend-polish': ('Refine interface details, states and consistency.',
                        'Review the empty, loading, success and error states at desktop and narrow widths.'),
    'performance-audit': ('Find bottlenecks and measure impact.',
                          'Record the current timings. Change one variable and repeat the measurement.'),
    'release-notes': ('Write useful release notes.',
                      'Lead with user-visible improvements and explain any manual upgrade steps.'),
    'test-plan': ('Define what to test and how.',
                  'Prioritize everyday workflows first. Include an expected result for each test.'),
    'writing': ('Edit documentation for clarity.',
                'Replace vague claims with concrete examples. Check each instruction against the current interface.'),
}


def configure():
    """Use a dedicated profile, including agent locations, history and defaults."""
    home = Path.home()/'.skill-desk-preview'
    def check_path(path):
        if path.is_symlink() or (hasattr(path, 'is_junction') and path.is_junction()):
            raise ValueError('The preview profile cannot contain linked files or folders.')

    check_path(home)
    home.mkdir(mode=0o700, exist_ok=True)
    # Recheck on every launch, before discovery can resolve a link into a real library.
    for folder, directories, files in os.walk(home):
        for name in directories + files:
            check_path(Path(folder)/name)
    for key in ('SKILL_DESK_ROOT', 'SKILL_DESK_TEST_MODE', 'SKILL_DESK_NATIVE_TEST_REPORT'):
        os.environ.pop(key, None)
    os.environ.update(HOME=str(home), USERPROFILE=str(home), SKILL_DESK_HOME=str(home/'state'),
                      SKILL_DESK_PREVIEW='1', SKILL_DESK_NO_AUTHOR='1',
                      CODEX_HOME=str(home/'.codex'), CLAUDE_CONFIG_DIR=str(home/'.claude'),
                      XDG_CONFIG_HOME=str(home/'.config'), XDG_DATA_HOME=str(home/'.local/share'),
                      XDG_CACHE_HOME=str(home/'.cache'))
    marker = home/'.seeded'
    if marker.exists():
        return
    for agent, samples in [('.agents', SAMPLES), ('.claude', {
            'code-review': (SAMPLES['code-review'][0],
                            'Inspect the current diff. Give each issue a severity and file location.'),
    })]:
        for name, (description, instruction) in samples.items():
            folder = home/agent/'skills'/name
            if not folder.resolve().is_relative_to(home.resolve()) or folder.exists():
                continue
            folder.mkdir(parents=True)
            with (folder/'SKILL.md').open('x', encoding='utf-8') as stream:
                stream.write(f'---\nname: {name}\ndescription: {description}\n---\n{instruction}\n')
            if name == 'code-review':
                (folder/'checklist.md').write_text('# Review checklist\n\n- Reproduction\n- Impact\n- Tests\n', encoding='utf-8')
    marker.touch(exist_ok=False)
