/*
 * ETHOS state changes. Every function returns a new state and leaves the old one alone.
 */
var ETHOS = globalThis.ETHOS || (globalThis.ETHOS = {});

ETHOS.state = (function () {
  'use strict';

  const copy = (value) => JSON.parse(JSON.stringify(value));
  const load = (key) => copy(ETHOS.presets[key]);

  function get(state, path) {
    return path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), state);
  }

  function put(state, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((node, key) => node[key], state)[last] = value;
  }

  // A verified safeguard goes back to proposed until it is explicitly reconfirmed.
  function withdrawVerification(safeguard) {
    if (safeguard.status === 'verified') {
      safeguard.status = 'proposed';
      safeguard.reconfirm = true;
    }
  }

  // ETHOS cannot judge meaning, so any change beyond spacing or capitals counts as substantive.
  const sameText = (a, b) => {
    const plain = (text) => String(text).trim().replace(/\s+/g, ' ').toLowerCase();
    return plain(a) === plain(b);
  };

  // Assumptions verified for one scope never carry over to another (Section 6).
  function releaseScopeAssumptions(state) {
    if (state.evidence.status) {
      state.evidence.status = 'unknown';
      state.evidence.reconfirm = true;
    }
    state.safeguards.forEach(withdrawVerification);
  }

  function set(state, path, value) {
    if (get(state, path) === value) return state;
    const next = copy(state);
    put(next, path, value);

    if (path === 'scope') {
      releaseScopeAssumptions(next);
    } else if ((path === 'pilot.exclusions' || path === 'pilot.controls') && next.scope === 'pilot') {
      // Changing what a pilot excludes or controls changes its footprint.
      const relied = next.evidence.status === 'adequate' || next.safeguards.some((s) => s.status === 'verified');
      if (relied) releaseScopeAssumptions(next);
    } else if (path === 'evidence.status') {
      delete next.evidence.reconfirm;
    } else if (/^safeguards\.\d+\.status$/.test(path)) {
      delete next.safeguards[Number(path.split('.')[1])].reconfirm;
    } else if (/^safeguards\.\d+\.(name|effect|verification)$/.test(path) && !sameText(get(state, path), value)) {
      // A verified status belongs to the safeguard as it was described.
      withdrawVerification(next.safeguards[Number(path.split('.')[1])]);
    }
    return next;
  }

  function addStakeholder(state) {
    const next = copy(state);
    next.stakeholders.push(copy(ETHOS.presets.custom.stakeholders[0]));
    return next;
  }

  function addSafeguard(state) {
    const next = copy(state);
    next.safeguards.push({ name: '', effect: '', verification: '', status: 'not_addressed' });
    next.conditions.mode = 'identified';
    return next;
  }

  function remove(state, collection, index) {
    // Preset safeguards are fixed: an applicable condition cannot be made to disappear.
    if (collection === 'safeguards' && state.safeguards[index].fixed) return state;
    const next = copy(state);
    next[collection].splice(index, 1);
    return next;
  }

  return { load, get, set, addStakeholder, addSafeguard, remove };
})();
