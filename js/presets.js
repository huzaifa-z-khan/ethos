/*
 * ETHOS scenario data. Presets and Custom share one data model and one engine.
 * Every preset is a fictional teaching exercise (specification Section 7).
 * Conclusions are never stored here: they are always computed from these inputs.
 */
var ETHOS = globalThis.ETHOS || (globalThis.ETHOS = {});

ETHOS.presets = (function () {
  'use strict';

  const BOTH = ['full', 'pilot'];
  const safeguard = (name, appliesTo, effect, verification) =>
    ({ name, appliesTo, effect, verification, status: 'not_addressed', fixed: true });

  const av = {
    preset: 'av',
    title: 'Autonomous vehicle expansion',
    description: 'Expand a driverless ride service across the whole city, including streets around schools.',
    scope: 'full',
    pilot: {
      exclusions: 'School zones, and all operation during school arrival and dismissal hours',
      controls: 'Trained safety operator on board, fixed low-speed routes, and defined stop criteria',
      criteria: 'Independent review of incident data and community feedback before any expansion'
    },
    estimate: { value: '20', unit: 'million USD saved', period: 'year' },
    stakeholders: [
      { name: 'schoolchildren and pedestrians', impact: 'severe_harm', vulnerable: true, voice: 'none', voiceReason: '', detail: 'Exposed to serious road-safety risk that has not been resolved' },
      { name: 'displaced workers', impact: 'harm', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Up to 500 workers potentially displaced' },
      { name: 'riders', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Broader mobility options' },
      { name: 'shareholders', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Projected cost savings' }
    ],
    welfare: {
      benefit: 'substantial', harm: 'moderate',
      rationale: 'Broad mobility benefits are possible alongside a concentrated serious risk, and these population-level estimates are uncertain',
      lowHarmReason: ''
    },
    rights: {
      status: 'severe', duty: 'The duty to protect exposed road users', holder: 'schoolchildren and pedestrians',
      explanation: 'People who did not choose the risk would be exposed to serious injury before safety is shown'
    },
    fairness: {
      status: 'severe', groups: 'schoolchildren and pedestrians',
      explanation: 'Riders and shareholders gain, while schoolchildren and pedestrians carry a disproportionate share of the danger'
    },
    evidence: { status: 'insufficient', note: 'Hypothetical: existing testing does not cover citywide operation or school zones' },
    conditions: { mode: 'identified', note: '' },
    safeguards: [
      safeguard('Restricted operating area and stop criteria', ['pilot'],
        'Excludes or controls the relevant exposure within the pilot area',
        'Does not establish safety or remove the harm to schoolchildren'),
      safeguard('Independent safety validation', BOTH,
        'Provides outside testing for the current operating area only',
        'Evidence adequacy and remaining road-user risks must be reassessed'),
      safeguard('Meaningful community consultation', BOTH,
        'Gives affected residents a documented response to their concerns',
        'Consultation is neither consent nor proof of safety'),
      safeguard('Workforce transition support', BOTH,
        'Plans for voluntary exits, feasible redeployment and training',
        'Positions are not guaranteed and the harm is not eliminated')
    ]
  };

  const restructuring = {
    preset: 'restructuring',
    title: 'Corporate restructuring',
    description: 'Close one operating unit and consolidate its work to protect the wider business.',
    scope: 'full',
    pilot: {
      exclusions: 'No involuntary separations in the most affected worker group during the first phase',
      controls: 'Voluntary exits first, with redeployment offers and an appeal route',
      criteria: 'Independent review of outcomes for affected workers before the next phase'
    },
    estimate: { value: '8', unit: 'million USD saved', period: 'year' },
    stakeholders: [
      { name: 'affected workers', impact: 'severe_harm', vulnerable: true, voice: 'none', voiceReason: '', detail: '150 roles potentially affected, concentrated in one group' },
      { name: 'remaining staff', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Wider operations and jobs forecast to be preserved' },
      { name: 'customers', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Continued service' },
      { name: 'shareholders', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Projected cost savings' }
    ],
    welfare: {
      benefit: 'substantial', harm: 'moderate',
      rationale: 'Assumed benefits extend across the broader workforce and customers, while the concentrated harm to affected workers remains severe',
      lowHarmReason: ''
    },
    rights: {
      status: 'material', duty: 'Fair notice and recourse', holder: 'affected workers',
      explanation: 'Workers have not been given a settled notice period or a way to challenge selection'
    },
    fairness: {
      status: 'severe', groups: 'affected workers',
      explanation: 'The savings are spread widely, while job loss is concentrated on one vulnerable group of workers'
    },
    evidence: { status: 'adequate', note: 'Hypothetical: a fictional documented business case supports these estimates for this scope, without guaranteeing them' },
    conditions: { mode: 'identified', note: '' },
    safeguards: [
      safeguard('Voluntary separation or a documented fair alternative', BOTH,
        'Offers affected workers a fair transition option',
        'Does not establish real consent or eliminate the loss of livelihood'),
      safeguard('Funded retraining and feasible redeployment', BOTH,
        'Supports movement into other work',
        'Needs evidence of funding, skills match and available roles'),
      safeguard('Worker consultation and fair transition arrangements', BOTH,
        'Provides a meaningful response, a fair process, and access to support and recourse',
        'Does not establish equal outcomes')
    ]
  };

  const recruitment = {
    preset: 'recruitment',
    title: 'AI recruitment screening',
    description: 'Use an AI tool to screen job applications and decide which candidates move forward.',
    scope: 'full',
    pilot: {
      exclusions: 'No applicant is rejected on the AI result alone',
      controls: 'A trained recruiter reviews every screened-out application',
      criteria: 'Independent bias results reviewed for each relevant group before wider use'
    },
    estimate: { value: '', unit: '', period: '' },
    stakeholders: [
      { name: 'potentially disadvantaged applicants', impact: 'unknown', vulnerable: true, voice: 'unknown', voiceReason: '', detail: 'Effects on subgroups are untested' },
      { name: 'other applicants', impact: 'unknown', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Effects of automated screening are untested' },
      { name: 'recruiters', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Less screening effort and time' },
      { name: 'the company', impact: 'benefit', vulnerable: false, voice: 'unknown', voiceReason: '', detail: 'Faster hiring' }
    ],
    welfare: {
      benefit: 'moderate', harm: 'unknown',
      rationale: 'Screening would take less effort and time, but harm to applicants cannot be estimated without subgroup testing',
      lowHarmReason: ''
    },
    rights: {
      status: 'material', duty: 'Recourse against an automated decision', holder: 'rejected applicants',
      explanation: 'Rejected applicants have no established way to appeal to a person'
    },
    fairness: {
      status: 'unknown', groups: '',
      explanation: 'Recruiters and the company gain, while it is untested whether some applicant groups are screened out unfairly'
    },
    evidence: { status: 'insufficient', note: 'Hypothetical: the tool has not been adequately tested across applicant groups' },
    conditions: { mode: 'identified', note: '' },
    safeguards: [
      safeguard('Independent bias assessment', BOTH,
        'Tests the chosen scope and the relevant applicant groups',
        'Does not prove the absence of discrimination'),
      safeguard('Human review and accessible appeals', BOTH,
        'Gives affected applicants a route to a human decision',
        'Unresolved rights concerns and remaining bias must be reassessed'),
      safeguard('Notice, transparency and affected-party input', BOTH,
        'Tells applicants how AI is used and invites their input',
        'Does not make treatment fair by itself')
    ]
  };

  const custom = {
    preset: 'custom',
    title: '', description: '', scope: '',
    pilot: { exclusions: '', controls: '', criteria: '' },
    estimate: { value: '', unit: '', period: '' },
    stakeholders: [{ name: '', impact: '', vulnerable: false, voice: '', voiceReason: '', detail: '' }],
    welfare: { benefit: '', harm: '', rationale: '', lowHarmReason: '' },
    rights: { status: '', duty: '', holder: '', explanation: '' },
    fairness: { status: '', groups: '', explanation: '' },
    evidence: { status: '', note: '' },
    conditions: { mode: 'undecided', note: '' },
    safeguards: []
  };

  return { av, restructuring, recruitment, custom };
})();
