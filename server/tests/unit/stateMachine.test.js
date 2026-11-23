// U-01..U-04 din docs/testing.md §4: mașina de stări a documentului (INV-06).
import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  ACTOR_RELATIONS,
  EDITABLE_STATUSES,
  REASON_MAX_LENGTH,
  TRANSITIONS,
  planTransition,
  statusAfterNewVersion,
} from '../../src/services/stateMachine.js';
import { DOCUMENT_STATUSES } from '../../src/models/index.js';

const validInput = (t, overrides = {}) => ({
  status: t.from,
  action: t.action,
  actor: 'admin',
  latestScanStatus: 'clean',
  reason: 'Lipsește anexa 2.',
  ...overrides,
});

describe('U-01 tranziții valide', () => {
  it.each(TRANSITIONS.map((t) => [t.action, t.from, t.to, t]))('%s: %s → %s', (action, from, to, t) => {
    expect(planTransition(validInput(t))).toMatchObject({ action, from, to });
  });

  it('acceptă exact tranzițiile din requirements.md §7', () => {
    expect(TRANSITIONS.map((t) => `${t.from}->${t.to}`)).toEqual([
      'draft->in_review',
      'in_review->approved',
      'in_review->rejected',
      'approved->archived',
    ]);
  });

  it('archived este stare finală (nicio tranziție nu pleacă din ea)', () => {
    expect(TRANSITIONS.some((t) => t.from === 'archived')).toBe(false);
  });
});

describe('U-02 tranziții invalide', () => {
  const invalid = [];
  for (const status of DOCUMENT_STATUSES) {
    for (const t of TRANSITIONS) {
      if (status !== t.from) invalid.push([t.action, status, t]);
    }
  }

  it.each(invalid)('%s din starea %s → 409 INVALID_TRANSITION', (action, status, t) => {
    expect(() => planTransition(validInput(t, { status }))).toThrow(
      expect.objectContaining({ status: 409, code: 'INVALID_TRANSITION' }),
    );
  });

  it('o tranziție repetată (approve pe approved) este respinsă', () => {
    expect(() =>
      planTransition({ status: 'approved', action: 'approve', actor: 'admin' }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
  });

  it('acțiune necunoscută → 400', () => {
    expect(() => planTransition({ status: 'draft', action: 'publish', actor: 'admin' })).toThrow(
      expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }),
    );
  });
});

describe('U-03 drepturi pe rol', () => {
  const cases = [];
  for (const t of TRANSITIONS) {
    for (const actor of ACTOR_RELATIONS) {
      cases.push([t.action, actor, t.allowed.includes(actor), t]);
    }
  }

  it.each(cases)('%s de către %s → permis: %s', (action, actor, allowed, t) => {
    const run = () => planTransition(validInput(t, { actor }));
    if (allowed) expect(run).not.toThrow();
    else expect(run).toThrow(expect.objectContaining({ status: 403, code: 'FORBIDDEN' }));
  });

  it('doar adminul poate aproba, respinge și arhiva', () => {
    for (const action of ['approve', 'reject', 'archive']) {
      expect(TRANSITIONS.find((t) => t.action === action).allowed).toEqual(['admin']);
    }
  });

  it('dreptul este verificat înaintea stării (un membru primește 403, nu 409)', () => {
    expect(() => planTransition({ status: 'draft', action: 'approve', actor: 'owner' })).toThrow(
      expect.objectContaining({ status: 403 }),
    );
  });
});

describe('U-04 submit cere ultima versiune curată', () => {
  it.each(['pending', 'failed', 'infected', undefined])('scanStatus %s → 409 SCAN_NOT_CLEAN', (scan) => {
    expect(() =>
      planTransition({ status: 'draft', action: 'submit', actor: 'owner', latestScanStatus: scan }),
    ).toThrow(expect.objectContaining({ status: 409, code: 'SCAN_NOT_CLEAN' }));
  });

  it('editorul (share edit) poate trimite la revizuire', () => {
    expect(
      planTransition({ status: 'draft', action: 'submit', actor: 'editor', latestScanStatus: 'clean' }).to,
    ).toBe('in_review');
  });
});

describe('motivul respingerii (AC-04.4)', () => {
  const reject = (reason) => planTransition({ status: 'in_review', action: 'reject', actor: 'admin', reason });

  it.each([undefined, '', '   ', 42, 'x'.repeat(REASON_MAX_LENGTH + 1)])('motiv invalid %j → 400', (reason) => {
    expect(() => reject(reason)).toThrow(expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }));
  });

  it('motivul este curățat de spații', () => {
    expect(reject('  Lipsește semnătura.  ').reason).toBe('Lipsește semnătura.');
  });

  it('acțiunile fără motiv întorc reason null', () => {
    expect(planTransition({ status: 'in_review', action: 'approve', actor: 'admin' }).reason).toBeNull();
  });
});

describe('versiune nouă (AC-03.1 / AC-03.2)', () => {
  it.each(EDITABLE_STATUSES)('din %s → draft', (status) => {
    expect(statusAfterNewVersion(status)).toBe('draft');
  });

  it.each(DOCUMENT_STATUSES.filter((s) => !EDITABLE_STATUSES.includes(s)))('din %s → 409 DOCUMENT_LOCKED', (status) => {
    expect(() => statusAfterNewVersion(status)).toThrow(
      expect.objectContaining({ status: 409, code: 'DOCUMENT_LOCKED' }),
    );
  });
});

it('lista ACTIONS corespunde tranzițiilor', () => {
  expect(ACTIONS).toEqual(['submit', 'approve', 'reject', 'archive']);
});
