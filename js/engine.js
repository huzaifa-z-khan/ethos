/*
 * ETHOS rules engine.
 * Pure functions: the same inputs always give the same outputs.
 * No page access, no network, and no knowledge of any preset.
 * Section numbers refer to ETHOS_Master_Specification_v1.0.md.
 */
var ETHOS = globalThis.ETHOS || (globalThis.ETHOS = {});

ETHOS.engine = (function () {
  'use strict';

  // ---------------------------------------------------------------- Vocabulary

  const LABELS = {
    scope: { full: 'Full rollout', pilot: 'Restricted pilot or phased change', pause: 'Pause' },
    magnitude: { low: 'Low', moderate: 'Moderate', substantial: 'Substantial', unknown: 'Unknown' },
    impact: {
      strong_benefit: 'Strong benefit', benefit: 'Benefit', neutral: 'Neutral',
      harm: 'Harm', severe_harm: 'Severe harm', unknown: 'Unknown'
    },
    voice: {
      meaningful: 'Meaningful consultation',
      unaddressed: 'Consulted, concerns not addressed',
      none: 'Not consulted',
      unknown: 'Unknown',
      na: 'Not applicable'
    },
    rights: {
      none: 'None identified', material: 'Material, unresolved',
      severe: 'Severe, unresolved', unknown: 'Unknown'
    },
    fairness: {
      none: 'None identified', material: 'Material unequal burden',
      severe: 'Severe disproportionate burden', unknown: 'Unknown'
    },
    evidence: { insufficient: 'Insufficient', adequate: 'Adequate for assessed scope', unknown: 'Unknown' },
    safeguard: {
      not_addressed: 'Not addressed',
      proposed: 'Proposed',
      verified: 'Assumed implemented and independently verified (hypothetical)'
    },
    conditions: {
      identified: 'One or more required conditions',
      none: 'No further required conditions identified',
      undecided: 'Undecided'
    }
  };

  const STANCES = {
    supports: 'Supports',
    mixed: 'Conditional / mixed',
    opposes: 'Opposes',
    insufficient: 'Insufficient evidence'
  };

  const SHORT_NAMES = { utility: 'Utilitarianism', rights: 'Rights', justice: 'Justice' };

  const LENS_NAMES = {
    utility: 'Utilitarianism',
    rights: 'Rights-based ethics',
    justice: 'Justice and fairness'
  };

  // Plain-language statement of every rule, used for the on-screen rule trace.
  const RULES = {
    U1: 'Aggregate benefit or harm is unknown, so they cannot be compared.',
    U2: 'Estimated aggregate harms exceed benefits.',
    U3: 'Estimated aggregate benefits and harms are equal.',
    U4: 'Benefits exceed harms, but evidence is not adequate or the rationale is missing.',
    U5: 'Benefits exceed harms, with adequate evidence and a stated rationale.',
    R1: 'A severe rights concern is unresolved.',
    R2: 'A material rights concern is described and unresolved.',
    R3: 'The rights position cannot be assessed from the information given.',
    R4: 'No unresolved rights concern is identified and evidence is adequate.',
    J1: 'There is a severe disproportionate burden, or a vulnerable group faces severe harm.',
    J2: 'There is a material unequal burden, or a harmed group lacks meaningful participation.',
    J3: 'The fairness position cannot be assessed from the information given.',
    J4: 'No material inequity is identified, evidence is adequate, and harmed groups were meaningfully consulted.',
    P1: 'Severe rights or fairness concern, or severe harm without adequate evidence.',
    P2: 'Critical information or a required explanation is missing.',
    P3: 'Management selected Pause.',
    P4: 'At least one framework opposes the proposal.',
    P5: 'A framework is conditional or lacks evidence, a required condition is open, or a severe harm remains.',
    P6: 'All three frameworks support, evidence is adequate, and no required condition or severe harm is open.'
  };

  const RECOMMENDATIONS = {
    hold: 'Hold and escalate',
    incomplete: 'Assessment incomplete',
    pause: 'Maintain pause and reassess',
    defer: 'Revise or defer',
    revise: 'Revise pending conditions',
    support: 'Support under stated conditions'
  };

  const RANK = { low: 1, moderate: 2, substantial: 3 };

  // ---------------------------------------------------------------- Text helpers

  const PLACEHOLDERS = [
    'tbd', 'tba', 'tbc', 'todo', 'to do', 'na', 'n a', 'none', 'nothing', 'unknown', 'pending',
    'not sure', 'later', 'test', 'testing', 'placeholder', 'example', 'lorem ipsum', 'asdf',
    'to be determined', 'to be decided', 'to be confirmed', 'to be added', 'to be announced',
    'fill in', 'fill in later', 'insert text', 'insert text here', 'text here'
  ];

  function blank(text) {
    return typeof text !== 'string' || text.trim() === '';
  }

  // True for blank text and obvious placeholders only. This is not a quality check:
  // ETHOS cannot tell whether a real explanation is adequate.
  function lacksContent(text) {
    if (blank(text)) return true;
    const words = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (words === '') return true;                       // punctuation only, such as "..." or "?"
    if (/^(\p{L})\1+$/u.test(words)) return true;        // one repeated letter, such as "xxx"
    return PLACEHOLDERS.includes(words);
  }

  function sentence(text) {
    const t = text.trim();
    return /[.!?]$/.test(t) ? t : t + '.';
  }

  function phrase(text) {
    return text.trim().replace(/[.!?\s]+$/, '');
  }

  function list(items) {
    if (items.length === 0) return '';
    if (items.length === 1) return items[0];
    const simple = items.length === 2 && !items.some((t) => / and |,/.test(t));
    return items.slice(0, -1).join(', ') + (simple ? ' and ' : ', and ') + items[items.length - 1];
  }

  const nameOf = (s) => (blank(s.name) ? 'an unnamed group' : s.name.trim());
  const names = (groups) => list(groups.map(nameOf));
  // Lowercases a leading capital mid-sentence, but leaves acronyms such as "GDPR" alone.
  const lower = (text) => (/^\p{Lu}\p{Lu}/u.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1));
  const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const verb = (groups, one, many) => (groups.length === 1 && !/s$/i.test(nameOf(groups[0])) ? one : many);
  const known = (table, value) => Object.prototype.hasOwnProperty.call(table, value);

  // ---------------------------------------------------------------- Shared facts

  function facts(state) {
    const all = state.stakeholders;
    const harmed = all.filter((s) => s.impact === 'harm' || s.impact === 'severe_harm');
    const severe = all.filter((s) => s.impact === 'severe_harm');
    return {
      all,
      harmed,
      severe,
      vulnerableSevere: severe.filter((s) => s.vulnerable),
      benefiting: all.filter((s) => s.impact === 'benefit' || s.impact === 'strong_benefit'),
      unknownImpact: all.filter((s) => s.impact === 'unknown' || !known(LABELS.impact, s.impact)),
      // "Not applicable" never counts as participation for a harmed group.
      unheard: harmed.filter((s) => ['none', 'unaddressed', 'na'].includes(s.voice)),
      unknownVoice: harmed.filter((s) => s.voice === 'unknown' || !known(LABELS.voice, s.voice)),
      evidenceAdequate: state.evidence.status === 'adequate',
      evidenceWord: known(LABELS.evidence, state.evidence.status) ? state.evidence.status : 'not stated',
      scopeWord: known(LABELS.scope, state.scope) ? lower(LABELS.scope[state.scope]) : 'the unstated scope'
    };
  }

  // Which safeguards are required for the current scope. Under Pause they are
  // listed as conditions to meet before resuming.
  function applies(safeguard, scope) {
    return !safeguard.appliesTo || !known(LABELS.scope, scope) || scope === 'pause' ||
      safeguard.appliesTo.includes(scope);
  }

  // ---------------------------------------------------------------- Completeness (Section 4)

  function findMissing(state, f) {
    const missing = [];
    const need = (field, message) => missing.push({ field, message });
    const choice = (field, table, value, label) => {
      if (!known(table, value)) need(field, label + ' has not been selected.');
    };

    if (blank(state.title)) need('title', 'The decision needs a title.');
    if (lacksContent(state.description)) need('description', 'The proposed decision needs a description.');
    choice('scope', LABELS.scope, state.scope, 'Scope');

    if (state.scope === 'pilot') {
      const parts = { exclusions: 'excluded exposures', controls: 'controls', criteria: 'review and expansion criteria' };
      Object.keys(parts).forEach((key) => {
        if (lacksContent(state.pilot[key])) {
          need('pilot.' + key, 'The restricted scope needs its ' + parts[key] + ' described (blank or placeholder text found).');
        }
      });
    }

    if (!f.all.some((s) => !blank(s.name) && known(LABELS.impact, s.impact))) {
      need('stakeholders', 'At least one affected group other than the decision-maker is needed.');
    }
    f.all.forEach((s, i) => {
      const who = blank(s.name) ? 'Stakeholder ' + (i + 1) : s.name.trim();
      if (blank(s.name)) need('stakeholders.' + i + '.name', who + ' needs a name.');
      choice('stakeholders.' + i + '.impact', LABELS.impact, s.impact, 'Impact on ' + who);
      choice('stakeholders.' + i + '.voice', LABELS.voice, s.voice, 'Voice status for ' + who);
      if (s.voice === 'na' && lacksContent(s.voiceReason)) {
        need('stakeholders.' + i + '.voiceReason', 'A reason is needed for marking voice as not applicable for ' + who + '.');
      }
    });

    choice('welfare.benefit', LABELS.magnitude, state.welfare.benefit, 'Aggregate benefit');
    choice('welfare.harm', LABELS.magnitude, state.welfare.harm, 'Aggregate harm');
    if (lacksContent(state.welfare.rationale)) need('welfare.rationale', 'The aggregate benefit and harm estimates need a rationale.');
    if (state.welfare.harm === 'low' && f.severe.length && lacksContent(state.welfare.lowHarmReason)) {
      need('welfare.lowHarmReason', 'Aggregate harm is low while ' + names(f.severe) + ' ' + verb(f.severe, 'faces', 'face') +
        ' severe harm. Explain why the aggregate estimate remains low.');
    }

    choice('rights.status', LABELS.rights, state.rights.status, 'Rights concern');
    if (state.rights.status === 'material' || state.rights.status === 'severe') {
      if (lacksContent(state.rights.duty)) need('rights.duty', 'The rights concern needs the right or duty named.');
      if (lacksContent(state.rights.holder)) need('rights.holder', 'The rights concern needs the affected rights-holder named.');
      if (lacksContent(state.rights.explanation)) need('rights.explanation', 'The rights concern needs a factual explanation.');
    }

    choice('fairness.status', LABELS.fairness, state.fairness.status, 'Fairness concern');
    if (lacksContent(state.fairness.explanation)) {
      need('fairness.explanation', 'Fairness needs an explanation of who benefits and who bears burdens.');
    }
    if ((state.fairness.status === 'material' || state.fairness.status === 'severe') && lacksContent(state.fairness.groups)) {
      need('fairness.groups', 'The fairness concern needs the affected groups named.');
    }

    choice('evidence.status', LABELS.evidence, state.evidence.status, 'Evidence status');
    if (lacksContent(state.evidence.note)) need('evidence.note', 'The evidence status needs an explanatory note.');

    choice('conditions.mode', LABELS.conditions, state.conditions.mode, 'Required conditions');
    if (state.conditions.mode === 'none' && lacksContent(state.conditions.note)) {
      need('conditions.note', 'Explain why no further conditions are required.');
    }
    if (state.conditions.mode === 'identified') {
      if (!state.safeguards.length) need('conditions.mode', 'No required condition has been entered.');
      state.safeguards.forEach((s, i) => {
        const what = blank(s.name) ? 'Condition ' + (i + 1) : s.name.trim();
        if (blank(s.name)) need('safeguards.' + i + '.name', what + ' needs a name.');
        if (lacksContent(s.effect)) need('safeguards.' + i + '.effect', what + ' needs its intended effect described.');
        if (lacksContent(s.verification)) need('safeguards.' + i + '.verification', what + ' needs a remaining verification requirement.');
        choice('safeguards.' + i + '.status', LABELS.safeguard, s.status, 'Status of ' + what);
      });
    }
    return missing;
  }

  // Contradictions are shown for review. They never change an outcome by themselves.
  function findWarnings(state, f) {
    const warnings = [];
    if (state.fairness.status === 'none' && f.vulnerableSevere.length) {
      warnings.push('Contradiction: fairness is marked "none identified", yet ' + names(f.vulnerableSevere) +
        ' (vulnerable) ' + verb(f.vulnerableSevere, 'faces', 'face') + ' severe harm. The severe harm takes precedence.');
    }
    const otherSevere = f.severe.filter((s) => !s.vulnerable);
    if (otherSevere.length && state.fairness.status === 'none') {
      warnings.push(cap(names(otherSevere)) + ' ' + verb(otherSevere, 'faces', 'face') +
        ' severe harm while fairness is marked "none identified". Review whether that burden is fairly shared.');
    }
    if (f.severe.length && state.rights.status === 'none') {
      warnings.push('Rights are marked "none identified" while ' + names(f.severe) + ' ' + verb(f.severe, 'faces', 'face') +
        ' severe harm. Review whether a right or duty is affected.');
    }
    if (f.severe.length && state.welfare.harm === 'low') {
      warnings.push('Aggregate harm is marked low while ' + names(f.severe) + ' ' + verb(f.severe, 'faces', 'face') +
        ' severe harm. A low total does not cancel a concentrated harm.');
    }
    const dismissed = f.harmed.filter((s) => s.voice === 'na');
    if (dismissed.length) {
      warnings.push('Voice is marked "not applicable" for ' + names(dismissed) +
        ', who would be harmed. ETHOS treats this as a lack of participation, whatever the reason given.');
    }
    if ((state.fairness.status === 'material' || state.fairness.status === 'severe') && !f.harmed.length) {
      warnings.push('A fairness burden is identified, but no stakeholder is recorded as harmed. Review the stakeholder impacts.');
    }
    const e = state.estimate;
    if (!blank(e.value)) {
      if (!Number.isFinite(Number(e.value.replace(/[,\s]/g, '')))) warnings.push('The financial or operational estimate is not a number.');
      else if (blank(e.unit) || blank(e.period)) warnings.push('The financial or operational estimate needs a unit and a period to be meaningful.');
    }
    return warnings;
  }

  // ---------------------------------------------------------------- Three lenses (Section 5)

  function result(lens, stance, rule, key, sentences) {
    return {
      lens, name: LENS_NAMES[lens], short: SHORT_NAMES[lens], stance, label: STANCES[stance],
      rule, ruleText: RULES[rule], key, text: sentences.filter(Boolean).join(' ')
    };
  }

  function whoGainsAndLoses(f) {
    const parts = [];
    if (f.benefiting.length) parts.push(names(f.benefiting) + ' would benefit');
    const plain = f.harmed.filter((s) => s.impact === 'harm');
    if (f.severe.length) parts.push(names(f.severe) + ' would face severe harm');
    if (plain.length) parts.push(names(plain) + ' would face harm');
    if (f.unknownImpact.length) parts.push('the impact on ' + names(f.unknownImpact) + ' is unknown');
    if (!parts.length) return 'No group is recorded as benefiting or being harmed.';
    return cap(parts.length > 2 ? parts.slice(0, -1).join('; ') + '; and ' + parts[parts.length - 1] : parts.join(', and ')) + '.';
  }

  function utilitarian(state, f) {
    const b = state.welfare.benefit;
    const h = state.welfare.harm;
    const who = whoGainsAndLoses(f);
    const why = lacksContent(state.welfare.rationale) ? 'No rationale is given for the estimates.' : sentence(state.welfare.rationale);
    if (!RANK[b] || !RANK[h]) {
      const gaps = [!RANK[b] && 'benefit', !RANK[h] && 'harm'].filter(Boolean);
      return result('utility', 'insufficient', 'U1', 'aggregate ' + list(gaps) + (gaps.length > 1 ? ' are' : ' is') + ' not known', [
        who, why, 'Because aggregate ' + list(gaps) + ' ' + (gaps.length > 1 ? 'are' : 'is') + ' not known, benefits and harms cannot be compared.'
      ]);
    }
    const compare = 'benefits are estimated as ' + b + ' and harms as ' + h;
    if (RANK[h] > RANK[b]) {
      return result('utility', 'opposes', 'U2', 'estimated harms exceed benefits', [
        who, why, 'Overall ' + compare + ', so the harms outweigh the benefits.'
      ]);
    }
    if (RANK[h] === RANK[b]) {
      return result('utility', 'mixed', 'U3', 'benefits and harms are estimated as equal', [
        who, why, 'Overall ' + compare + ', so neither side clearly outweighs the other.'
      ]);
    }
    if (!f.evidenceAdequate || lacksContent(state.welfare.rationale)) {
      const gap = !f.evidenceAdequate ? 'evidence is ' + f.evidenceWord + ' for this scope' : 'the estimates have no stated rationale';
      return result('utility', 'mixed', 'U4', 'projected benefits exceed harms but ' + gap, [
        who, why, 'Overall ' + compare + ', but ' + gap + ', so support is only conditional.'
      ]);
    }
    return result('utility', 'supports', 'U5', 'projected benefits exceed harms', [
      who, why, 'Overall ' + compare + ', so benefits outweigh harms' +
        (f.severe.length ? ', although the severe harm to ' + names(f.severe) + ' remains.' : ' on the stated evidence.')
    ]);
  }

  function rightsBased(state, f) {
    const r = state.rights;
    const complete = !lacksContent(r.duty) && !lacksContent(r.holder) && !lacksContent(r.explanation);
    const issue = lacksContent(r.duty) ? 'The right or duty at stake has not been named.'
      : 'At stake' + (lacksContent(r.holder) ? '' : ' for ' + phrase(r.holder)) + ': ' + lower(phrase(r.duty)) + '.';
    const how = lacksContent(r.explanation) ? 'No factual explanation is given.' : sentence(r.explanation);
    const gap = f.evidenceAdequate ? '' : ' Evidence is also ' + f.evidenceWord + '.';
    const short = lacksContent(r.duty) ? 'an unnamed right or duty' : lower(phrase(r.duty));

    if (r.status === 'severe') {
      return result('rights', 'opposes', 'R1', 'a severe concern over ' + short + ' is unresolved', [
        issue, how, 'This severe concern is unresolved, and projected benefits do not offset it.'
      ]);
    }
    if (r.status === 'material' && complete) {
      return result('rights', 'mixed', 'R2', 'a material concern over ' + short + ' is unresolved', [
        issue, how, 'This material concern is unresolved, so any support is conditional.' + gap
      ]);
    }
    if (r.status === 'material') {
      return result('rights', 'insufficient', 'R3', 'the stated rights concern is not fully described', [
        issue, how, 'A material concern is flagged, but it cannot be assessed until it is fully described.'
      ]);
    }
    if (r.status !== 'none') {
      return result('rights', 'insufficient', 'R3', 'it is not known whether rights are affected', [
        'It is not known whether this decision affects the rights of ' + (f.all.length ? names(f.all) : 'any group') + '.',
        'An unknown position is neither a clearance nor an objection.'
      ]);
    }
    if (!f.evidenceAdequate) {
      return result('rights', 'insufficient', 'R3', 'evidence is ' + f.evidenceWord + ', so the absence of a rights concern is not established', [
        'No rights concern is identified for ' + (f.all.length ? names(f.all) : 'any group') + '.',
        'Evidence is ' + f.evidenceWord + ' for this scope, so that absence cannot be relied on.'
      ]);
    }
    return result('rights', 'supports', 'R4', 'no unresolved rights concern is identified', [
      'No unresolved rights concern is identified for ' + (f.all.length ? names(f.all) : 'any group') + ', and evidence is stated to be adequate for this scope.',
      'This rests on the stated assumptions and is not proof that no rights issue exists.'
    ]);
  }

  // Gives each harmed group its own level of harm. Used only when all of them were consulted.
  function remainingHarm(f) {
    const plain = f.harmed.filter((s) => s.impact === 'harm');
    const parts = [];
    if (f.severe.length) parts.push(names(f.severe) + ' would still bear severe harm');
    if (plain.length) parts.push(names(plain) + ' would still bear harm');
    const consulted = parts.length === 1 ? verb(f.harmed, 'was', 'were')
      : (f.harmed.length === 2 ? 'both groups' : 'all of these groups') + ' were';
    return cap(parts.join(', and ')) + ', but ' + consulted + ' meaningfully consulted.';
  }

  function justice(state, f) {
    const s = state.fairness.status;
    const hasReason = !lacksContent(state.fairness.explanation);
    const why = hasReason ? sentence(state.fairness.explanation) : 'No explanation is given of who benefits and who bears burdens.';
    const voice = f.unheard.length ? cap(names(f.unheard)) + ' ' + verb(f.unheard, 'has', 'have') + ' had no meaningful say.' : '';

    if (s === 'severe' || f.vulnerableSevere.length) {
      const cause = f.vulnerableSevere.length
        ? names(f.vulnerableSevere) + ' ' + verb(f.vulnerableSevere, 'is', 'are') + ' vulnerable and would face severe harm'
        : 'the burden is severe and disproportionate';
      const key = f.vulnerableSevere.length
        ? names(f.vulnerableSevere) + ' would face severe harm'
        : 'the burden is severe and disproportionate';
      return result('justice', 'opposes', 'J1', key, [
        why, cap(cause) + '.', voice
      ]);
    }
    if ((s === 'material' && hasReason) || f.unheard.length) {
      const burden = s === 'material' && hasReason;
      const key = burden ? 'a material unequal burden is unresolved' : names(f.unheard) + ' ' + verb(f.unheard, 'has', 'have') + ' had no meaningful say';
      return result('justice', 'mixed', 'J2', key, [
        why, voice, burden ? 'The unequal burden is unresolved, so any support is conditional.' : 'Until they do, any support is conditional.'
      ]);
    }
    const gaps = [];
    if (s === 'material') gaps.push('the unequal burden is not explained');
    else if (s !== 'none') gaps.push('it is not known whether burdens are fair');
    if (!f.all.length) gaps.push('no affected group is recorded');
    if (f.unknownImpact.length) gaps.push('the impact on ' + names(f.unknownImpact) + ' is unknown');
    if (f.unknownVoice.length) gaps.push('it is not known whether ' + names(f.unknownVoice) + ' had a say');
    if (!f.evidenceAdequate) gaps.push('evidence is ' + f.evidenceWord);
    if (gaps.length) {
      return result('justice', 'insufficient', 'J3', gaps[0], [
        why, 'Fairness cannot be judged yet: ' + gaps.join('; ') + '.'
      ]);
    }
    return result('justice', 'supports', 'J4', 'no material inequity is identified', [
      why, f.harmed.length ? remainingHarm(f) : 'No group is recorded as harmed.',
      'Consultation alone does not prove a fair distribution.'
    ]);
  }

  // ---------------------------------------------------------------- Agreement and conflict (Section 5)

  function compareLenses(lenses) {
    const by = (stance) => lenses.filter((l) => l.stance === stance);
    const S = by('supports');
    const O = by('opposes');
    const M = by('mixed');
    const I = by('insufficient');
    const title = (l) => l.short || l.name;
    const say = (group, one, many) => list(group.map(title)) + ' ' + (group.length === 1 ? one : many);
    const because = (group) => ' because ' + list(group.map((l) => l.key));
    const position = {
      supports: () => say(S, 'supports', 'support') + ' the proposal' + because(S),
      opposes: (what) => say(O, 'opposes', 'oppose') + ' ' + (what || 'the proposal') + because(O),
      mixed: () => say(M, 'has', 'have') + ' reservations' + because(M)
    };
    const gapText = I.length ? ' ' + say(I, 'cannot', 'cannot') + ' be assessed yet' + because(I) + '. This is uncertainty, not opposition.' : '';
    const out = (id, headline, text) => ({
      id, headline, text: text + gapText, conflict: S.length > 0 && O.length > 0, gaps: I.map((l) => l.lens)
    });

    if (I.length === 3) {
      return { id: 'shared_uncertainty', headline: 'Shared uncertainty', conflict: false, gaps: I.map((l) => l.lens),
        text: 'No framework can reach a conclusion yet' + because(I) + '. This is uncertainty, not opposition.' };
    }
    if (I.length === 2) {
      const only = S.concat(O, M)[0];
      return out('limited', 'Limited assessment, with evidence gaps',
        'Only one framework can be assessed, so there is no consensus: ' + position[only.stance]() + '.');
    }
    if (S.length && O.length) {
      return out('conflict', I.length ? 'Direct ethical conflict, with an evidence gap' : 'Direct ethical conflict',
        position.supports() + ', while ' + position.opposes('it') + '.' + (M.length ? ' ' + position.mixed() + '.' : ''));
    }
    const same = S.length ? (M.length ? null : 'supports') : O.length ? (M.length ? null : 'opposes') : 'mixed';
    if (same && I.length) {
      return out('partial', 'Partial agreement, with an evidence gap',
        'Two frameworks share a position: ' + position[same]() + '.');
    }
    if (same) {
      const shared = {
        supports: ['shared_support', 'Shared support'],
        opposes: ['shared_opposition', 'Shared opposition'],
        mixed: ['shared_reservations', 'Shared reservations']
      }[same];
      return out(shared[0], shared[1], 'All three frameworks ' + { supports: 'support the proposal', opposes: 'oppose the proposal', mixed: 'have reservations' }[same] + because(lenses) + '.');
    }
    const suffix = I.length ? ', with an evidence gap' : '';
    if (S.length) return out('qualified_agreement', 'Qualified agreement' + suffix, position.supports() + '; ' + position.mixed() + '.');
    return out('qualified_divergence', 'Qualified divergence' + suffix, position.opposes() + '; ' + position.mixed() + '.');
  }

  // ---------------------------------------------------------------- Recommendation (Section 6)

  function openConditions(state, f, required) {
    const open = [];
    const add = (text, status) => open.push({ text, status });
    if (state.rights.status === 'severe' || state.rights.status === 'material') {
      add('Resolve the rights concern' + (lacksContent(state.rights.duty) ? '' : ': ' + lower(phrase(state.rights.duty))), LABELS.rights[state.rights.status]);
    }
    if (state.fairness.status === 'severe' || state.fairness.status === 'material') {
      add('Correct the unequal burden' + (lacksContent(state.fairness.groups) ? '' : ' on ' + phrase(state.fairness.groups)), LABELS.fairness[state.fairness.status]);
    }
    if (f.severe.length) {
      add('Mitigate the severe harm to ' + names(f.severe) + ' and obtain independent review', 'Severe harm remains');
    }
    if (f.unheard.length) add('Consult ' + names(f.unheard) + ' and respond to their concerns', 'No meaningful say');
    // Anything that keeps a framework from supporting must also appear here.
    const { benefit, harm } = state.welfare;
    const unknown = [benefit === 'unknown' && 'benefit', harm === 'unknown' && 'harm'].filter(Boolean);
    if (unknown.length) add('Estimate aggregate ' + list(unknown), 'Unknown');
    if (RANK[harm] > RANK[benefit]) add('Redesign the proposal so that benefits outweigh harms', 'Harms exceed benefits');
    if (RANK[harm] && RANK[harm] === RANK[benefit]) add('Improve the balance of benefits over harms', 'Benefits and harms equal');
    if (state.rights.status === 'unknown') add('Establish whether any right or duty is affected', 'Unknown');
    if (state.fairness.status === 'unknown') add('Establish whether burdens are fairly shared', 'Unknown');
    const unknownImpact = f.all.filter((s) => s.impact === 'unknown');
    if (unknownImpact.length) add('Establish the impact on ' + names(unknownImpact), 'Unknown');
    const unknownVoice = f.harmed.filter((s) => s.voice === 'unknown');
    if (unknownVoice.length) add('Establish whether ' + names(unknownVoice) + ' had a meaningful say', 'Unknown');
    if (!f.evidenceAdequate) add('Obtain adequate evidence for ' + f.scopeWord, 'Evidence ' + f.evidenceWord);
    if (state.conditions.mode === 'undecided') add('Decide which safeguards this decision requires', 'Undecided');
    required.filter((s) => s.status !== 'verified').forEach((s) => {
      const pilotOnly = state.scope === 'pause' && s.appliesTo && s.appliesTo.length === 1 && s.appliesTo[0] === 'pilot';
      add((blank(s.name) ? 'Unnamed condition' : s.name.trim()) + (pilotOnly ? ' (if resuming as a pilot)' : ''),
        known(LABELS.safeguard, s.status) ? LABELS.safeguard[s.status] : 'Status not selected');
    });
    return open;
  }

  function recommend(state, f, lenses, missing) {
    const has = (stance) => lenses.some((l) => l.stance === stance);
    const required = state.conditions.mode === 'identified' ? state.safeguards.filter((s) => applies(s, state.scope)) : [];
    const open = openConditions(state, f, required);
    const unsatisfied = required.some((s) => s.status !== 'verified');
    const J1 = lenses.some((l) => l.rule === 'J1');

    const holdReasons = [];
    if (state.rights.status === 'severe') holdReasons.push('a severe rights concern is unresolved');
    const unproven = f.severe.length && !f.evidenceAdequate ? ' while evidence is ' + f.evidenceWord : '';
    if (f.vulnerableSevere.length) holdReasons.push('a vulnerable group faces severe harm' + unproven);
    else if (J1) holdReasons.push('a severe disproportionate burden is unresolved');
    if (unproven && !f.vulnerableSevere.length) holdReasons.push('a group faces severe harm' + unproven);

    let id, priority, reason, nextAction;
    // Owner clarification 1 (2026-12-27): severe harm to any group blocks support.
    const guardrail = f.severe.length > 0;
    const harmed = f.severe.length ? names(f.severe) : '';

    if (holdReasons.length) {
      id = 'hold'; priority = 'P1';
      reason = 'Do not proceed: ' + list(holdReasons) + '. Projected gains do not offset this.';
      nextAction = 'Stop launch activity and refer the case to independent oversight. ' + (state.scope === 'pilot'
        ? 'The pilot as entered still carries the severe concern: its plan can be refined, but not launched.'
        : 'A narrower pilot is worth designing only if it genuinely excludes the severe exposure and its conditions can be verified before launch.');
    } else if (missing.length) {
      id = 'incomplete'; priority = 'P2';
      reason = 'The case is missing ' + (missing.length === 1 ? 'one required item' : missing.length + ' required items') + ', so no recommendation can be relied on.';
      nextAction = 'Complete the missing information listed below, then review the assessment again.';
    } else if (state.scope === 'pause') {
      id = 'pause'; priority = 'P3';
      reason = 'Management has selected a pause. The proposal should stay paused while it is reassessed.';
      nextAction = open.length ? 'Use the pause to work through the open conditions before proposing a new scope.'
        : 'Confirm the evidence and safeguards for a specific scope before resuming.';
    } else if (has('opposes')) {
      id = 'defer'; priority = 'P4';
      const against = lenses.filter((l) => l.stance === 'opposes');
      reason = list(against.map((l) => l.short)) + ' ' + (against.length > 1 ? 'oppose' : 'opposes') + ' the proposal: ' + list(against.map((l) => l.key)) + '.';
      nextAction = 'Redesign the proposal to address the objection, or defer it.';
    } else if (has('mixed') || has('insufficient') || !f.evidenceAdequate || unsatisfied || state.conditions.mode === 'undecided' || guardrail) {
      id = 'revise'; priority = 'P5';
      const why = [];
      const reserved = lenses.filter((l) => l.stance === 'mixed');
      const unclear = lenses.filter((l) => l.stance === 'insufficient');
      if (guardrail) why.push(harmed + ' would still face severe harm');
      if (reserved.length) why.push(list(reserved.map((l) => l.short)) + ' ' + (reserved.length > 1 ? 'have' : 'has') + ' reservations');
      if (unclear.length) why.push(list(unclear.map((l) => l.short)) + ' cannot be assessed');
      if (unsatisfied) why.push('required safeguards are not yet satisfied');
      if (state.conditions.mode === 'undecided') why.push('the required safeguards are undecided');
      if (!why.length) why.push('evidence is not adequate for this scope');
      reason = 'Not ready to proceed: ' + why.join('; ') + '.'
        + (guardrail && lenses.every((l) => l.stance === 'supports') ? ' Framework support does not clear this harm.' : '');
      nextAction = guardrail
        ? 'Mitigate the severe harm to ' + harmed + ' and obtain independent review before reconsidering the proposal.'
        : 'Close the open conditions, update the inputs they affect, and reassess.';
    } else {
      id = 'support'; priority = 'P6';
      reason = 'All three frameworks support the proposal on the facts entered, and every required condition is assumed satisfied. This is a simulated result, not a safety, legal or ethical clearance.';
      nextAction = 'Confirm each assumption independently in the real world before acting, and keep to the assessed scope.';
    }

    const residual = [];
    if (id === 'support' && f.harmed.length) residual.push(cap(names(f.harmed)) + ' would still bear harm.');
    required.filter((s) => s.status === 'verified').forEach((s) => {
      residual.push('Assumed satisfied (hypothetical): ' + phrase(s.name || 'unnamed condition') + '.' +
        (lacksContent(s.verification) ? '' : ' Still to verify: ' + sentence(lower(s.verification))));
    });

    const monitoring = [];
    if (state.scope === 'pilot' && !lacksContent(state.pilot.criteria)) monitoring.push('Meet the stated review criteria: ' + sentence(lower(state.pilot.criteria)));
    if (f.harmed.length) monitoring.push('Recheck the actual effect on ' + names(f.harmed) + '.');
    monitoring.push('Reassess evidence and reconfirm safeguards for the new scope. Nothing carries over automatically.');

    const gain = f.benefiting.length ? 'would favor ' + names(f.benefiting) : 'has no recorded beneficiary';
    const cost = f.harmed.length ? 'would place harm on ' + names(f.harmed)
      : f.unknownImpact.length ? 'has unknown effects on ' + names(f.unknownImpact) : 'has no recorded harm to any group';
    return {
      id, priority, ruleText: RULES[priority], label: RECOMMENDATIONS[id], reason, nextAction, guardrail,
      tradeoff: 'Going ahead ' + gain + ' and ' + cost + '.',
      benefits: f.benefiting.map((s) => ({ name: nameOf(s), impact: LABELS.impact[s.impact], detail: s.detail || '' })),
      harms: f.harmed.map((s) => ({ name: nameOf(s), impact: LABELS.impact[s.impact], detail: s.detail || '', vulnerable: !!s.vulnerable })),
      open, residual, monitoring,
      accountability: 'The executive sponsoring this decision must record the rationale and escalate serious unresolved risks for independent review.' +
        (id === 'hold' ? ' Choosing to disagree must be documented and does not clear these ethical concerns.' : '') +
        ' ETHOS does not authorize an override.'
    };
  }

  // ---------------------------------------------------------------- Entry point

  function invalid() {
    return {
      missing: [{ field: '', message: 'The case data could not be read. Reset the scenario and try again.' }],
      warnings: [], lenses: [], agreement: null,
      recommendation: {
        id: 'incomplete', priority: 'P2', ruleText: RULES.P2, label: RECOMMENDATIONS.incomplete, guardrail: false,
        reason: 'The case data could not be read.', nextAction: 'Reset the scenario and try again.', tradeoff: '',
        benefits: [], harms: [], open: [], residual: [], monitoring: [], accountability: 'ETHOS does not authorize an override.'
      }
    };
  }

  function evaluate(state) {
    try {
      const f = facts(state);
      const missing = findMissing(state, f);
      const lenses = [utilitarian(state, f), rightsBased(state, f), justice(state, f)];
      return {
        missing,
        warnings: findWarnings(state, f),
        lenses,
        agreement: compareLenses(lenses),
        recommendation: recommend(state, f, lenses, missing)
      };
    } catch (error) {
      return invalid();
    }
  }

  return { evaluate, compareLenses, applies, lacksContent, LABELS, STANCES, LENS_NAMES, RULES, RECOMMENDATIONS };
})();
