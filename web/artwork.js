// Self-contained line illustrations for the browser demo and the desktop app.
// Only keys from this registry reach the renderer. Never put a skill's own text into SVG.
window.SkillArt = (() => {
  // A specific phrase (e.g. "api design") wins over an individual word ("design").
  // Otherwise ties use the order here, so matches are stable even when offline.
  const catalog = {
    access: ['Accessibility', 'accessibility audit|accessibility|a11y|wcag|aria|contrast'],
    review: [
      'Code review',
      'code review|review code|pull request|pr review|review pr|review|reviews',
    ],
    migration: [
      'Database migrations',
      'database migration|database migrations|database|databases|migration|migrations|postgres|postgresql|mysql|sql|sqlite|mongodb|db',
    ],
    api: [
      'API design',
      'api design|api|apis|rest|graphql|endpoint|endpoints|openapi|webhook|webhooks',
    ],
    debug: [
      'Debugging',
      'debug|debugging|debugger|diagnose|diagnosing|troubleshoot|troubleshooting|bug|bugs|crash|crashes',
    ],
    notes: ['Release notes', 'release notes|change log|changelog|release|releases'],
    speed: [
      'Performance',
      'performance audit|performance|perf|optimize|optimise|benchmark|profiling|profile|speed|latency',
    ],
    tests: [
      'Testing',
      'test plan|unit test|unit tests|test|tests|testing|playwright|pytest|vitest|qa|e2e',
    ],
    design: [
      'Design system',
      'design system|design systems|design tokens|impeccable|design|ui|ux|figma|typography|layout|interface|colors|colours|palette',
    ],
    frontend: [
      'Frontend polish',
      'frontend polish|front end|frontend|css|html|react|vue|svelte|tailwind|polish',
    ],
    git: [
      'Version control',
      'git commit|git|github|gitlab|commit|commits|branch|rebase|merge|diff',
    ],
    shell: ['Terminal', 'command line|shell|bash|powershell|terminal|cli|zsh'],
    deploy: [
      'Deployment',
      'ci cd|github actions|deploy|deployment|deployments|deploying|ci|build|pipeline|publish',
    ],
    container: ['Containers', 'docker|kubernetes|k8s|dockerfile|container|containers|podman'],
    cloud: ['Cloud services', 'cloud|infrastructure|terraform|aws|azure|gcp|serverless|devops'],
    security: [
      'Security',
      'security audit|security|secure|privacy|auth|authentication|permissions|password|secrets|oauth',
    ],
    monitor: [
      'Monitoring',
      'monitor|monitoring|metrics|logs|logging|observability|incident|uptime|trace',
    ],
    automation: [
      'Automation',
      'automate|automation|workflow|workflows|shortcuts|batch|routine|cron|hooks',
    ],
    docs: [
      'Documentation',
      'docs|documentation|document|documents|readme|markdown|md|docx|pdf|manual|wiki',
    ],
    edit: [
      'Editing',
      'editing|editor|edit|proofreading|proofread|grammar|rewrite|revise|lint|formatting',
    ],
    translate: [
      'Translation',
      'translation|translate|translator|i18n|l10n|localisation|localization|language',
    ],
    research: [
      'Research',
      'research|sources|citations|papers|literature|reference|references|fact check',
    ],
    summary: ['Summaries', 'summary|summarize|summarise|summaries|summarizer|digest|recap|brief'],
    calendar: [
      'Calendar',
      'meeting notes|meetings|meeting|calendar|schedule|scheduling|agenda|events',
    ],
    email: ['Email', 'email|mail|gmail|inbox|newsletter|outlook|emails'],
    tasks: [
      'Planning',
      'project plan|tasks|task|todo|plan|planning|roadmap|kanban|tickets|issues|jira|sprint',
    ],
    slides: ['Presentations', 'slides|presentation|presentations|powerpoint|pptx|deck|slideshow'],
    sheets: ['Spreadsheets', 'sheets|spreadsheet|spreadsheets|excel|xlsx|csv|table|tables'],
    charts: [
      'Data analysis',
      'data analysis|analysis|analyze|analyse|analytics|data|chart|charts|visualization|visualisation|dashboard|statistics',
    ],
    reports: ['Reports', 'report|reports|reporting|audit|audits|assessment'],
    prompt: [
      'Prompt writing',
      'prompt engineering|prompt|prompts|prompting|instruction|instructions',
    ],
    ai: [
      'Machine learning',
      'machine learning|neural network|ai|llm|llms|model|models|training|embeddings|rag',
    ],
    agent: ['Agents', 'skill creator|agent|agents|assistant|mcp|codex|claude|cursor|opencode'],
    image: [
      'Images',
      'image generation|image|images|imagegen|photo|photos|illustration|icon|icons|svg|artwork|drawing|logo|screenshot',
    ],
    video: ['Video', 'video|videos|film|movie|animation|animate|motion|gif|ffmpeg'],
    audio: ['Audio', 'audio|sound|speech|music|podcast|voice|transcribe|transcription'],
    mobile: ['Mobile', 'mobile|ios|android|iphone|swiftui|flutter|react native'],
    web: ['Web', 'web search|web|browser|browse|search|website|websites|internet|seo|url|scrape'],
    files: [
      'Files',
      'file|files|folder|folders|archive|zip|storage|backup|backups|organize|organise|sync',
    ],
    writing: [
      'Writing',
      'writing|write|writer|copywriting|copy|draft|article|blog|notes|story|text|content|social',
    ],
    code: [
      'Programming',
      'code|coding|programming|refactor|refactoring|python|javascript|typescript|rust|java|golang|developer|backend|script',
    ],
    tools: [
      'Tools',
      'tools|tool|utilities|utility|settings|setup|config|configuration|configure|install|maintenance|repair',
    ],
    other: ['General skill', ''],
  };
  const names = Object.freeze(
    Object.fromEntries(Object.entries(catalog).map(([id, [label]]) => [id, label])),
  );
  const rules = Object.entries(catalog)
    .flatMap(([id, [, keywords]]) =>
      keywords
        ? keywords
            .split('|')
            .map((word) => ({ id, phrase: ' ' + word + ' ', size: word.split(' ').length }))
        : [],
    )
    .sort((a, b) => b.size - a.size);
  const valid = (key) => typeof key === 'string' && Object.hasOwn(names, key);
  function choose(name, preference) {
    if (valid(preference)) return preference;
    if (typeof name !== 'string') return 'other';
    const normalized =
      ' ' +
      name
        .normalize('NFKC')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ') +
      ' ';
    return rules.find(({ phrase }) => normalized.includes(phrase))?.id || 'other';
  }

  // A 196 × 160 canvas with a common isometric baseline. Static subassemblies can
  // be reused in different drawings. Motion wraps an element to preserve its transform.
  const path = (d, style = '') => '<path d="' + d + '" ' + style + '/>';
  const group = (body, transform = '', style = '') =>
    '<g transform="' + transform + '" ' + style + '>' + body + '</g>';
  const fill = 'fill="var(--art-paper,var(--paper,#151616))"';
  const thin = 'stroke-width="1.05"';
  const faint = 'opacity=".52" stroke-width="1.1"';
  const dotted = 'opacity=".7" stroke-width="1.1" stroke-dasharray="3 4"';
  const circle = (x, y, r, style = '') =>
    '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" ' + style + '/>';
  const rect = (x, y, w, h, r = 3, style = fill) =>
    '<rect x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    w +
    '" height="' +
    h +
    '" rx="' +
    r +
    '" ' +
    style +
    '/>';
  const ellipse = (x, y, rx, ry) =>
    '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" ' + fill + '/>';
  const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
  const lines = (lengths, x, y, spacing = 8) =>
    lengths.map((w, i) => path('M' + x + ' ' + (y + i * spacing) + 'h' + w)).join('');
  const check = (x, y) =>
    circle(x, y, 18, fill) +
    circle(x, y, 14.3, faint) +
    path('M-7 0l5 5L8-6', 'transform="translate(' + x + ' ' + y + ')" stroke-width="2.4"');
  const ground =
    path('M12 112l76-36 96 35-74 37zM88 76v-8M110 148v7', dotted) +
    path('M9 110l6 4m-6 0 6-4m166-1 6 4m-6 0 6-4m-81 37h8', faint);
  const codeSign = path('M19 16l-7 7 7 7m16-14 7 7-7 7m-5-18-6 22', 'stroke-width="2"');
  const move = (part, mode = 'rise') => '<g class="art-' + mode + '">' + part + '</g>';
  const at = (x, y, part) => group(part, 'translate(' + x + ' ' + y + ')');
  const tilt = (x, y, part) => group(part, 'matrix(1 .26 0 1 ' + x + ' ' + y + ')');
  const dot = (x, y, r = 1.5) => circle(x, y, r, 'fill="currentColor"');
  const pane = (body, width = 100, height = 86) =>
    rect(-5, 3, width, height, 6) +
    rect(0, 0, width, height, 6) +
    path('M0 16h' + width) +
    repeat(3, (i) => dot(9 + 7 * i, 8, 1)) +
    body;
  const page = (body) =>
    rect(-5, 3, 80, 90, 4) +
    path('M0 4Q0 0 4 0H58L80 22V88Q80 92 76 92H4Q0 92 0 88Z', fill) +
    path('M58 0v18q0 4 4 4h18') +
    body;
  const medallion = (x, y, part) =>
    move(at(x, y, circle(0, 0, 23, fill) + circle(0, 0, 19, faint) + part), 'pop');
  const tick = path('M-9 0l6 6 12-13', 'stroke-width="2.5"');
  const lens = (part) =>
    move(
      path('M134 97l27 26q4 5 9-1t-1-9l-27-25', fill) +
        circle(116, 77, 31, fill) +
        circle(116, 77, 26, thin) +
        at(116, 77, part),
      'scan',
    );
  const slab =
    path('M30 46l65-32 71 27v7l-65 32L30 53Z', fill) + path('M30 46l71 27 65-32m-65 32v7');
  const cube = path('M-22 0 0-11 22-2V21L0 32-22 23Z', fill) + path('M-22 0 0 9 22-2M0 9v23');
  const cloud = path('M-32 16a17 17 0 0 1 2-34 28 28 0 0 1 55-2A18 18 0 1 1 31 16Z', fill);
  const lock = rect(-13, -4, 26, 21, 4) + path('M-8-4v-5a8 8 0 0 1 16 0v5M0 6v5') + dot(0, 4, 2);
  const pen = move(
    group(
      path('M0 0l-8 22V85Q0 95 8 85V22Z', fill) + path('M-8 22H8M-8 74H8M-8 79H8M0 22v52M-3 9h6'),
      'translate(92 119) rotate(-139)',
    ),
    'slide',
  );
  const chart =
    repeat(4, (i) => rect(11 + 15 * i, 65 - [13, 29, 20, 38][i], 9, [13, 29, 20, 38][i], 1)) +
    path('M8 69H73');
  const globe =
    circle(0, 0, 39, fill) +
    ellipse(0, 0, 17, 39) +
    path('M-39 0h78M0-39v78M-33-20q33 12 66 0M-33 20q33-12 66 0');
  const plane =
    path('M96 92l82-36-29 62-18-13-16 13 2-16Z', fill) +
    path('M117 102l61-46-52 46 5 3m-5-3-11 16');
  const sheet = page(
    lines([28, 20], 11, 15) +
      path('M10 34h59', faint) +
      lines([45, 55, 34, 50], 19, 45, 10) +
      repeat(4, (i) => circle(11, 45 + i * 10, 1)),
  );
  const drawings = {
    review() {
      const rear = pane(lines([40, 55, 46, 53, 32], 11, 29), 79, 92);
      const front =
        rect(-5, 2, 72, 83, 4) + rect(0, 0, 74, 82, 4) + codeSign + lines([49, 38, 50, 30], 12, 44);
      return (
        group(rear, 'matrix(1 .29 0 1 75 10)') +
        group(front, 'matrix(1 .29 0 1 38 35)') +
        move(check(121, 118), 'pop')
      );
    },
    migration() {
      const tier =
        path('M-43 0v22a43 15 0 0 0 86 0V0Z', fill) +
        ellipse(0, 0, 43, 15) +
        dot(-29, 21) +
        dot(-22, 23.5) +
        path('M15 25q13-1 21-6', thin);
      return (
        at(
          87,
          35,
          at(0, 54, tier) +
            move(at(0, 27, tier), 'settle') +
            move(tier + group(ellipse(0, 0, 33, 10), '', faint), 'stack'),
        ) +
        path('M110 114H153Q162 114 162 105V68M152 78l10-10 10 10', 'stroke-width="2.2"') +
        path('M105 119H153Q167 119 167 106V93', dotted)
      );
    },
    design() {
      const symbols =
        rect(-24, -13, 21, 21, 2, '') + circle(9, 4, 9.5) + path('M-1-5l9-16 9 16Z', fill);
      return (
        path('M30 49v58m136-66v58m-65-20v56', dotted) +
        at(0, 53, slab) +
        move(at(0, 27, slab), 'settle') +
        move(slab + group(symbols, 'matrix(1 .38 -.92 .46 96 44)'), 'stack')
      );
    },
    debug() {
      const chip = pane(lines([15, 26, 19, 12], 10, 29) + lines([12, 23], 10, 66), 88, 83);
      const bug =
        rect(-9, -7, 18, 19, 8) +
        path(
          'M-5-7v-2a5 5 0 0 1 10 0v2m-8-6-3-4m9 4 3-4M0-1v13m-9-11h-6m6 5-6 5m6-15-6-5M9 1h6m-6 5 6 5M9-4l6-5',
        );
      return tilt(36, 17, chip) + lens(group(bug, 'rotate(-20)'));
    },
    api() {
      const box = cube + lines([6, 6], 6, 12, 5);
      return (
        path('M98 39v28L48 90m50-23 53 19m-103 4v6m103-10v6M98 67v38') +
        circle(98, 67, 4, fill) +
        at(98, 22, box) +
        at(43, 80, box) +
        at(151, 73, box) +
        move(at(98, 102, box), 'pop')
      );
    },
    notes() {
      return tilt(43, 15, sheet) + path('M109 122Q74 147 51 120', dotted) + move(plane, 'fly');
    },
    access() {
      const person =
        circle(0, -15, 4) + path('M-16-7Q0-2 16-7M0-4V6l-11 14M0 6l11 14', 'stroke-width="2.2"');
      return (
        tilt(
          42,
          11,
          pane(
            rect(10, 25, 30, 50, 3) + lines([19, 15, 20], 15, 34) + lines([20, 13], 15, 62),
            103,
            91,
          ),
        ) + move(at(117, 80, circle(0, 0, 36, fill) + circle(0, 0, 31, thin) + person), 'pop')
      );
    },
    frontend() {
      return (
        tilt(
          41,
          13,
          pane(
            rect(10, 26, 77, 17, 2) +
              rect(10, 52, 29, 23, 2) +
              path('M10 52l29 23M39 52 10 75', faint) +
              lines([31, 23, 27], 47, 55),
          ),
        ) + pen
      );
    },
    speed() {
      const dial =
        circle(-3, 3, 51, fill) +
        circle(0, 0, 51, fill) +
        circle(0, 0, 46, faint) +
        repeat(13, (i) =>
          group(path('M0-41v' + (i % 3 === 0 ? 9 : 4)), 'rotate(' + (i * 22.5 - 135) + ')'),
        ) +
        rect(-14, 22, 28, 9, 2) +
        path('M-8 25v3m5-3v3m6-3v3m5-3v3', thin);
      return tilt(
        97,
        74,
        dial + move(path('M-3-3L25-28 3 3Z', fill), 'turn') + circle(0, 0, 5, fill),
      );
    },
    tests() {
      const row = rect(0, 0, 11, 11, 2) + path('M2 5l3 3 6-8') + lines([36, 23], 19, 2, 6);
      return (
        tilt(
          53,
          14,
          rect(-5, 3, 84, 98, 6) +
            rect(0, 0, 84, 98, 6) +
            rect(7, 8, 70, 82, 2) +
            rect(24, -5, 34, 18, 5) +
            circle(41, 4, 3) +
            repeat(3, (i) => at(15, 23 + i * 22, row)),
        ) + move(check(139, 110), 'pop')
      );
    },
    git() {
      const branch =
        path('M25 0v62M25 44Q25 32 42 32T59 18V9') +
        repeat(3, (i) => circle(25, i * 31, 5, fill)) +
        circle(59, 9, 5, fill) +
        lines([20, 15], 37, 56);
      return (
        tilt(49, 12, rect(-5, 3, 91, 96, 8) + rect(0, 0, 91, 96, 8) + at(0, 16, branch)) +
        move(at(139, 91, cube), 'slide')
      );
    },
    shell() {
      return tilt(
        41,
        15,
        pane(
          path('M16 32l14 10-14 10M37 52h17', 'stroke-width="2.4"') +
            move(rect(61, 36, 9, 17, 1), 'pop') +
            lines([62, 36], 16, 65),
          114,
        ),
      );
    },
    deploy() {
      const rocket =
        path('M0-54Q28-35 15 18L0 24-15 18Q-28-35 0-54Z', fill) +
        path(
          'M-15 18l-14 14q-3-23 11-32M15 18l14 14q3-23-11-32M-15-32q15 7 30 0M-17 10q17 9 34 0',
        ) +
        circle(0, -12, 10) +
        circle(0, -12, 6, thin) +
        path('M-8 21q-2 12 8 23 10-11 8-23');
      return (
        path('M47 115l19-31m-3 50 23-40m-4 37 15-24', dotted) +
        move(group(rocket, 'translate(104 62) rotate(32)'), 'fly')
      );
    },
    container() {
      const crate = cube + path('M-14 3v20m6-17v20M8 5v19m6-22v20M-13-5 9 4', thin);
      return (
        at(0, 55, slab) +
        at(94, 61, crate) +
        at(69, 78, crate) +
        at(117, 81, crate) +
        move(at(93, 43, crate), 'settle')
      );
    },
    cloud() {
      return (
        path('M62 93V69h72v24M98 69v33', dotted) +
        at(62, 80, cube) +
        at(134, 80, cube) +
        at(98, 101, cube) +
        move(at(98, 56, cloud))
      );
    },
    security() {
      const shield = 'M0-49Q20-35 43-35V-5Q43 32 0 54Q-43 32-43-5V-35Q-20-35 0-49Z';
      return tilt(
        99,
        69,
        at(-6, 3, path(shield, fill)) +
          path(shield, fill) +
          group(path(shield, faint), 'scale(.85)') +
          move(lock, 'pop'),
      );
    },
    monitor() {
      return tilt(
        40,
        15,
        pane(
          path('M10 50h94M10 32h94M10 68h94', dotted) +
            move(path('M10 50h14l6-10 9 18 11-32 12 47 11-31 7 8h22') + dot(102, 50, 3), 'slide'),
          115,
        ),
      );
    },
    automation() {
      const gear =
        repeat(8, (i) =>
          group(path('M-4-21v-7H4v7', 'stroke-width="2"'), 'rotate(' + i * 45 + ')'),
        ) +
        circle(0, 0, 21, fill) +
        circle(0, 0, 10) +
        circle(0, 0, 15, faint);
      return (
        path('M47 37H149V106H47Z', dotted) +
        at(47, 37, cube) +
        at(149, 104, cube) +
        tilt(92, 68, circle(-4, 3, 38, fill) + circle(0, 0, 38, fill) + move(gear, 'turn'))
      );
    },
    docs() {
      const leaf = rect(0, 0, 58, 79, 3) + lines([31, 41, 37, 39, 31, 40, 38], 9, 14);
      return (
        path('M35 38V114l63 24 63-24V38L98 62Z', fill) +
        group(leaf, 'matrix(1 .38 0 1 40 30)') +
        move(group(leaf, 'matrix(1 -.38 0 1 98 52)'), 'settle') +
        path('M133 39v33l7-9 7 4V34Z', fill)
      );
    },
    writing() {
      return (
        tilt(43, 15, page(lines([28], 12, 18) + lines([54, 46, 50, 40, 27], 12, 33, 10))) + pen
      );
    },
    edit() {
      const copy = lines([54, 39, 55, 44, 53, 39], 12, 33, 9);
      return (
        tilt(
          43,
          15,
          page(lines([31], 12, 17) + copy + path('M21 51h49M31 60h28', 'stroke-width="3"')),
        ) +
        move(
          group(
            rect(-14, -27, 28, 54, 4) + path('M-14 1h28M-14 8h28M-14-17h28'),
            'translate(135 87) rotate(31)',
          ),
          'slide',
        )
      );
    },
    translate() {
      const plate = path(
        'M7 0H68Q74 0 74 6V59Q74 65 68 65H26L10 78V65H7Q0 65 0 58V7Q0 0 7 0Z',
        fill,
      );
      return (
        tilt(29, 17, plate + path('M16 50 31 15 46 50M22 38H40')) +
        move(
          group(
            plate + path('M18 21h38M37 11v10M47 21Q42 43 19 53M26 29Q36 47 55 53'),
            'matrix(1 -.26 0 1 88 66)',
          ),
          'slide',
        )
      );
    },
    research() {
      return (
        tilt(39, 15, sheet) + lens(lines([22, 31, 25, 30], -15, -11, 7) + path('M-14 13H5', faint))
      );
    },
    summary() {
      return (
        tilt(52, 11, sheet) +
        tilt(38, 19, sheet) +
        move(tilt(73, 56, rect(0, 0, 83, 56, 5) + lines([30, 61, 42, 54], 11, 12, 10)))
      );
    },
    calendar() {
      return (
        tilt(
          43,
          14,
          rect(-5, 3, 106, 91, 7) +
            rect(0, 0, 106, 91, 7) +
            path('M0 23H106') +
            repeat(4, (i) => rect(14 + i * 23, -6, 6, 19, 3)) +
            repeat(20, (i) => rect(10 + (i % 5) * 18, 32 + Math.floor(i / 5) * 14, 12, 8, 1)),
        ) + move(check(144, 108), 'pop')
      );
    },
    email() {
      return tilt(
        41,
        15,
        rect(0, 26, 113, 67, 3) +
          path('M0 26 57-6 113 26Z', fill) +
          move(rect(14, 8, 85, 57, 4) + lines([31, 64, 53, 56], 25, 18, 9)) +
          path('M0 26 56 67 113 26V93H0Z', fill) +
          path('M0 93 42 57M113 93 70 57'),
      );
    },
    tasks() {
      const card = rect(0, 0, 25, 23, 3) + lines([16, 11], 4, 6, 5) + dot(6, 17, 1);
      return tilt(
        40,
        16,
        pane(
          path('M39 16v70M74 16v70', faint) +
            at(9, 24, card) +
            at(9, 52, card) +
            at(44, 24, card) +
            move(at(79, 24, card), 'slide'),
          113,
        ),
      );
    },
    slides() {
      return tilt(
        44,
        13,
        path('M51 60v48M21 110l30-27 30 27') +
          rect(0, 0, 102, 72, 3) +
          rect(-4, -2, 110, 8, 2) +
          rect(-4, 69, 110, 7, 2) +
          lines([38, 27, 35, 23], 53, 21, 9) +
          circle(27, 37, 17) +
          move(path('M31 33V16a17 17 0 0 1 17 17Z', fill), 'pop'),
      );
    },
    sheets() {
      return tilt(
        39,
        14,
        pane(
          repeat(5, (i) => path('M10 ' + (26 + i * 12) + 'h94', thin)) +
            repeat(5, (i) => path('M' + (10 + i * 23.5) + ' 26v48', thin)) +
            move(rect(33.5, 38, 47, 24, 1, 'stroke-width="2.6"') + dot(80.5, 62, 3), 'pop'),
          114,
        ),
      );
    },
    charts() {
      const bar = (h) =>
        path('M0 0l-10-4v-' + h + 'l10-5 10 4v' + h + 'Z', fill) +
        path('M0 0v-' + h + 'l10-5m-10 5-10-4');
      return (
        at(0, 54, slab) +
        at(63, 99, bar(26)) +
        at(88, 108, bar(46)) +
        at(113, 117, bar(65)) +
        move(at(138, 107, bar(81))) +
        path('M51 59 112 19H93M112 19 108 37')
      );
    },
    reports() {
      return (
        tilt(47, 12, page(lines([32, 18], 11, 13) + chart + lines([54], 12, 78))) +
        move(check(132, 108), 'pop')
      );
    },
    prompt() {
      return (
        tilt(38, 14, pane(lines([68, 43, 54], 11, 30, 9) + path('M12 61l8 6-8 6M26 73h15'))) +
        move(
          tilt(
            92,
            61,
            path('M0 0H69V41H22L9 53V41H0Z', fill) + repeat(3, (i) => dot(19 + 15 * i, 20, 2.7)),
          ),
          'pop',
        )
      );
    },
    ai() {
      const nodes = [
        [29, 44, 59],
        [21, 38, 55, 72],
        [35, 55],
      ];
      const wires = nodes
        .slice(1)
        .map((col, i) =>
          col
            .map((y) =>
              nodes[i]
                .map((from) => path('M' + i * 43 + ' ' + from + 'l43 ' + (y - from), faint))
                .join(''),
            )
            .join(''),
        )
        .join('');
      return tilt(
        55,
        11,
        wires +
          nodes
            .map((col, i) => move(col.map((y) => circle(i * 43, y, 6, fill)).join(''), 'pop'))
            .join('') +
          path('M-8 83H94M-8 88H61', dotted),
      );
    },
    agent() {
      const head =
        rect(-5, 3, 86, 60, 15) +
        rect(0, 0, 86, 60, 15) +
        rect(10, 12, 66, 34, 10) +
        path('M43 0v-14M-5 21h-7v21h7M86 21h7v21h-7') +
        circle(43, -17, 4, fill) +
        move(rect(25, 21, 5, 15, 2) + rect(56, 21, 5, 15, 2), 'pop');
      return at(0, 52, slab) + tilt(56, 30, head);
    },
    image() {
      const picture =
        rect(0, 0, 99, 76, 4) +
        rect(8, 8, 83, 54, 2) +
        circle(27, 23, 6) +
        path('M8 53l25-18 15 10 19-21 24 22M48 45l12 9');
      return tilt(61, 13, picture) + move(tilt(34, 34, picture), 'slide');
    },
    video() {
      const strip = repeat(7, (i) => rect(i * 16 + 5, 4, 8, 6, 1));
      return tilt(
        42,
        17,
        rect(-5, 3, 114, 82, 4) +
          rect(0, 0, 114, 82, 4) +
          strip +
          at(0, 68, strip) +
          rect(7, 15, 100, 52, 3) +
          move(path('M47 26V56L73 41Z', fill), 'pop'),
      );
    },
    audio() {
      return tilt(
        42,
        18,
        pane(
          move(
            [8, 19, 33, 16, 41, 53, 30, 9, 26, 13, 6]
              .map((h, i) => rect(13 + i * 8.6, 50 - h / 2, 3.5, h, 1.5))
              .join(''),
            'pop',
          ),
          116,
        ),
      );
    },
    mobile() {
      return (
        tilt(
          65,
          12,
          rect(-5, 3, 61, 107, 10) +
            rect(0, 0, 61, 107, 10) +
            rect(5, 6, 51, 95, 6) +
            path('M22 10h17M21 96h19') +
            rect(11, 19, 39, 27, 4) +
            lines([34, 26, 38], 11, 57, 7),
        ) +
        move(
          tilt(103, 77, rect(0, 0, 53, 26, 5) + circle(12, 13, 6) + lines([23, 15], 23, 10)),
          'slide',
        )
      );
    },
    web() {
      return (
        tilt(45, 12, pane(lines([20, 12, 19], 10, 31) + rect(10, 58, 19, 14, 2), 103, 89)) +
        move(group(globe, 'translate(114 81) rotate(22)'), 'turn')
      );
    },
    files() {
      return tilt(
        43,
        16,
        path('M0 12H36L48 24H105V91H0Z', fill) +
          move(rect(8, 6, 88, 69, 3) + lines([44, 65, 51], 18, 17)) +
          path('M0 91 10 38H118L105 91Z', fill) +
          lines([30, 19], 19, 53),
      );
    },
    code() {
      return (
        tilt(43, 14, pane(at(2, 13, codeSign) + lines([75, 36, 58], 13, 56, 9), 109, 89)) +
        medallion(144, 98, path('M-4-8l-8 8 8 8M4-8l8 8-8 8'))
      );
    },
    tools() {
      const slider = (y, x) =>
        path('M14 ' + y + 'h74') + circle(x, y, 7, fill) + circle(x, y, 3, faint);
      return tilt(
        49,
        12,
        rect(-5, 3, 101, 94, 7) +
          rect(0, 0, 101, 94, 7) +
          slider(23, 31) +
          move(slider(47, 67), 'slide') +
          slider(71, 48),
      );
    },
    other() {
      return (
        tilt(
          51,
          19,
          rect(-7, 5, 90, 80, 6) +
            rect(0, 0, 90, 80, 6) +
            path('M0 17h90M11 9h4m5 0h4') +
            lines([63, 39, 63, 39], 12, 29, 12),
        ) + move(check(137, 110), 'pop')
      );
    },
  };

  // Glyphs have their own geometry so they remain legible at 16–24 px.
  const icons = {
    review:
      circle(6, 5, 2.3) +
      circle(6, 19, 2.3) +
      circle(18, 19, 2.3) +
      path('M6 7.3v9.4M18 16.7V9a4 4 0 0 0-4-4h-3m3-3-3 3 3 3'),
    migration: ellipse(12, 5, 8, 3) + path('M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0'),
    design: path('M2 7 12 2l10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5'),
    debug:
      rect(6, 7, 12, 14, 6, '') +
      path(
        'M9 7V6a3 3 0 0 1 6 0v1M9 4 7 2m8 2 2-2M6 14H2m16 0h4M7 10 3 7m14 3 4-3M7 18l-4 3m14-3 4 3M12 13v8',
      ),
    api:
      rect(9, 2, 6, 6, 1, '') +
      rect(2, 16, 6, 6, 1, '') +
      rect(16, 16, 6, 6, 1, '') +
      path('M5 16v-4h14v4M12 8v4'),
    notes: path('M4 3h10l5 5v13H4ZM14 3v6h5M8 13h7M8 17h5'),
    access: circle(12, 12, 10) + circle(12, 6, 1) + path('M6 9q6 2 12 0M12 10v4l-3 4m3-4 3 4'),
    frontend:
      path('M3 21 7 8l8-4 5 5-4 8ZM3 21l7-7M13 5l6 6M15 4l2-2 5 5-2 2') + circle(11, 13, 1.8),
    speed: path('M4 19a10 10 0 1 1 16 0ZM12 15l5-6M5 12h1m6-7v1m7 6h-1') + circle(12, 15, 1.4),
    tests: circle(12, 12, 10) + path('M7 12l3 3 7-7'),
    git:
      circle(6, 5, 2.5) +
      circle(6, 19, 2.5) +
      circle(18, 5, 2.5) +
      path('M6 8v8M18 8q0 5-6 5t-6 4'),
    shell: rect(2, 4, 20, 16, 3, '') + path('M6 9l3 3-3 3M12 15h5'),
    deploy:
      path('M8 15Q10 4 21 3q-1 11-12 13ZM10 9 6 9 3 13l5 1m7 0 0 4-4 3-1-5M6 17l-3 4') +
      circle(16, 8, 1.4),
    container: path('M3 7 12 2l9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M8 5l9 5'),
    cloud: path('M6 19a4.5 4.5 0 0 1 0-9 6.5 6.5 0 0 1 13-1 5.2 5.2 0 0 1-2 10Z'),
    security: path('M12 2Q8 5 4 5v6q0 6 8 11 8-5 8-11V5q-4 0-8-3ZM9 12l2 2 5-5'),
    monitor: path('M2 12h5l3-9 4 18 3-9h5'),
    automation:
      circle(12, 12, 7) +
      circle(12, 12, 2.5) +
      path('M12 5V2m0 20v-3M5 12H2m20 0h-3M7 7 5 5m12 12 2 2M7 17l-2 2M17 7l2-2'),
    docs: path('M2 4q6-1 10 2 4-3 10-2v15q-6-1-10 2-4-3-10-2ZM12 6v15'),
    writing: path('M3 21 4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20ZM14 6l4 4'),
    edit: path('M16 20H8l-6-6L14 2l8 8-10 10M8 8l8 8M15 20h7'),
    translate: path('M2 6h12M8 3v3M11 6q-1 8-8 11M5 9q2 4 6 6M12 21l5-12 5 12M14 17h6'),
    research: circle(10, 10, 7) + path('M15 15l6 6M7 9h6m-6 3h4'),
    summary: path('M3 4h18M3 9h13M3 14h8M3 19h5M14 17l3 3 5-6'),
    calendar: rect(3, 5, 18, 16, 2, '') + path('M3 10h18M8 3v4m8-4v4M7 14h2m3 0h2m-7 3h2'),
    email: rect(2, 4, 20, 16, 3, '') + path('M3 6l9 7 9-7M3 19l6-8m12 8-6-8'),
    tasks: rect(2, 3, 20, 18, 3, '') + path('M7 8v8m5-8v4m5-4v7'),
    slides: rect(3, 4, 18, 13, 2, '') + path('M12 17v4m0-4 5 4m-5-4-5 4M7 13l4-4 3 3 3-4'),
    sheets: rect(3, 3, 18, 18, 2, '') + path('M3 9h18M3 15h18M9 3v18M15 9v12'),
    charts: path('M3 3v18h18M8 16v-5m5 5V5m5 11V8'),
    reports: path('M5 2h10l5 5v15H5ZM9 17v-4m3.5 4V8m3.5 9v-6'),
    prompt: path('M3 4h18v14H9l-6 4ZM7 8l3 3-3 3M13 14h4'),
    ai:
      circle(4, 12, 2) +
      circle(12, 5, 2) +
      circle(20, 12, 2) +
      circle(12, 19, 2) +
      path('M6 11l4-5m4 0 4 5m0 2-4 5m-4 0-4-5M12 7v10'),
    agent: rect(4, 7, 16, 13, 4, '') + path('M12 7V3h-2M9 12v3m6-3v3M2 12v3m20-3v3'),
    image: rect(3, 3, 18, 18, 3, '') + circle(8, 8, 1.7) + path('M3 17l5-4 4 3 5-6 4 5'),
    video: rect(2, 5, 14, 14, 2, '') + path('M16 10l6-4v12l-6-4Z'),
    audio: path('M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4'),
    mobile: rect(6, 2, 12, 20, 3, '') + path('M10 5h4m-3 14h2'),
    web: circle(12, 12, 10) + ellipse(12, 12, 4, 10) + path('M2 12h20'),
    files: path('M2 5h8l2 3h10v12H2Z'),
    code: path('M7 6 2 12l5 6m10-12 5 6-5 6M14 3l-4 18'),
    tools:
      path('M3 6h3m5 0h10M3 12h10m5 0h3M3 18h5m5 0h8') +
      circle(8.5, 6, 2.5) +
      circle(15.5, 12, 2.5) +
      circle(10.5, 18, 2.5),
    other: path('M3 4h18M3 9h12M3 14h18M3 19h12'),
  };
  function svg(id, small = false, animate = false) {
    const key = valid(id) ? id : 'other';
    const classes = small ? 'skill-glyph' : animate ? 'skill-art art-open' : 'skill-art';
    const box = small ? '24 24' : '196 160';
    const body = small ? icons[key] : ground + drawings[key]();
    return (
      '<svg class="' +
      classes +
      '" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" viewBox="0 0 ' +
      box +
      '" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
      body +
      '</svg>'
    );
  }
  return Object.freeze({ names, choose, svg });
})();
