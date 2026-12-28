/*
 * ETHOS interface. Draws the inputs once per case structure, then only syncs
 * values, so typing never loses focus. Results are redrawn after every change.
 * User text is always inserted as text, never as HTML.
 */
(function () {
  'use strict';
  const { evaluate, applies, LABELS, RULES, RECOMMENDATIONS } = ETHOS.engine;
  const S = ETHOS.state;

  const SCENARIOS = {
    av: 'AV expansion', restructuring: 'Restructuring', recruitment: 'AI recruitment', custom: 'Custom'
  };
  const QUESTIONS = {
    utility: 'Do total benefits outweigh total harms?',
    rights: 'Are rights and duties to people respected?',
    justice: 'Are gains, burdens and a voice shared fairly?'
  };
  const OUTCOME_ICON = { hold: 'opposes', defer: 'opposes', revise: 'mixed', incomplete: 'insufficient', pause: 'pause', support: 'supports' };
  const ICONS = {
    supports: 'M5 12.5l4.5 4.5L19 7.5',
    opposes: 'M7 7l10 10M17 7L7 17',
    mixed: 'M12 6.5v7M12 17v.5',
    insufficient: 'M9 9.5a3 3 0 1 1 4.3 2.7c-.9.45-1.3 1-1.3 1.8M12 17v.5',
    pause: 'M9.5 8v8M14.5 8v8'
  };

  const cases = {};
  Object.keys(SCENARIOS).forEach((key) => { cases[key] = S.load(key); });
  let current = 'av';
  let bindings = [];
  let missing = [];
  let checklistOpen = false;
  let spoken = '';

  // Fields the person has used. A blank field is highlighted only after that,
  // so a new case does not open covered in errors.
  const used = {};
  Object.keys(SCENARIOS).forEach((key) => { used[key] = new Set(); });

  const $ = (id) => document.getElementById(id);
  const state = () => cases[current];
  const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const idFor = (path) => 'f-' + path.replace(/\./g, '-');

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    });
    el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
    return el;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const draw = (type, attributes) => {
      const el = document.createElementNS(ns, type);
      Object.entries(Object.assign({ fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, attributes))
        .forEach(([k, v]) => el.setAttribute(k, v));
      svg.append(el);
    };
    draw('circle', { cx: 12, cy: 12, r: 10.5, 'stroke-width': 1.8 });
    draw('path', { d: ICONS[name] });
    return svg;
  }

  // ---------------------------------------------------------------- Changes

  function change(path, value) {
    cases[current] = S.set(state(), path, value);
    used[current].add(path);
    refresh();
  }

  function restructure(next, focusId) {
    cases[current] = next;
    buildInputs();
    refresh();
    if (focusId && $(focusId)) $(focusId).focus();
  }

  // ---------------------------------------------------------------- Input controls

  const bind = (fn) => { bindings.push(fn); };

  function showWhen(el, condition) {
    bind(() => { el.hidden = !condition(state()); });
    return el;
  }

  function removeRow(collection, index, focusId) {
    // Later rows move up, so what was used no longer matches by position.
    used[current].forEach((path) => { if (path.startsWith(collection + '.')) used[current].delete(path); });
    restructure(S.remove(state(), collection, index), focusId);
  }

  function field(path, label, control, help) {
    const id = idFor(path);
    control.id = id;
    control.dataset.path = path;
    const helpEl = help ? h('p', { class: 'help', id: id + '-help' }, help) : null;
    if (helpEl) control.setAttribute('aria-describedby', helpEl.id);
    bind(() => {
      const value = S.get(state(), path);
      if (value !== undefined && control.value !== value) control.value = value;
    });
    return h('div', { class: 'field' }, h('label', { for: id }, label), control, helpEl);
  }

  const text = (path, label, help) =>
    field(path, label, h('input', { type: 'text', oninput: (e) => change(path, e.target.value) }), help);

  const area = (path, label, help) =>
    field(path, label, h('textarea', { rows: 4, oninput: (e) => change(path, e.target.value) }), help);

  function choose(path, label, table, help) {
    const select = h('select', { onchange: (e) => change(path, e.target.value) },
      h('option', { value: '' }, 'Select…'),
      Object.entries(table).map(([value, name]) => h('option', { value }, name)));
    return field(path, label, select, help);
  }

  function check(path, label) {
    const box = h('input', { type: 'checkbox', id: idFor(path), onchange: (e) => change(path, e.target.checked) });
    bind(() => { box.checked = !!S.get(state(), path); });
    return h('label', { class: 'check' }, box, label);
  }

  function live(tag, className, read) {
    const el = h(tag, { class: className });
    bind(() => { el.textContent = read(state()); });
    return el;
  }

  function group(key, title, now, open, ...children) {
    return h('details', { id: 'group-' + key, open },
      h('summary', {}, h('span', { class: 'title' }, title), live('span', 'now', now)),
      h('div', { class: 'fields' }, children));
  }

  const labelOf = (table, value) => table[value] || 'Not selected';

  // ---------------------------------------------------------------- Input sections

  function stakeholderRow(s, i) {
    const at = 'stakeholders.' + i + '.';
    return h('details', { class: 'item', id: 'stakeholder-' + i, open: !s.name || !s.impact || !s.voice },
      h('summary', {},
        live('span', '', (st) => cap(st.stakeholders[i].name.trim() || 'New group')),
        live('span', 'now', (st) => labelOf(LABELS.impact, st.stakeholders[i].impact) + (st.stakeholders[i].vulnerable ? ', vulnerable' : ''))),
      h('div', { class: 'fields' },
        text(at + 'name', 'Group name'),
        choose(at + 'impact', 'Anticipated impact', LABELS.impact),
        check(at + 'vulnerable', 'This group is vulnerable'),
        choose(at + 'voice', 'Voice in the decision', LABELS.voice,
          'Meaningful consultation means the group was consulted and its concerns were answered or changed the plan. It does not mean consent.'),
        showWhen(text(at + 'voiceReason', 'Why is voice not applicable?', 'Required. A harmed group is still treated as having had no say.'),
          (st) => st.stakeholders[i].voice === 'na'),
        text(at + 'detail', 'Impact detail (optional)'),
        h('button', { type: 'button', onclick: () => removeRow('stakeholders', i, 'add-stakeholder') }, 'Remove this group')));
  }

  function safeguardRow(s, i) {
    const at = 'safeguards.' + i + '.';
    const status = () => choose(at + 'status', 'Simulated status', LABELS.safeguard);
    const reconfirm = showWhen(h('p', { class: 'note' }, 'Verified for an earlier scope or wording. Reconfirm it.'),
      (st) => !!(st.safeguards[i] && st.safeguards[i].reconfirm));
    if (!s.fixed) {
      return h('details', { class: 'item', id: 'safeguard-' + i, open: true },
        h('summary', {}, live('span', '', (st) => st.safeguards[i].name.trim() || 'New condition')),
        h('div', { class: 'fields' },
          text(at + 'name', 'Condition'),
          text(at + 'effect', 'Intended effect'),
          text(at + 'verification', 'What would still need verifying?'),
          status(), reconfirm,
          h('button', { type: 'button', onclick: () => removeRow('safeguards', i, 'add-safeguard') }, 'Remove this condition')));
    }
    const row = h('div', { class: 'item', role: 'group', 'aria-label': s.name },
      h('h3', {}, s.name),
      showWhen(h('p', { class: 'help' }, 'Required for a restricted pilot. It does not apply to a full rollout.'), (st) => !applies(s, st.scope)),
      h('p', { class: 'help' }, s.effect + '. ' + s.verification + '.'),
      status(), reconfirm);
    bind(() => row.classList.toggle('idle', !applies(s, state().scope)));
    return row;
  }

  function buildInputs() {
    const s = state();
    const custom = s.preset === 'custom';
    const wide = window.matchMedia('(min-width: 1000px)').matches;
    const wasOpen = {};
    document.querySelectorAll('#inputs details').forEach((d) => { wasOpen[d.id] = d.open; });
    const keep = $('inputs').dataset.scenario === current;
    const open = (key, first) => (keep && ('group-' + key) in wasOpen ? wasOpen['group-' + key] : first);
    bindings = [];

    const concern = (part) => (st) => ['material', 'severe'].includes(st[part].status);

    const sections = [
      h('div', { class: 'rail-head' }, h('h2', { id: 'inputs-label' }, 'Case inputs'), h('p', { class: 'help' }, 'The assessment updates as you edit')),

      group('decision', 'Decision and scope', (st) => labelOf(LABELS.scope, st.scope).split(' or ')[0], open('decision', wide),
        text('title', 'Decision title'),
        area('description', 'What is proposed?'),
        choose('scope', 'Scope', LABELS.scope, 'Changing scope resets evidence to unknown, and verified safeguards need reconfirming.'),
        showWhen(h('div', { class: 'fields' },
          custom ? null : h('p', { class: 'note' }, 'This pilot text is a fictional draft. Edit it to propose your own.'),
          area('pilot.exclusions', 'Which exposures are excluded?'),
          area('pilot.controls', 'Which controls apply?'),
          area('pilot.criteria', 'What must be shown before expanding?'),
          h('p', { class: 'help' }, 'ETHOS flags only blank or placeholder text. It cannot judge whether a pilot would be adequate in the real world.')),
        (st) => st.scope === 'pilot'),
        h('div', { class: 'row3', role: 'group', 'aria-label': 'Optional financial or operational estimate' },
          text('estimate.value', 'Estimate'), text('estimate.unit', 'Unit'), text('estimate.period', 'Per')),
        h('p', { class: 'help', id: 'estimate-help' }, 'Optional context, never used in the assessment. Enter the number alone, such as 20, then a unit such as million USD.')),

      group('stakeholders', 'Stakeholders', (st) => st.stakeholders.length + (st.stakeholders.length === 1 ? ' group' : ' groups'), open('stakeholders', wide && custom),
        h('p', { class: 'help' }, 'Include affected groups beyond the decision-maker.'),
        s.stakeholders.map(stakeholderRow),
        h('button', { type: 'button', id: 'add-stakeholder', onclick: () => {
          const next = S.addStakeholder(state());
          restructure(next, idFor('stakeholders.' + (next.stakeholders.length - 1) + '.name'));
        } }, 'Add a group')),

      group('welfare', 'Overall welfare', (st) => 'Benefit ' + labelOf(LABELS.magnitude, st.welfare.benefit).toLowerCase() + ', harm ' + labelOf(LABELS.magnitude, st.welfare.harm).toLowerCase(), open('welfare', wide),
        h('div', { class: 'pair' },
          choose('welfare.benefit', 'Total benefit', LABELS.magnitude),
          choose('welfare.harm', 'Total harm', LABELS.magnitude)),
        h('p', { class: 'help' }, 'A judgment across people, society and business, not only money.'),
        area('welfare.rationale', 'Why these estimates?'),
        showWhen(area('welfare.lowHarmReason', 'Why is total harm low when a group faces severe harm?'),
          (st) => st.welfare.harm === 'low' && st.stakeholders.some((x) => x.impact === 'severe_harm'))),

      group('rights', 'Rights', (st) => labelOf(LABELS.rights, st.rights.status), open('rights', false),
        choose('rights.status', 'Rights concern', LABELS.rights),
        showWhen(h('div', { class: 'fields' },
          text('rights.duty', 'Right or duty at stake'),
          text('rights.holder', 'Whose right is it?'),
          area('rights.explanation', 'How does the decision affect it?')), concern('rights'))),

      group('fairness', 'Fairness', (st) => labelOf(LABELS.fairness, st.fairness.status), open('fairness', false),
        choose('fairness.status', 'Fairness concern', LABELS.fairness),
        area('fairness.explanation', 'Who gains, and who bears the burden?'),
        showWhen(text('fairness.groups', 'Groups carrying the burden'), concern('fairness'))),

      group('evidence', 'Evidence', (st) => labelOf(LABELS.evidence, st.evidence.status), open('evidence', false),
        choose('evidence.status', 'Evidence for this scope', LABELS.evidence, 'An assumption you state. ETHOS does not check it.'),
        showWhen(h('p', { class: 'note' }, 'The scope changed, so evidence is now unknown. Reassess it for this scope.'), (st) => !!st.evidence.reconfirm),
        area('evidence.note', 'What is this based on?')),

      group('safeguards', 'Safeguards', (st) => {
        if (st.conditions.mode !== 'identified') return labelOf(LABELS.conditions, st.conditions.mode).replace('No further required conditions identified', 'None required');
        const active = st.safeguards.filter((x) => applies(x, st.scope));
        return active.filter((x) => x.status === 'verified').length + ' of ' + active.length + ' satisfied';
      }, open('safeguards', false),
        h('p', { class: 'help' }, 'Simulated statuses. Marking one verified closes only that condition. If it would change the harm, rights, fairness or evidence, update those inputs yourself.'),
        custom ? choose('conditions.mode', 'Conditions this decision requires', LABELS.conditions) : null,
        custom ? showWhen(area('conditions.note', 'Why are no further conditions required?'), (st) => st.conditions.mode === 'none') : null,
        showWhen(h('div', { class: 'fields' }, s.safeguards.map(safeguardRow)), (st) => st.conditions.mode === 'identified' && st.safeguards.length > 0),
        custom ? h('button', { type: 'button', id: 'add-safeguard', onclick: () => {
          const next = S.addSafeguard(state());
          restructure(next, idFor('safeguards.' + (next.safeguards.length - 1) + '.name'));
        } }, 'Add a required condition') : null)
    ];
    $('inputs').replaceChildren(...sections);
    ['value', 'unit', 'period'].forEach((part) => $('f-estimate-' + part).setAttribute('aria-describedby', 'estimate-help'));
    $('inputs').dataset.scenario = current;
  }

  // ---------------------------------------------------------------- Results

  // The control that settles a missing item.
  function targetFor(path) {
    if (path === 'stakeholders') {
      // No group has both a name and an impact: find the first gap across all groups.
      const gaps = missing.map((m) => m.field).filter((f) => f.startsWith('stakeholders.'));
      const first = gaps.find((f) => /\.(name|impact)$/.test(f)) || gaps[0];
      return first ? idFor(first) : 'add-stakeholder';
    }
    if (path === 'conditions.mode' && state().conditions.mode === 'identified') return 'add-safeguard';
    return idFor(path);
  }

  function goTo(path) {
    const target = $(targetFor(path));
    if (!target) return;
    for (let el = target.parentElement; el; el = el.parentElement) if (el.tagName === 'DETAILS') el.open = true;
    target.focus();
    target.scrollIntoView({ block: 'center' });
  }

  function drawRecommendation(r, s) {
    const box = $('recommendation');
    box.dataset.id = r.id;
    box.replaceChildren(
      h('div', { class: 'meta' },
        h('p', { class: 'case' }, (s.title.trim() || 'Untitled decision') + ' (' + (LABELS.scope[s.scope] || 'scope not selected').toLowerCase() + ')'),
        r.open.length ? h('a', { href: '#conditions' }, r.open.length + (r.open.length === 1 ? ' condition' : ' conditions') + ' still open') : null),
      h('h2', { id: 'rec-label' }, icon(OUTCOME_ICON[r.id]), h('span', {}, h('span', { class: 'sr' }, 'Recommendation: '), r.label)),
      h('p', {}, r.reason),
      h('p', {}, h('strong', {}, 'Next: '), r.nextAction),
      h('p', { class: 'trace' }, 'Priority ' + r.priority.slice(1) + ' of 6: ' + r.ruleText));
  }

  function drawAgreement(a) {
    $('agreement').hidden = !a;
    if (a) $('agreement').replaceChildren(h('h2', { id: 'agree-label' }, a.headline), h('p', {}, cap(a.text)));
  }

  // Contradictions are always shown in full.
  function drawWarnings(warnings) {
    $('warnings').hidden = !warnings.length;
    $('warnings').replaceChildren(h('h2', { id: 'warn-label' }, 'Please review'), h('ul', { class: 'plain' }, warnings.map((w) => h('li', {}, w))));
  }

  const PARTS = [
    ['Decision and scope', /^(title|description|scope|pilot)/], ['Stakeholders', /^stakeholders/], ['Overall welfare', /^welfare/],
    ['Rights', /^rights/], ['Fairness', /^fairness/], ['Evidence', /^evidence/], ['Safeguards', /^(conditions|safeguards)/]
  ];

  // A few gaps are listed directly. Many are grouped by section, with the full list one step away.
  function drawGuide() {
    if ($('checklist')) checklistOpen = $('checklist').open;
    const count = missing.length;
    const items = () => h('ul', { class: 'links' }, missing.map((m) => h('li', {}, h('button', { type: 'button', onclick: () => goTo(m.field) }, m.message))));
    const title = current === 'custom' && count > 4 ? 'Build your case' : count === 1 ? '1 required item is missing' : count + ' required items are missing';
    $('guide').hidden = !count;
    $('guide').replaceChildren(h('h2', { id: 'guide-label' }, title), ...(count <= 4 ? [items()] : [
      h('p', {}, 'Complete these sections in any order. Choose Unknown wherever you are not sure.'),
      h('ul', { class: 'steps' }, PARTS.map(([name, pattern]) => {
        const gaps = missing.filter((m) => pattern.test(m.field));
        return gaps.length ? h('li', {}, h('button', { type: 'button', onclick: () => goTo(gaps[0].field) },
          h('span', {}, name), h('span', { class: 'count' }, gaps.length + ' to do'))) : null;
      })),
      h('details', { id: 'checklist', open: checklistOpen },
        h('summary', {}, 'Show all ' + count + ' items'), items())
    ]));
  }

  function drawLenses(lenses) {
    $('lenses').replaceChildren(...lenses.map((l) => h('article', { class: 'lens' },
      h('h2', {}, l.name),
      h('p', { class: 'stance ' + l.stance }, icon(l.stance), l.label),
      h('p', { class: 'question' }, QUESTIONS[l.lens]),
      h('p', { class: 'text' }, l.text),
      h('p', { class: 'trace' }, 'Rule ' + l.rule + ': ' + l.ruleText))));
  }

  function drawTradeoffs(r, s) {
    const e = s.estimate;
    const estimate = e.value.trim() ? [e.value.trim(), e.unit.trim(), e.period.trim() && 'per ' + e.period.trim()].filter(Boolean).join(' ') : 'None entered';
    const harm = r.harms.length ? r.harms.map((x) => x.name + ' (' + x.impact.toLowerCase() + ')').join('; ') : 'No harmed group recorded';
    $('tradeoffs').replaceChildren(
      h('h2', { id: 'trade-label' }, 'Tradeoffs'),
      h('p', {}, r.tradeoff),
      h('div', { class: 'sides' },
        h('div', {}, 'Financial or operational estimate', h('strong', {}, estimate), h('p', { class: 'help' }, 'Assumed. Does not affect the assessment.')),
        h('div', {}, 'People harmed', h('strong', {}, cap(harm)), h('p', { class: 'help' }, 'Assumed. Feeds the fairness and severe-harm checks.'))),
      h('table', {},
        h('thead', {}, h('tr', {}, ['Affected group', 'Impact', 'Vulnerable', 'Voice', 'Detail'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, s.stakeholders.map((x) => {
          const bad = x.impact === 'harm' || x.impact === 'severe_harm';
          const mark = bad ? '▼ ' : x.impact === 'benefit' || x.impact === 'strong_benefit' ? '▲ ' : x.impact === 'neutral' ? '● ' : '? ';
          return h('tr', {},
            h('th', { scope: 'row' }, cap(x.name.trim() || 'Unnamed group')),
            h('td', { 'data-label': 'Impact', class: 'impact' + (bad ? ' bad' : '') }, h('span', { 'aria-hidden': 'true' }, mark), labelOf(LABELS.impact, x.impact)),
            h('td', { 'data-label': 'Vulnerable' }, x.vulnerable ? 'Yes' : 'No'),
            h('td', { 'data-label': 'Voice' }, labelOf(LABELS.voice, x.voice)),
            h('td', { 'data-label': 'Detail' }, x.detail.trim() || 'None given'));
        }))));
  }

  function drawConditions(r) {
    const block = (title, items) => (items.length ? h('div', {}, h('h3', {}, title), h('ul', { class: 'plain' }, items.map((t) => h('li', {}, cap(t))))) : null);
    $('conditions').replaceChildren(...[
      h('h2', { id: 'cond-label' }, 'Before going further'),
      r.open.length
        ? h('ul', { class: 'open' }, r.open.map((o) => h('li', {}, h('span', {}, o.text), h('span', { class: 'status' }, o.status))))
        : h('p', {}, 'No condition is open on the facts entered.'),
      block('Remaining uncertainty', r.residual),
      h('div', {}, h('h3', {}, 'Accountability'), h('p', {}, r.accountability))
    ].filter(Boolean));
    $('monitoring').hidden = !r.monitoring.length;
    $('monitoring-list').replaceChildren(...r.monitoring.map((t) => h('li', {}, cap(t))));
  }

  // Runs without redrawing the results, so leaving a field never disturbs a click elsewhere.
  function markGaps() {
    const gaps = new Set(missing.map((m) => m.field));
    document.querySelectorAll('#inputs [data-path]').forEach((el) => {
      if (gaps.has(el.dataset.path) && used[current].has(el.dataset.path)) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
    });
  }

  function refresh() {
    const s = state();
    const result = evaluate(s);
    bindings.forEach((sync) => sync());

    missing = result.missing;
    markGaps();

    drawRecommendation(result.recommendation, s);
    drawAgreement(result.agreement);
    drawGuide();
    drawWarnings(result.warnings);
    drawLenses(result.lenses);
    drawTradeoffs(result.recommendation, s);
    drawConditions(result.recommendation);

    const message = 'Recommendation: ' + result.recommendation.label + '. ' + (result.agreement ? result.agreement.headline + '.' : '');
    if (spoken && message !== spoken) $('announcer').textContent = message;
    spoken = message;
  }

  // ---------------------------------------------------------------- Start

  function open(key) {
    current = key;
    document.querySelectorAll('#scenarios button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === key)));
    buildInputs();
    refresh();
    $('inputs').scrollTop = 0;
    window.scrollTo(0, 0);
  }

  $('scenarios').append(...Object.entries(SCENARIOS).map(([key, name]) =>
    h('button', { type: 'button', 'data-key': key, onclick: () => open(key) }, name)));

  $('reset').addEventListener('click', () => {
    const edited = JSON.stringify(state()) !== JSON.stringify(S.load(current));
    if (current === 'custom' && edited && !window.confirm('Clear everything you entered in this custom case?')) return;
    cases[current] = S.load(current);
    used[current].clear();
    if ($('checklist')) $('checklist').open = false;
    checklistOpen = false;
    delete $('inputs').dataset.scenario;
    open(current);
    $('announcer').textContent = SCENARIOS[current] + ' reset to its starting values.';
  });

  $('inputs').addEventListener('submit', (e) => e.preventDefault());
  $('inputs').addEventListener('focusout', (e) => {
    if (!e.target.dataset.path) return;
    used[current].add(e.target.dataset.path);
    markGaps();
  });

  // The input panel sits exactly below the header, whatever height the header needs.
  const header = document.querySelector('header');
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar', header.offsetHeight + 'px')).observe(header);

  $('priorities').append(...['hold', 'incomplete', 'pause', 'defer', 'revise', 'support'].map((id, i) =>
    h('li', {}, h('strong', {}, RECOMMENDATIONS[id] + ': '), RULES['P' + (i + 1)])));

  open('av');
})();
