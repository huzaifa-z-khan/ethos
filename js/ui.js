/*
 * ETHOS — Decision Studio interface.
 * Draws the input editor once per case structure, then only syncs values, so
 * typing never loses focus. Results are redrawn after every change.
 * User text is always inserted as text nodes, never as HTML.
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
  const OUTCOME_ICON = {
    hold: 'opposes', defer: 'opposes', revise: 'mixed', incomplete: 'insufficient', pause: 'pause', support: 'supports'
  };
  const STATUS_PATHS = {
    supports: ['M5 12.5l4.5 4.5L19 7.5'],
    opposes: ['M7 7l10 10', 'M17 7L7 17'],
    mixed: ['M12 6.5v7', 'M12 17v.5'],
    insufficient: ['M9 9.5a3 3 0 1 1 4.3 2.7c-.9.45-1.3 1-1.3 1.8', 'M12 17v.5'],
    pause: ['M9.5 8v8', 'M14.5 8v8']
  };
  const LENS_PATHS = {
    utility: ['M12 3v18', 'M5 7h14', 'M5 7l-2.5 6h5z', 'M19 7l-2.5 6h5z', 'M8 21h8'],
    rights: ['M12 3l7.5 3v6c0 4.5-3 7.5-7.5 9-4.5-1.5-7.5-4.5-7.5-9V6z'],
    justice: ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M16.5 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M3.5 19.5a5.5 5.5 0 0 1 11 0', 'M15 19.5a4.5 4.5 0 0 1 5.5-4.3']
  };
  const SLIDERS_PATHS = [
    'M4 7h10', 'M18 7h2', 'M16 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    'M4 17h4', 'M12 17h8', 'M10 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'
  ];

  const cases = {};
  Object.keys(SCENARIOS).forEach((key) => { cases[key] = S.load(key); });
  let current = 'av';
  let bindings = [];
  let missing = [];
  let checklistOpen = false;
  let spoken = '';

  let editorOpen = false;
  let editorAutoCustom = false;
  let lastTrigger = null;
  let lastReconfirmNote = '';
  let lastScopeTrigger = 'scope';

  // Fields the person has used. A blank field is highlighted only after that,
  // so a new case does not open covered in errors.
  const used = {};
  Object.keys(SCENARIOS).forEach((key) => { used[key] = new Set(); });

  const $ = (id) => document.getElementById(id);
  const state = () => cases[current];
  const cap = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : '');
  const endSentence = (text) => {
    const t = String(text || '').trim();
    if (!t) return '';
    return /[.!?]$/.test(t) ? t : t + '.';
  };
  const idFor = (path) => 'f-' + path.replace(/\./g, '-');
  const isDesktop = () => window.matchMedia('(min-width: 1000px)').matches;
  const activeReconfirmSafeguards = (s) =>
    s.conditions.mode === 'identified' ? s.safeguards.filter((x) => x.reconfirm && applies(x, s.scope)) : [];
  const hasReconfirm = (s) => !!(s.evidence.reconfirm || activeReconfirmSafeguards(s).length);

  function setChildren(el, ...children) {
    el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  }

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

  function svgEl(paths, className, withCircle, strokeWidth) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const draw = (type, attrs) => {
      const el = document.createElementNS(ns, type);
      Object.entries(Object.assign({
        fill: 'none', stroke: 'currentColor', 'stroke-width': strokeWidth || 2,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }, attrs)).forEach(([k, v]) => el.setAttribute(k, v));
      svg.append(el);
    };
    if (withCircle) draw('circle', { cx: 12, cy: 12, r: 10.2, 'stroke-width': 1.8 });
    paths.forEach((d) => draw('path', { d }));
    return svg;
  }

  const statusIcon = (name) => svgEl(STATUS_PATHS[name], 'icon', true, 2.1);
  const lensIcon = (name) => svgEl(LENS_PATHS[name], 'icon', false, 1.75);
  const slidersIcon = () => svgEl(SLIDERS_PATHS, 'icon', false, 1.8);
  const chevronIcon = () => svgEl(['M6 9.5l6 5.5 6-5.5'], 'select-chevron', false, 2);

  // ---------------------------------------------------------------- Editor lifecycle

  function syncEditorAria() {
    const panel = $('inputs');
    const backdrop = $('editor-backdrop');
    const editBtn = $('edit-assumptions');
    const header = document.querySelector('header');
    const studioCol = document.querySelector('.studio-col');
    const desktop = isDesktop();
    const modal = editorOpen && !desktop;

    document.body.classList.toggle('editor-open', editorOpen);
    document.body.classList.toggle('sheet-lock', modal);
    panel.hidden = !editorOpen;

    if (header) header.inert = modal;
    if (studioCol) studioCol.inert = modal;

    if (modal) {
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      backdrop.hidden = false;
    } else {
      panel.removeAttribute('role');
      panel.removeAttribute('aria-modal');
      backdrop.hidden = true;
    }

    if (editBtn) {
      editBtn.setAttribute('aria-expanded', String(editorOpen));
    }
  }

  function openEditor(options) {
    const opts = options || {};
    if (opts.trigger) lastTrigger = opts.trigger;
    else if (!editorOpen && document.activeElement && document.activeElement !== document.body) {
      lastTrigger = document.activeElement;
    }
    const wasOpen = editorOpen;
    editorOpen = true;
    editorAutoCustom = false;
    syncEditorAria();
    updateEditButton();
    $('inputs').querySelectorAll('textarea').forEach(autoGrow);

    if (opts.focusTarget) {
      opts.focusTarget.focus();
      if (!isDesktop()) opts.focusTarget.scrollIntoView({ block: 'center' });
    } else if (!wasOpen && $('inputs-label')) {
      $('inputs-label').focus();
    }

    if (!wasOpen) {
      $('announcer').textContent = 'Decision assumptions editor opened.';
    }
  }

  function closeEditor(options) {
    const opts = Object.assign({ restoreFocus: true }, options);
    if (!editorOpen) return;
    editorOpen = false;
    editorAutoCustom = false;
    syncEditorAria();
    updateEditButton();

    if (opts.restoreFocus) {
      const target = (lastTrigger && lastTrigger.isConnected) ? lastTrigger : $('edit-assumptions');
      if (target) target.focus();
    }
    $('announcer').textContent = 'Decision assumptions editor closed.';
  }

  function toggleEditor(trigger) {
    if (editorOpen) closeEditor({ restoreFocus: true });
    else openEditor({ trigger });
  }

  function getFocusableInEditor() {
    return [...$('inputs').querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.getClientRects().length > 0 && !(el.closest('details:not([open])') && !el.closest('summary')));
  }

  // ---------------------------------------------------------------- Changes

  function change(path, value) {
    const prev = state();
    cases[current] = S.set(prev, path, value);
    used[current].add(path);
    if (path === 'scope') lastScopeTrigger = 'scope';
    else if (path === 'pilot.exclusions' || path === 'pilot.controls') lastScopeTrigger = 'pilot';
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
    used[current].forEach((path) => { if (path.startsWith(collection + '.')) used[current].delete(path); });
    restructure(S.remove(state(), collection, index), focusId);
  }

  function field(path, label, control, help, wrapControl) {
    const id = idFor(path);
    control.id = id;
    control.dataset.path = path;
    const helpEl = help ? h('p', { class: 'help', id: id + '-help' }, help) : null;
    if (helpEl) control.setAttribute('aria-describedby', helpEl.id);
    bind(() => {
      const value = S.get(state(), path);
      if (value !== undefined && control.value !== value) control.value = value;
    });
    const rendered = wrapControl ? wrapControl(control) : control;
    return h('div', { class: 'field' }, h('label', { for: id }, label), rendered, helpEl);
  }

  const text = (path, label, help) =>
    field(path, label, h('input', { type: 'text', oninput: (e) => change(path, e.target.value) }), help);

  const area = (path, label, help) => {
    const box = h('textarea', {
      rows: 4,
      oninput: (e) => {
        change(path, e.target.value);
        autoGrow(e.target);
      }
    });
    return field(path, label, box, help);
  };

  function autoGrow(el) {
    if (!el || !el.getClientRects().length) return;
    if (window.CSS && CSS.supports && CSS.supports('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = (el.scrollHeight + 2) + 'px';
  }

  function growVisibleTextareas() {
    if (!$('inputs')) return;
    $('inputs').querySelectorAll('textarea').forEach(autoGrow);
  }

  function choose(path, label, table, help) {
    const select = h('select', { onchange: (e) => change(path, e.target.value) },
      h('option', { value: '' }, 'Select…'),
      Object.entries(table).map(([value, name]) => h('option', { value }, name)));
    return field(path, label, select, help, (ctrl) => h('div', { class: 'select-wrap' }, ctrl, chevronIcon()));
  }

  function check(path, label) {
    const box = h('input', { type: 'checkbox', id: idFor(path), onchange: (e) => change(path, e.target.checked) });
    bind(() => { box.checked = !!S.get(state(), path); });
    return h('label', { class: 'check' }, box, label);
  }

  function live(tag, className, read, extraBind) {
    const el = h(tag, { class: className });
    bind(() => {
      el.textContent = read(state());
      if (extraBind) extraBind(el, state());
    });
    return el;
  }

  function group(key, title, now, open, alertFn, ...children) {
    return h('details', { id: 'group-' + key, open },
      h('summary', {},
        h('span', { class: 'title' }, title),
        live('span', 'now', now, alertFn ? (el, st) => el.classList.toggle('reconfirm-needed', !!alertFn(st)) : null)),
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

  function jumpToGroup(groupId, focusId) {
    const g = $(groupId);
    if (!g) return;
    g.open = true;
    const target = focusId && $(focusId) ? $(focusId) : g.querySelector('summary');
    if (target) {
      for (let el = target.parentElement; el && el !== $('inputs'); el = el.parentElement) {
        if (el.tagName === 'DETAILS') el.open = true;
      }
      growVisibleTextareas();
      target.focus();
      target.scrollIntoView({ block: 'nearest' });
    }
  }

  function buildInputs() {
    const s = state();
    const custom = s.preset === 'custom';
    const wide = isDesktop();
    const wasOpen = {};
    document.querySelectorAll('#inputs details').forEach((d) => { wasOpen[d.id] = d.open; });
    const keep = $('inputs').dataset.scenario === current;
    const open = (key, first) => (keep && ('group-' + key) in wasOpen ? wasOpen['group-' + key] : first);
    bindings = [];

    const concern = (part) => (st) => ['material', 'severe'].includes(st[part].status);

    const head = h('div', { class: 'editor-head' },
      h('div', { class: 'editor-title-row' },
        h('div', { class: 'editor-title-group' },
          h('h2', { id: 'inputs-label', tabindex: -1 }, 'Decision assumptions'),
          h('p', { class: 'help' }, 'Updates live as you edit')),
        h('button', { type: 'button', id: 'editor-close', 'aria-label': 'Close editor', onclick: () => closeEditor({ restoreFocus: true }) }, '×')),
      h('div', { class: 'editor-verdict', id: 'editor-verdict', 'aria-live': 'off' }));

    const reconfirmBanner = h('div', { class: 'editor-reconfirm', id: 'editor-reconfirm', role: 'status', 'aria-live': 'polite', hidden: true });

    const body = h('div', { class: 'editor-body' },
      h('p', { class: 'editor-section-label' }, 'Scenario & impact'),

      group('decision', 'Decision and scope', (st) => labelOf(LABELS.scope, st.scope).split(' or ')[0], open('decision', true), null,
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

      group('stakeholders', 'Stakeholders', (st) => {
        const count = st.stakeholders.length;
        const severeCount = st.stakeholders.filter((x) => x.impact === 'severe_harm').length;
        return count + (count === 1 ? ' group' : ' groups') + (severeCount ? ' · ' + severeCount + ' severe' : '');
      }, open('stakeholders', wide && custom), null,
        h('p', { class: 'help' }, 'Include affected groups beyond the decision-maker.'),
        s.stakeholders.map(stakeholderRow),
        h('button', { type: 'button', id: 'add-stakeholder', onclick: () => {
          const next = S.addStakeholder(state());
          restructure(next, idFor('stakeholders.' + (next.stakeholders.length - 1) + '.name'));
        } }, 'Add a group')),

      group('welfare', 'Overall welfare', (st) => 'Benefit ' + labelOf(LABELS.magnitude, st.welfare.benefit).toLowerCase() + ', harm ' + labelOf(LABELS.magnitude, st.welfare.harm).toLowerCase(), open('welfare', false), null,
        h('div', { class: 'pair' },
          choose('welfare.benefit', 'Total benefit', LABELS.magnitude),
          choose('welfare.harm', 'Total harm', LABELS.magnitude)),
        h('p', { class: 'help' }, 'A judgment across people, society and business, not only money.'),
        area('welfare.rationale', 'Why these estimates?'),
        showWhen(area('welfare.lowHarmReason', 'Why is total harm low when a group faces severe harm?'),
          (st) => st.welfare.harm === 'low' && st.stakeholders.some((x) => x.impact === 'severe_harm'))),

      h('p', { class: 'editor-section-label' }, 'Ethical assessments'),

      group('rights', 'Rights', (st) => labelOf(LABELS.rights, st.rights.status), open('rights', false), null,
        choose('rights.status', 'Rights concern', LABELS.rights),
        showWhen(h('div', { class: 'fields' },
          text('rights.duty', 'Right or duty at stake'),
          text('rights.holder', 'Whose right is it?'),
          area('rights.explanation', 'How does the decision affect it?')), concern('rights'))),

      group('fairness', 'Fairness', (st) => labelOf(LABELS.fairness, st.fairness.status), open('fairness', false), null,
        choose('fairness.status', 'Fairness concern', LABELS.fairness),
        area('fairness.explanation', 'Who gains, and who bears the burden?'),
        showWhen(text('fairness.groups', 'Groups carrying the burden'), concern('fairness'))),

      h('p', { class: 'editor-section-label' }, 'Evidence & governance'),

      group('evidence', 'Evidence', (st) => st.evidence.reconfirm ? 'Reassess needed' : labelOf(LABELS.evidence, st.evidence.status),
        open('evidence', false), (st) => !!st.evidence.reconfirm,
        choose('evidence.status', 'Evidence for this scope', LABELS.evidence, 'An assumption you state. ETHOS does not check it.'),
        showWhen(h('p', { class: 'note' }, 'The scope changed, so evidence is now unknown. Reassess it for this scope.'), (st) => !!st.evidence.reconfirm),
        area('evidence.note', 'What is this based on?')),

      group('safeguards', 'Safeguards', (st) => {
        if (activeReconfirmSafeguards(st).length) return 'Reconfirm needed';
        if (st.conditions.mode !== 'identified') return labelOf(LABELS.conditions, st.conditions.mode).replace('No further required conditions identified', 'None required');
        const active = st.safeguards.filter((x) => applies(x, st.scope));
        return active.filter((x) => x.status === 'verified').length + ' of ' + active.length + ' satisfied';
      }, open('safeguards', false), (st) => activeReconfirmSafeguards(st).length > 0,
        h('p', { class: 'help' }, 'Simulated statuses. Marking one verified closes only that condition. If it would change the harm, rights, fairness or evidence, update those inputs yourself.'),
        custom ? choose('conditions.mode', 'Conditions this decision requires', LABELS.conditions) : null,
        custom ? showWhen(area('conditions.note', 'Why are no further conditions required?'), (st) => st.conditions.mode === 'none') : null,
        showWhen(h('div', { class: 'fields' }, s.safeguards.map(safeguardRow)), (st) => st.conditions.mode === 'identified' && st.safeguards.length > 0),
        custom ? h('button', { type: 'button', id: 'add-safeguard', onclick: () => {
          const next = S.addSafeguard(state());
          restructure(next, idFor('safeguards.' + (next.safeguards.length - 1) + '.name'));
        } }, 'Add a required condition') : null));

    const foot = h('div', { class: 'editor-foot' },
      h('button', { type: 'button', id: 'editor-reset', onclick: () => resetCurrent(true) }, 'Reset scenario'),
      h('button', { type: 'button', id: 'editor-done', onclick: () => closeEditor({ restoreFocus: true }) }, 'Done'));

    setChildren($('inputs'), head, reconfirmBanner, body, foot);
    ['value', 'unit', 'period'].forEach((part) => $('f-estimate-' + part).setAttribute('aria-describedby', 'estimate-help'));
    $('inputs').querySelectorAll('details').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) d.querySelectorAll('textarea').forEach(autoGrow);
    }));
    $('inputs').dataset.scenario = current;
  }

  function updateEditorChrome(result, s) {
    const r = result.recommendation;
    const verdict = $('editor-verdict');
    if (verdict) {
      const toneClass = OUTCOME_ICON[r.id];
      const lensText = result.lenses.map((l) => l.short + ': ' + l.label.replace('Conditional / mixed', 'Mixed').replace('Insufficient evidence', 'Insufficient')).join(' · ');
      setChildren(verdict,
        h('span', { class: 'verdict-pill ' + toneClass }, statusIcon(OUTCOME_ICON[r.id]), r.label),
        lensText ? h('span', { class: 'verdict-lenses' }, lensText) : null,
        result.warnings.length ? h('span', { class: 'verdict-warn' }, result.warnings.length + (result.warnings.length === 1 ? ' warning' : ' warnings')) : null
      );
    }

    const banner = $('editor-reconfirm');
    if (banner) {
      const evFlag = !!s.evidence.reconfirm;
      const activeSg = activeReconfirmSafeguards(s);
      const sgCount = activeSg.length;
      banner.hidden = !evFlag && !sgCount;
      if (!banner.hidden) {
        const triggerLabel = lastScopeTrigger === 'pilot' ? 'Pilot boundaries changed' : 'Scope changed';
        let msg;
        if (evFlag && sgCount) {
          msg = triggerLabel + ': evidence reset to Unknown and ' + sgCount + (sgCount === 1 ? ' safeguard reverted' : ' safeguards reverted') + ' to Proposed. Reassess and reconfirm for this scope.';
        } else if (evFlag) {
          msg = triggerLabel + ': evidence reset to Unknown. Reassess it for this scope.';
        } else {
          msg = sgCount + (sgCount === 1 ? ' safeguard was' : ' safeguards were') + ' verified for an earlier scope or wording and reverted to Proposed. Reconfirm below.';
        }
        const links = h('div', { class: 'reconfirm-links' });
        if (evFlag) links.append(h('button', { type: 'button', onclick: () => jumpToGroup('group-evidence', 'f-evidence-status') }, 'Review evidence'));
        if (sgCount) {
          const idx = s.safeguards.findIndex((x) => x.reconfirm && applies(x, s.scope));
          links.append(h('button', { type: 'button', onclick: () => jumpToGroup('group-safeguards', 'f-safeguards-' + idx + '-status') }, 'Review safeguards'));
        }
        setChildren(banner, h('p', {}, msg), links);
        lastReconfirmNote = msg;
      } else {
        lastReconfirmNote = '';
      }
    }
  }

  // ---------------------------------------------------------------- Results

  function targetFor(path) {
    if (path === 'stakeholders') {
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
    const wasClosed = !editorOpen;
    if (wasClosed) {
      lastTrigger = document.activeElement && document.activeElement !== document.body ? document.activeElement : $('edit-assumptions');
      editorOpen = true;
      editorAutoCustom = false;
      syncEditorAria();
      updateEditButton();
    }
    for (let el = target.parentElement; el && el !== $('inputs'); el = el.parentElement) {
      if (el.tagName === 'DETAILS') el.open = true;
    }
    growVisibleTextareas();
    target.focus();
    target.scrollIntoView({ block: 'nearest' });
    if (wasClosed) $('announcer').textContent = 'Decision assumptions editor opened.';
  }

  function updateEditButton() {
    const btn = $('edit-assumptions');
    if (!btn) return;
    const reconfirm = hasReconfirm(state());
    btn.setAttribute('aria-expanded', String(editorOpen));
    setChildren(btn,
      slidersIcon(),
      h('span', {}, editorOpen ? 'Close editor' : 'Edit decision assumptions'),
      reconfirm ? h('span', { class: 'reconfirm-dot', title: 'Reconfirmation needed', 'aria-hidden': 'true' }) : null,
      reconfirm ? h('span', { class: 'sr' }, ' (reconfirmation needed)') : null
    );
  }

  function drawDecisionHeader(s) {
    const box = $('decision-header');
    const title = s.title.trim() || 'Untitled decision';
    const scopeLabel = LABELS.scope[s.scope] || 'Scope not selected';
    const desc = s.description.trim();

    let editBtn = $('edit-assumptions');
    if (!editBtn) {
      editBtn = h('button', { type: 'button', id: 'edit-assumptions', 'aria-controls': 'inputs', onclick: (e) => toggleEditor(e.currentTarget) });
    }

    setChildren(box,
      h('div', { class: 'decision-row' },
        h('div', { class: 'title-group' },
          h('h2', { id: 'case-title' }, title),
          h('span', { class: 'scope-pill' }, scopeLabel)),
        editBtn),
      desc ? h('p', { class: 'decision-desc' }, desc) : null
    );
    updateEditButton();
  }

  function drawRecommendation(r, a) {
    const box = $('recommendation');
    box.dataset.id = r.id;
    const openCount = r.open.length;
    const openText = openCount ? openCount + (openCount === 1 ? ' open condition' : ' open conditions') : '';
    const metaParts = [];
    if (a && a.headline) metaParts.push(a.headline);
    if (openCount) metaParts.push(openCount + (openCount === 1 ? ' outstanding condition' : ' outstanding conditions'));

    setChildren(box,
      h('div', { class: 'rec-top' },
        h('span', { class: 'eyebrow' }, 'Recommended action'),
        openCount ? h('a', { class: 'open-link', href: '#conditions' }, openText + ' →') : null),
      h('h2', { id: 'rec-label' }, statusIcon(OUTCOME_ICON[r.id]), h('span', {}, h('span', { class: 'sr' }, 'Recommendation: '), r.label)),
      h('p', { class: 'rec-reason' }, r.reason),
      metaParts.length ? h('p', { class: 'trace rec-meta' }, metaParts.join(' · ')) : null
    );
  }

  function drawWarnings(warnings) {
    $('warnings').hidden = !warnings.length;
    setChildren($('warnings'),
      h('h2', { id: 'warn-label' }, statusIcon('mixed'), 'Please review'),
      h('ul', { class: 'plain' }, warnings.map((w) => h('li', {}, w)))
    );
  }

  const PARTS = [
    ['Decision and scope', /^(title|description|scope|pilot)/], ['Stakeholders', /^stakeholders/], ['Overall welfare', /^welfare/],
    ['Rights', /^rights/], ['Fairness', /^fairness/], ['Evidence', /^evidence/], ['Safeguards', /^(conditions|safeguards)/]
  ];

  function drawGuide() {
    if ($('checklist')) checklistOpen = $('checklist').open;
    const count = missing.length;
    const items = () => h('ul', { class: 'links' }, missing.map((m) => h('li', {}, h('button', { type: 'button', onclick: () => goTo(m.field) }, m.message))));
    const title = current === 'custom' && count > 4 ? 'Build your case' : count === 1 ? '1 required item is missing' : count + ' required items are missing';
    $('guide').hidden = !count;
    setChildren($('guide'), h('h2', { id: 'guide-label' }, title), ...(count <= 4 ? [items()] : [
      h('p', {}, 'Complete these sections in any order. Choose Unknown wherever you are not sure.'),
      h('ul', { class: 'steps' }, PARTS.map(([name, pattern]) => {
        const gaps = missing.filter((m) => pattern.test(m.field));
        return gaps.length ? h('li', {}, h('button', { type: 'button', onclick: () => goTo(gaps[0].field) },
          h('span', {}, name),
          h('span', { class: 'step-meta' }, gaps.length + ' to do', h('span', { 'aria-hidden': 'true' }, '›')))) : null;
      })),
      h('details', { id: 'checklist', open: checklistOpen },
        h('summary', {}, 'Show all ' + count + ' items'), items())
    ]));
  }

  function drawLensesSummary(lenses) {
    $('lenses-summary').hidden = !lenses.length;
    if (!lenses.length) {
      setChildren($('lenses-summary'), h('h2', { id: 'lenses-summary-label', class: 'sr' }, 'Three ethical frameworks'));
      return;
    }
    setChildren($('lenses-summary'),
      h('h2', { id: 'lenses-summary-label', class: 'sr' }, 'Three ethical frameworks'),
      h('div', { class: 'lens-grid' }, lenses.map((l) => h('article', { class: 'lens-card' },
        h('div', { class: 'lens-card-head' },
          h('span', { class: 'lens-emblem ' + l.stance }, lensIcon(l.lens)),
          h('h3', {}, l.short)),
        h('p', { class: 'stance ' + l.stance }, statusIcon(l.stance), l.label),
        h('p', { class: 'summary-text' }, endSentence(cap(l.key))))))
    );
  }

  function drawConsequences(r, s) {
    const e = s.estimate;
    const hasEstimate = e.value.trim() !== '';
    const estPrimary = hasEstimate ? [e.value.trim(), e.unit.trim()].filter(Boolean).join(' ') : 'None entered';
    const estPeriod = hasEstimate && e.period.trim() ? 'Per ' + e.period.trim() + ' · ' : '';
    const estNote = hasEstimate
      ? estPeriod + 'Stated assumption · Context only, never affects the assessment.'
      : 'No numerical estimate stated · Context only, never affects the assessment.';

    const namedGroups = s.stakeholders.filter((x) => x.name.trim());
    const harmedGroups = s.stakeholders.filter((x) => x.impact === 'harm' || x.impact === 'severe_harm');
    const severeGroups = harmedGroups.filter((x) => x.impact === 'severe_harm');
    const unknownGroups = s.stakeholders.filter((x) => x.impact === 'unknown');
    const unselectedGroups = s.stakeholders.filter((x) => !LABELS.impact[x.impact]);

    const addGroupItem = (listEl, g, tagText, tagClass) => {
      listEl.push(h('li', {},
        h('span', { class: 'group-name' }, cap(g.name.trim() || 'Unnamed group')),
        h('span', { class: 'group-tag' + (tagClass ? ' ' + tagClass : '') }, tagText + (g.vulnerable ? ', vulnerable' : ''))));
    };

    let humanTitle = 'Human consequences';
    let humanHeadline = '';
    let humanMuted = false;
    const humanItems = [];
    let humanNote = 'Stated assumptions · Feeds fairness and severe-harm checks.';

    if (harmedGroups.length && (unknownGroups.length || unselectedGroups.length)) {
      const unclearCount = unknownGroups.length + unselectedGroups.length;
      humanTitle = 'People harmed and unknown impacts';
      const parts = [harmedGroups.length + ' harmed'];
      if (unknownGroups.length) parts.push(unknownGroups.length + ' impact unknown');
      if (unselectedGroups.length) parts.push(unselectedGroups.length + ' not selected');
      humanHeadline = parts.join(' · ');
      harmedGroups.forEach((g) => addGroupItem(humanItems, g, labelOf(LABELS.impact, g.impact), g.impact === 'severe_harm' ? 'severe-tag' : 'harm-tag'));
      unknownGroups.forEach((g) => addGroupItem(humanItems, g, 'Impact unknown', ''));
      unselectedGroups.forEach((g) => addGroupItem(humanItems, g, 'Impact not selected', ''));
      humanNote = 'Stated assumptions · Unresolved uncertainty remains alongside stated harm (' + unclearCount + ' incomplete or unknown).';
    } else if (harmedGroups.length) {
      humanTitle = 'People harmed';
      if (harmedGroups.length === 1 && severeGroups.length === 1) {
        humanHeadline = '1 group · Severe harm';
      } else if (severeGroups.length) {
        humanHeadline = harmedGroups.length + (harmedGroups.length === 1 ? ' group harmed' : ' groups harmed') + ' · ' + severeGroups.length + ' severe';
      } else {
        humanHeadline = harmedGroups.length + (harmedGroups.length === 1 ? ' group harmed' : ' groups harmed');
      }
      harmedGroups.forEach((g) => addGroupItem(humanItems, g, labelOf(LABELS.impact, g.impact), g.impact === 'severe_harm' ? 'severe-tag' : 'harm-tag'));
    } else if (unknownGroups.length || unselectedGroups.length) {
      humanTitle = 'Human impact';
      const parts = [];
      if (unknownGroups.length) parts.push('Impact unknown · ' + unknownGroups.length + (unknownGroups.length === 1 ? ' group' : ' groups'));
      if (unselectedGroups.length) parts.push('Not selected · ' + unselectedGroups.length + (unselectedGroups.length === 1 ? ' group' : ' groups'));
      humanHeadline = parts.join(' · ');
      humanMuted = true;
      unknownGroups.forEach((g) => addGroupItem(humanItems, g, 'Impact unknown', ''));
      unselectedGroups.forEach((g) => {
        if (g.name.trim()) addGroupItem(humanItems, g, 'Impact not selected', '');
      });
      humanNote = unknownGroups.length
        ? 'Stated assumptions · Uncertainty is not clearance.'
        : 'Select impact levels to evaluate human consequences.';
    } else if (namedGroups.length) {
      humanTitle = 'People harmed';
      humanHeadline = 'No harmed group recorded';
      humanMuted = true;
    } else {
      humanTitle = 'Human consequences';
      humanHeadline = 'Not yet entered';
      humanMuted = true;
      humanNote = 'Add affected groups to assess human consequences.';
    }

    setChildren($('consequences'),
      h('h2', { id: 'consequences-label', class: 'sr' }, 'Financial and human consequences'),
      h('div', { class: 'sides' },
        h('article', { class: 'consequence-card' },
          h('h3', {}, 'Financial or operational estimate'),
          h('p', { class: 'consequence-value' + (hasEstimate ? '' : ' muted-value') }, estPrimary),
          h('p', { class: 'help' }, estNote)),
        h('article', { class: 'consequence-card' },
          h('h3', {}, humanTitle),
          h('p', { class: 'consequence-value' + (humanMuted ? ' muted-value' : '') }, humanHeadline),
          humanItems.length ? h('ul', { class: 'consequence-list' }, humanItems) : null,
          h('p', { class: 'help' }, humanNote)))
    );
  }

  function drawAgreement(a, r) {
    if (!a) {
      setChildren($('agreement'),
        h('h2', { id: 'agree-label' }, 'Assessment unavailable'),
        h('div', { class: 'next-step' }, h('h3', {}, 'Recommended next step'), h('p', {}, r.nextAction))
      );
      return;
    }
    setChildren($('agreement'),
      h('h2', { id: 'agree-label' }, a.headline),
      h('p', {}, cap(a.text)),
      h('div', { class: 'next-step' },
        h('h3', {}, 'Recommended next step'),
        h('p', {}, r.nextAction))
    );
  }

  function drawDetailedLenses(lenses) {
    $('lenses').hidden = !lenses.length;
    if (!lenses.length) {
      setChildren($('lenses'), h('h2', { id: 'reasoning-label' }, 'Detailed ethical reasoning'));
      return;
    }
    setChildren($('lenses'),
      h('h2', { id: 'reasoning-label' }, 'Detailed ethical reasoning'),
      ...lenses.map((l) => h('article', { class: 'lens' },
        h('div', { class: 'lens-detail-head' },
          h('h3', {}, l.name),
          h('p', { class: 'detail-stance ' + l.stance }, statusIcon(l.stance), l.label)),
        h('p', { class: 'question' }, QUESTIONS[l.lens]),
        h('p', { class: 'text' }, l.text)))
    );
  }

  function drawTradeoffs(r, s) {
    setChildren($('tradeoffs'),
      h('h2', { id: 'trade-label' }, 'Stakeholder tradeoffs'),
      r.tradeoff ? h('p', {}, r.tradeoff) : null,
      h('table', {},
        h('thead', {}, h('tr', {}, ['Affected group', 'Impact', 'Vulnerable', 'Voice', 'Detail'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, s.stakeholders.map((x) => {
          const impClass = x.impact === 'severe_harm' ? ' bad-severe'
            : x.impact === 'harm' ? ' bad-harm'
              : (x.impact === 'benefit' || x.impact === 'strong_benefit') ? ' good'
                : x.impact === 'unknown' ? ' unknown-imp' : '';
          const mark = (x.impact === 'harm' || x.impact === 'severe_harm') ? '▼ '
            : (x.impact === 'benefit' || x.impact === 'strong_benefit') ? '▲ '
              : x.impact === 'neutral' ? '● ' : '? ';
          return h('tr', {},
            h('th', { scope: 'row' }, cap(x.name.trim() || 'Unnamed group')),
            h('td', { 'data-label': 'Impact', class: 'impact' + impClass }, h('span', { 'aria-hidden': 'true' }, mark), labelOf(LABELS.impact, x.impact)),
            h('td', { 'data-label': 'Vulnerable' }, x.vulnerable ? 'Yes' : 'No'),
            h('td', { 'data-label': 'Voice' }, labelOf(LABELS.voice, x.voice)),
            h('td', { 'data-label': 'Detail' }, x.detail.trim() || 'None given'));
        })))
    );
  }

  function drawConditions(r) {
    const residual = r.residual.length
      ? h('div', { class: 'residual-block' }, h('h3', {}, 'Remaining uncertainty'), h('ul', { class: 'plain' }, r.residual.map((t) => h('li', {}, cap(t)))))
      : null;

    setChildren($('conditions'),
      h('h2', { id: 'cond-label' }, 'Before going further'),
      r.open.length
        ? h('ul', { class: 'open' }, r.open.map((o) => h('li', {}, h('span', {}, o.text), h('span', { class: 'status' }, o.status))))
        : h('p', {}, 'No condition is open on the facts entered.'),
      residual,
      h('div', { class: 'accountability-box' }, h('h3', {}, 'Accountability'), h('p', {}, r.accountability))
    );
  }

  function drawSupporting(r, lenses) {
    setChildren($('trace-body'),
      h('p', {}, h('strong', {}, 'Priority ' + r.priority.slice(1) + ' of 6: '), r.ruleText),
      ...lenses.map((l) => h('p', {}, h('strong', {}, l.name + ' — Rule ' + l.rule + ': '), l.ruleText))
    );
    $('monitoring').hidden = !r.monitoring.length;
    setChildren($('monitoring-list'), ...r.monitoring.map((t) => h('li', {}, cap(t))));
  }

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

    drawDecisionHeader(s);
    drawRecommendation(result.recommendation, result.agreement);
    drawWarnings(result.warnings);
    drawGuide();
    drawLensesSummary(result.lenses);
    drawConsequences(result.recommendation, s);
    drawAgreement(result.agreement, result.recommendation);
    drawDetailedLenses(result.lenses);
    drawTradeoffs(result.recommendation, s);
    drawConditions(result.recommendation);
    drawSupporting(result.recommendation, result.lenses);
    const prevReconfirm = lastReconfirmNote;
    updateEditorChrome(result, s);
    growVisibleTextareas();

    const message = 'Recommendation: ' + result.recommendation.label + '. ' + (result.agreement ? result.agreement.headline + '.' : '');
    const parts = [];
    if (spoken && message !== spoken) parts.push(message);
    if (lastReconfirmNote && lastReconfirmNote !== prevReconfirm) parts.push(lastReconfirmNote);
    if (parts.length) $('announcer').textContent = parts.join(' ');
    spoken = message;
  }

  // ---------------------------------------------------------------- Scenario & Reset

  function open(key, opts) {
    const options = opts || {};
    current = key;
    document.querySelectorAll('#scenarios button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === key)));

    if (!options.keepEditor) {
      if (key === 'custom' && isDesktop()) {
        if (!editorOpen) {
          editorOpen = true;
          editorAutoCustom = true;
        }
      } else if (key !== 'custom' && editorAutoCustom) {
        editorOpen = false;
        editorAutoCustom = false;
      }
    }

    lastScopeTrigger = 'scope';
    lastReconfirmNote = '';
    buildInputs();
    syncEditorAria();
    refresh();

    if ($('inputs')) {
      const body = $('inputs').querySelector('.editor-body');
      if (body) body.scrollTop = 0;
      growVisibleTextareas();
    }
    window.scrollTo(0, 0);
  }

  function resetCurrent(fromEditorBtn) {
    const edited = JSON.stringify(state()) !== JSON.stringify(S.load(current));
    if (current === 'custom' && edited && !window.confirm('Clear everything you entered in this custom case?')) return;
    const fromEditorReset = fromEditorBtn === true || (document.activeElement && document.activeElement.id === 'editor-reset');
    cases[current] = S.load(current);
    used[current].clear();
    if ($('checklist')) $('checklist').open = false;
    checklistOpen = false;
    delete $('inputs').dataset.scenario;
    open(current, { keepEditor: true });
    if (fromEditorReset && $('editor-reset')) $('editor-reset').focus();
    $('announcer').textContent = SCENARIOS[current] + ' reset to its starting values.';
  }

  // ---------------------------------------------------------------- Start

  $('scenarios').append(...Object.entries(SCENARIOS).map(([key, name]) =>
    h('button', { type: 'button', 'data-key': key, onclick: () => open(key) }, name)));

  $('reset').addEventListener('click', () => resetCurrent(false));
  $('editor-backdrop').addEventListener('click', () => closeEditor({ restoreFocus: true }));

  $('inputs').addEventListener('submit', (e) => e.preventDefault());
  $('inputs').addEventListener('focusout', (e) => {
    if (!e.target.dataset.path) return;
    used[current].add(e.target.dataset.path);
    markGaps();
  });

  document.addEventListener('keydown', (e) => {
    if (!editorOpen) return;
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      closeEditor({ restoreFocus: true });
      return;
    }
    if (e.key === 'Tab' && !isDesktop()) {
      const focusable = getFocusableInEditor();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === $('inputs-label') || !$('inputs').contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !$('inputs').contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  window.addEventListener('resize', () => {
    syncEditorAria();
    updateHeaderOffset();
    if (editorOpen) growVisibleTextareas();
  });

  const header = document.querySelector('header');
  const updateHeaderOffset = () => {
    const h = header.offsetHeight;
    document.documentElement.style.setProperty('--bar', h + 'px');
    document.documentElement.style.setProperty('--bar-visible', Math.max(0, h - window.scrollY) + 'px');
  };
  new ResizeObserver(updateHeaderOffset).observe(header);
  window.addEventListener('scroll', updateHeaderOffset, { passive: true });
  updateHeaderOffset();

  $('priorities').append(...['hold', 'incomplete', 'pause', 'defer', 'revise', 'support'].map((id, i) =>
    h('li', {}, h('strong', {}, RECOMMENDATIONS[id] + ': '), RULES['P' + (i + 1)])));

  open('av');
})();
